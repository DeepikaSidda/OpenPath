/**
 * scoreQuiz Lambda — POST /quizzes/{quizId}/submit
 *
 * Fetches the quiz from DynamoDB (via the QUIZ#<quizId>/META lookup record),
 * scores the student's answers using shared utils, sends answers + correct
 * answers to Bedrock for explanation generation, and stores the attempt.
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { converseAndParseJSON } from '../bedrock.js';
import { putItem, getItem, calculateTTL } from '../db.js';
import {
  ErrorCode,
  KEY_PREFIX,
  calculateScore,
  shouldRecommendReview,
} from '@openpath/shared';
import type {
  SubmitQuizRequest,
  SubmitQuizResponse,
  SubmitQuizQuestionResult,
  ApiErrorResponse,
} from '@openpath/shared';
import type { Question } from '@openpath/shared';

// ─── Bedrock prompt ──────────────────────────────────────────

const EXPLANATION_SYSTEM_PROMPT = `You are an educational assistant. Given a list of quiz questions with the student's answers and the correct answers, generate a brief explanation for each question explaining why the correct answer is right.

Return a JSON object with:
- explanations: an array of objects, each with:
  - questionId: the question ID
  - explanation: a brief 1-2 sentence explanation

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
): APIGatewayProxyResult {
  const body: ApiErrorResponse = { error, message };
  return jsonResponse(statusCode, body);
}

// ─── Types ───────────────────────────────────────────────────

interface BedrockExplanationResponse {
  explanations: {
    questionId: string;
    explanation: string;
  }[];
}

// ─── Handler ─────────────────────────────────────────────────

export async function handler(
  event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> {
  try {
    // 1. Extract quizId from path parameters
    const quizId = event.pathParameters?.quizId;
    if (!quizId || typeof quizId !== 'string') {
      return errorResponse(400, ErrorCode.QUIZ_NOT_FOUND, 'quizId path parameter is required.');
    }

    // 2. Parse and validate body
    let parsed: SubmitQuizRequest;
    try {
      parsed = JSON.parse(event.body ?? '{}') as SubmitQuizRequest;
    } catch {
      return errorResponse(400, ErrorCode.QUIZ_NOT_FOUND, 'Invalid request body.');
    }

    const { answers } = parsed;
    if (!Array.isArray(answers) || answers.length === 0) {
      return errorResponse(400, ErrorCode.QUIZ_NOT_FOUND, 'answers array is required and must not be empty.');
    }

    // 3. Fetch quiz from DynamoDB using the QUIZ#<quizId>/META lookup record
    const quizItem = await getItem(
      `${KEY_PREFIX.QUIZ}${quizId}`,
      KEY_PREFIX.META,
    );

    if (!quizItem) {
      return errorResponse(404, ErrorCode.QUIZ_NOT_FOUND, 'Quiz not found.');
    }

    const courseId = quizItem['courseId'] as string;
    const resourceId = quizItem['resourceId'] as string;
    const questions = quizItem['questions'] as Question[];

    // 4. Build answer maps for scoring
    const questionMap = new Map(questions.map((q) => [q.questionId, q]));
    const studentAnswerMap = new Map(answers.map((a) => [a.questionId, a.answer]));

    // Build ordered arrays for calculateScore
    const orderedStudentAnswers: string[] = [];
    const orderedCorrectAnswers: string[] = [];

    for (const question of questions) {
      orderedCorrectAnswers.push(question.correctAnswer);
      orderedStudentAnswers.push(studentAnswerMap.get(question.questionId) ?? '');
    }

    // 5. Calculate score using shared utility
    const score = calculateScore(orderedStudentAnswers, orderedCorrectAnswers);
    const passed = score >= 60;

    // 6. Send answers + correct answers to Bedrock for explanation generation
    let explanationMap = new Map<string, string>();
    try {
      const userMessage = JSON.stringify(
        questions.map((q) => ({
          questionId: q.questionId,
          text: q.text,
          type: q.type,
          correctAnswer: q.correctAnswer,
          studentAnswer: studentAnswerMap.get(q.questionId) ?? '',
          options: q.options,
        })),
      );

      const bedrockResponse = await converseAndParseJSON<BedrockExplanationResponse>(
        EXPLANATION_SYSTEM_PROMPT,
        [{ role: 'user', content: [{ text: userMessage }] }],
        2048,
      );

      if (bedrockResponse.explanations && Array.isArray(bedrockResponse.explanations)) {
        explanationMap = new Map(
          bedrockResponse.explanations.map((e) => [e.questionId, e.explanation]),
        );
      }
    } catch (err) {
      // If Bedrock fails for explanations, fall back to stored explanations
      console.warn('Bedrock explanation generation failed, using stored explanations:', err);
      explanationMap = new Map(questions.map((q) => [q.questionId, q.explanation]));
    }

    // 7. Determine recommendation
    const recommend = shouldRecommendReview(score);
    const recommendation = recommend
      ? 'We recommend reviewing this resource before moving on. Focus on the topics you missed.'
      : null;

    // 8. Build per-question results
    const results: SubmitQuizQuestionResult[] = questions.map((q) => {
      const studentAnswer = studentAnswerMap.get(q.questionId) ?? '';
      const isCorrect =
        studentAnswer.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();

      return {
        questionId: q.questionId,
        correct: isCorrect,
        correctAnswer: q.correctAnswer,
        explanation: explanationMap.get(q.questionId) ?? q.explanation,
      };
    });

    // 9. Store quiz attempt in DynamoDB
    const ttl = calculateTTL();
    const now = new Date().toISOString();

    const attemptAnswers = questions.map((q) => ({
      questionId: q.questionId,
      studentAnswer: studentAnswerMap.get(q.questionId) ?? '',
      correct:
        (studentAnswerMap.get(q.questionId) ?? '').trim().toLowerCase() ===
        q.correctAnswer.trim().toLowerCase(),
    }));

    await putItem({
      PK: `${KEY_PREFIX.QUIZ}${quizId}`,
      SK: `${KEY_PREFIX.ATTEMPT}${now}`,
      GSI1PK: `${KEY_PREFIX.COURSE}${courseId}`,
      GSI1SK: `${KEY_PREFIX.QUIZATTEMPT}${resourceId}#${now}`,
      quizId,
      courseId,
      resourceId,
      score,
      passed,
      answers: attemptAnswers,
      createdAt: now,
      ttl,
    });

    // 10. Update progress record for the resource
    await putItem({
      PK: `${KEY_PREFIX.COURSE}${courseId}`,
      SK: `${KEY_PREFIX.PROGRESS}${resourceId}`,
      resourceId,
      completed: true,
      completedAt: now,
      latestQuizScore: score,
      ttl,
    });

    // 11. Return SubmitQuizResponse
    const response: SubmitQuizResponse = {
      quizId,
      score,
      passed,
      results,
      recommendation,
    };

    return jsonResponse(200, response);
  } catch (err) {
    console.error('scoreQuiz error:', err);

    if (
      err instanceof Error &&
      (err.message.includes('timeout') || err.name === 'TimeoutError')
    ) {
      return errorResponse(504, ErrorCode.AI_TIMEOUT, 'Request timed out. Please try again.');
    }

    return errorResponse(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
  }
}
