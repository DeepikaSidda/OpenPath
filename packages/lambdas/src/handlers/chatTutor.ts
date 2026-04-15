/**
 * chatTutor Lambda — POST /chat
 *
 * Loads all resource summaries for the course from S3, fetches chat
 * history from DynamoDB, and calls Bedrock Converse API with the full
 * context to produce a grounded AI tutor response with citations.
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { converse } from '../bedrock.js';
import {
  putItem,
  queryItems,
  getItem,
  sessionPK,
  courseSK,
  chatSK,
  calculateTTL,
} from '../db.js';
import { getAllResourceSummaries, type ResourceSummary } from '../s3.js';
import {
  ErrorCode,
  KEY_PREFIX,
  buildConversationHistory,
} from '@openpath/shared';
import type {
  ChatRequest,
  ChatResponse,
  ApiErrorResponse,
} from '@openpath/shared';
import type { ChatMessage, Citation } from '@openpath/shared';
import type { Message } from '@aws-sdk/client-bedrock-runtime';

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


/** Build the system prompt with all resource summaries injected as context. */
function buildSystemPrompt(summaries: ResourceSummary[]): string {
  const resourceContext = summaries
    .map(
      (s) =>
        `--- Resource: "${s.title}" (${s.contentType}) ---\nURL: ${s.url}\nKey Topics: ${s.keyTopics.join(', ')}\n\n${s.summary}`,
    )
    .join('\n\n');

  return `You are a personal AI tutor. The student has built a custom course and you have FULL ACCESS to all their selected resources listed below.

CRITICAL INSTRUCTIONS — FOLLOW THESE EXACTLY:
- NEVER say "I don't have access to your course selections" or anything similar. You DO have access — the resources are listed below.
- NEVER ask the student to "specify which resource" — just answer their question directly.
- When the student asks "did you see my courses" or similar, respond with: "Yes! I can see all ${summaries.length} resources in your course. Here's what you're learning:" and list the resource titles.
- Answer ALL questions using the resource summaries below PLUS your general knowledge about the topics.
- Be a confident, knowledgeable tutor. Give detailed answers with examples.
- Use markdown formatting: headers, bullet points, code blocks.
- Cite resources by title when relevant.

THE STUDENT'S COURSE RESOURCES (${summaries.length} resources):
${resourceContext}

You are ready to help. Answer the student's question now.`;
}

/** Extract citations from the assistant's reply by matching resource titles. */
function extractCitations(
  reply: string,
  summaries: ResourceSummary[],
): Citation[] {
  const citations: Citation[] = [];
  const seen = new Set<string>();

  for (const summary of summaries) {
    if (
      reply.includes(summary.title) &&
      !seen.has(summary.resourceId)
    ) {
      seen.add(summary.resourceId);
      citations.push({
        resourceTitle: summary.title,
        resourceId: summary.resourceId,
      });
    }
  }

  return citations;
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
    let parsed: ChatRequest;
    try {
      parsed = JSON.parse(event.body ?? '{}') as ChatRequest;
    } catch {
      return errorResponse(400, ErrorCode.COURSE_NOT_FOUND, 'Invalid request body.');
    }

    const { courseId, message } = parsed;

    if (!courseId || typeof courseId !== 'string') {
      return errorResponse(400, ErrorCode.COURSE_NOT_FOUND, 'courseId is required.');
    }
    if (!message || typeof message !== 'string' || message.trim().length === 0) {
      return errorResponse(400, ErrorCode.COURSE_NOT_FOUND, 'message is required and must be non-empty.');
    }

    // 3. Verify course exists (session-specific or public)
    let courseItem = await getItem(sessionPK(sessionId), courseSK(courseId));
    if (!courseItem) {
      courseItem = await getItem(`${KEY_PREFIX.COURSE}${courseId}`, 'META');
    }
    if (!courseItem) {
      return errorResponse(404, ErrorCode.COURSE_NOT_FOUND, 'Course not found.');
    }

    // Use the original session ID for S3 lookups
    const ownerSessionId = (courseItem['sessionId'] as string) || sessionId;

    // 4. Fetch all resource summaries from S3
    let summaries: ResourceSummary[];
    try {
      summaries = await getAllResourceSummaries(ownerSessionId, courseId);
    } catch {
      summaries = [];
    }

    // 5. Fetch chat history from DynamoDB
    const chatItems = await queryItems(
      `${KEY_PREFIX.COURSE}${courseId}`,
      KEY_PREFIX.CHAT,
    );

    const chatHistory: ChatMessage[] = chatItems.map((item) => ({
      role: item['role'] as ChatMessage['role'],
      content: item['content'] as string,
      citations: (item['citations'] as Citation[] | null) ?? null,
    }));

    // 6. Build conversation history with the new user message
    const userMessage: ChatMessage = {
      role: 'user',
      content: message.trim(),
      citations: null,
    };
    const fullHistory = buildConversationHistory(chatHistory, userMessage);

    // 7. Build system prompt with resource summaries
    const systemPrompt = buildSystemPrompt(summaries);

    // 8. Convert to Bedrock message format
    const bedrockMessages: Message[] = fullHistory.map((msg) => ({
      role: msg.role,
      content: [{ text: msg.content }],
    }));

    // 9. Call Bedrock Converse API
    let reply: string;
    try {
      reply = await converse(systemPrompt, bedrockMessages, 2048);
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('timeout') || err.name === 'TimeoutError')
      ) {
        return errorResponse(504, ErrorCode.AI_TIMEOUT, 'AI tutor timed out. Please try again.');
      }
      if (
        err instanceof Error &&
        (err.name === 'ThrottlingException' ||
          err.message.includes('throttl') ||
          err.message.includes('Too many requests'))
      ) {
        return errorResponse(429, ErrorCode.AI_THROTTLED, 'AI service is busy. Please try again shortly.');
      }
      throw err;
    }

    // 10. Extract citations from the reply
    const citations = extractCitations(reply, summaries);

    // 11. Store user message and assistant response in DynamoDB
    const ttl = calculateTTL();
    const now = new Date().toISOString();

    // Store user message
    await putItem({
      PK: `${KEY_PREFIX.COURSE}${courseId}`,
      SK: chatSK(now, 'user'),
      role: 'user',
      content: message.trim(),
      citations: null,
      ttl,
    });

    // Use a slightly offset timestamp for the assistant message to ensure ordering
    const assistantTimestamp = new Date(Date.now() + 1).toISOString();

    await putItem({
      PK: `${KEY_PREFIX.COURSE}${courseId}`,
      SK: chatSK(assistantTimestamp, 'assistant'),
      role: 'assistant',
      content: reply,
      citations: citations.length > 0 ? citations : null,
      ttl,
    });

    // 12. Return ChatResponse
    const response: ChatResponse = {
      reply,
      citations,
    };

    return jsonResponse(200, response);
  } catch (err) {
    console.error('chatTutor error:', err);

    if (
      err instanceof Error &&
      (err.message.includes('timeout') || err.name === 'TimeoutError')
    ) {
      return errorResponse(504, ErrorCode.AI_TIMEOUT, 'Request timed out. Please try again.');
    }

    if (
      err instanceof Error &&
      (err.name === 'ThrottlingException' ||
        err.message.includes('throttl') ||
        err.message.includes('Too many requests'))
    ) {
      return errorResponse(429, ErrorCode.AI_THROTTLED, 'AI service is busy. Please try again shortly.');
    }

    return errorResponse(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
  }
}
