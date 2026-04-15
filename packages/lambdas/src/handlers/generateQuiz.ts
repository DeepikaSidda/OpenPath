/**
 * generateQuiz Lambda — POST /quizzes
 *
 * Fetches a resource summary from S3, sends it to Bedrock to generate
 * 3-5 mixed-type quiz questions, stores the quiz in DynamoDB, and
 * returns the quiz with correct answers stripped from the response.
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { converseAndParseJSON } from '../bedrock.js';
import { putItem, getItem, calculateTTL } from '../db.js';
import { getResourceSummary } from '../s3.js';
import {
  ErrorCode,
  KEY_PREFIX,
  validateQuizQuestionCount,
} from '@openpath/shared';
import type {
  GenerateQuizRequest,
  GenerateQuizResponse,
  GenerateQuizQuestion,
  ApiErrorResponse,
} from '@openpath/shared';
import type { Question } from '@openpath/shared';

// ─── Bedrock prompt ──────────────────────────────────────────

const QUIZ_GENERATION_SYSTEM_PROMPT = `You are an educational quiz generator. Given a summary of a learning resource, generate a quiz with 3 to 5 questions of mixed types to assess comprehension.

Generate a mix of these question types:
- multiple_choice: provide exactly 4 options, one correct
- true_false: provide exactly 2 options ["True", "False"]
- short_answer: options should be null

For each question, provide:
- questionId: a unique UUID string
- type: "multiple_choice", "true_false", or "short_answer"
- text: the question text
- options: array of option strings (null for short_answer)
- correctAnswer: the correct answer string
- explanation: a brief explanation of why this is correct
- order: zero-based question order (0, 1, 2, ...)

Return a JSON object with:
- questions: array of question objects

Respond with ONLY valid JSON — no markdown, no explanation.`;

// ─── Helpers ─────────────────────────────────────────────────

function jsonResponse(statusCode: number, body: unknown): APIGatewayProxyResult {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    },
    body: JSON.stringify(body),
  };
}

function errorResponse(
  statusCode: number,
  error: string,
  message: string,
  suggestions?: string[],
): APIGatewayProxyResult {
  const body: ApiErrorResponse = { error, message, ...(suggestions && { suggestions }) };
  return jsonResponse(statusCode, body);
}

// ─── Types ───────────────────────────────────────────────────

interface BedrockQuizResponse {
  questions: {
    questionId: string;
    type: 'multiple_choice' | 'true_false' | 'short_answer';
    text: string;
    options: string[] | null;
    correctAnswer: string;
    explanation: string;
    order: number;
  }[];
}

/** Validate that a Bedrock quiz response has all required fields. */
function validateQuiz(quiz: BedrockQuizResponse): string | null {
  if (!quiz.questions || !Array.isArray(quiz.questions)) {
    return 'Quiz has no questions array';
  }
  if (!validateQuizQuestionCount(quiz.questions.length)) {
    return `Quiz has ${quiz.questions.length} questions, expected 3-5`;
  }
  for (const q of quiz.questions) {
    if (!q.questionId || !q.type || !q.text || !q.correctAnswer || !q.explanation) {
      return 'Question missing required fields';
    }
    const validTypes = ['multiple_choice', 'true_false', 'short_answer'];
    if (!validTypes.includes(q.type)) {
      return `Invalid question type: ${q.type}`;
    }
    if (q.type === 'multiple_choice' && (!Array.isArray(q.options) || q.options.length < 2)) {
      return 'Multiple choice question must have at least 2 options';
    }
    if (q.type === 'true_false' && (!Array.isArray(q.options) || q.options.length !== 2)) {
      return 'True/false question must have exactly 2 options';
    }
  }
  return null;
}

// ─── Handler ─────────────────────────────────────────────────

export async function handler(
  event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> {
  try {
    // 1. Extract session ID from headers
    const sessionId =
      event.headers['x-session-id'] ??
      event.headers['X-Session-Id'] ??
      crypto.randomUUID();

    // 2. Parse and validate body
    let parsed: GenerateQuizRequest;
    try {
      parsed = JSON.parse(event.body ?? '{}') as GenerateQuizRequest;
    } catch {
      return errorResponse(400, ErrorCode.COURSE_NOT_FOUND, 'Invalid request body.');
    }

    const { courseId, resourceId } = parsed;

    if (!courseId || typeof courseId !== 'string') {
      return errorResponse(400, ErrorCode.COURSE_NOT_FOUND, 'courseId is required.');
    }
    if (!resourceId || typeof resourceId !== 'string') {
      return errorResponse(400, ErrorCode.RESOURCE_NOT_FOUND, 'resourceId is required.');
    }

    // 3. Verify course exists in DynamoDB
    const courseItem = await getItem(
      `${KEY_PREFIX.SESSION}${sessionId}`,
      `${KEY_PREFIX.COURSE}${courseId}`,
    );
    if (!courseItem) {
      return errorResponse(404, ErrorCode.COURSE_NOT_FOUND, 'Course not found.');
    }

    // 4. Fetch resource summary from S3
    let summary;
    try {
      summary = await getResourceSummary(sessionId, courseId, resourceId);
    } catch (err) {
      if (
        err instanceof Error &&
        (err.name === 'NoSuchKey' || err.message.includes('NoSuchKey'))
      ) {
        return errorResponse(404, ErrorCode.RESOURCE_NOT_FOUND, 'Resource summary not found.');
      }
      throw err;
    }

    // 5. Send summary to Bedrock to generate quiz
    let bedrockQuiz: BedrockQuizResponse;
    try {
      const userMessage = JSON.stringify({
        title: summary.title,
        contentType: summary.contentType,
        summary: summary.summary,
        keyTopics: summary.keyTopics,
      });

      bedrockQuiz = await converseAndParseJSON<BedrockQuizResponse>(
        QUIZ_GENERATION_SYSTEM_PROMPT,
        [{ role: 'user', content: [{ text: userMessage }] }],
        4096,
      );
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('timeout') || err.name === 'TimeoutError')
      ) {
        return errorResponse(504, ErrorCode.AI_TIMEOUT, 'AI quiz generation timed out. Please try again.');
      }
      // JSON parse failures from converseAndParseJSON
      if (err instanceof SyntaxError) {
        return errorResponse(500, ErrorCode.AI_PARSE_ERROR, 'Failed to parse AI quiz response.');
      }
      throw err;
    }

    // 6. Validate quiz
    const validationError = validateQuiz(bedrockQuiz);
    if (validationError) {
      console.error('Invalid quiz from Bedrock:', validationError);
      return errorResponse(500, ErrorCode.AI_PARSE_ERROR, `Invalid quiz generated: ${validationError}`);
    }

    // 7. Build full questions with IDs
    const quizId = crypto.randomUUID();
    const ttl = calculateTTL();
    const now = new Date().toISOString();

    const questions: Question[] = bedrockQuiz.questions.map((q, i) => ({
      questionId: q.questionId || crypto.randomUUID(),
      type: q.type,
      text: q.text,
      options: q.options,
      correctAnswer: q.correctAnswer,
      explanation: q.explanation,
      order: q.order ?? i,
    }));

    // 8. Store quiz in DynamoDB (PK: COURSE#<courseId>, SK: QUIZ#<resourceId>)
    await putItem({
      PK: `${KEY_PREFIX.COURSE}${courseId}`,
      SK: `${KEY_PREFIX.QUIZ}${resourceId}`,
      quizId,
      resourceId,
      courseId,
      sessionId,
      questions,
      createdAt: now,
      ttl,
    });

    // 9. Also store a lookup record for direct quizId access (used by scoreQuiz)
    await putItem({
      PK: `${KEY_PREFIX.QUIZ}${quizId}`,
      SK: KEY_PREFIX.META,
      courseId,
      resourceId,
      sessionId,
      questions,
      createdAt: now,
      ttl,
    });

    // 10. Return response — strip correctAnswer and explanation from questions
    const responseQuestions: GenerateQuizQuestion[] = questions.map((q) => ({
      questionId: q.questionId,
      type: q.type,
      text: q.text,
      options: q.options,
      order: q.order,
    }));

    const response: GenerateQuizResponse = {
      quizId,
      resourceId,
      questions: responseQuestions,
    };

    return jsonResponse(200, response);
  } catch (err) {
    console.error('generateQuiz error:', err);

    if (
      err instanceof Error &&
      (err.message.includes('timeout') || err.name === 'TimeoutError')
    ) {
      return errorResponse(504, ErrorCode.AI_TIMEOUT, 'Request timed out. Please try again.');
    }

    return errorResponse(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
  }
}
