/**
 * myLearning Lambda — GET /my-learning & POST /my-learning
 *
 * Stores and retrieves the user's saved courses list in DynamoDB.
 * No TTL — courses persist permanently.
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { putItem, queryItems, getItem, sessionPK } from '../db.js';
import { KEY_PREFIX } from '@openpath/shared';

function jsonResponse(statusCode: number, body: unknown): APIGatewayProxyResult {
  return { statusCode, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) };
}

export async function handler(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  try {
    const sessionId = event.headers['x-session-id'] ?? event.headers['X-Session-Id'] ?? '';
    if (!sessionId) return jsonResponse(400, { error: 'Session ID required' });

    const method = event.httpMethod?.toUpperCase();

    // GET /my-learning — list all saved courses
    if (method === 'GET') {
      const items = await queryItems(sessionPK(sessionId), 'MYCOURSE#');
      const courses = items.map((item) => ({
        courseId: item['courseId'],
        title: item['title'],
        description: item['description'],
        totalEstimatedMinutes: item['totalEstimatedMinutes'],
        moduleCount: item['moduleCount'],
        resourceCount: item['resourceCount'],
        createdAt: item['createdAt'],
      }));
      // Sort newest first
      courses.sort((a: any, b: any) => (b.createdAt as string).localeCompare(a.createdAt as string));
      return jsonResponse(200, { courses });
    }

    // POST /my-learning — save a course
    if (method === 'POST') {
      const body = JSON.parse(event.body ?? '{}');
      const { courseId, title, description, totalEstimatedMinutes, moduleCount, resourceCount } = body;

      if (!courseId || !title) return jsonResponse(400, { error: 'courseId and title required' });

      await putItem({
        PK: sessionPK(sessionId),
        SK: `MYCOURSE#${courseId}`,
        courseId,
        title,
        description: description ?? '',
        totalEstimatedMinutes: totalEstimatedMinutes ?? 0,
        moduleCount: moduleCount ?? 0,
        resourceCount: resourceCount ?? 0,
        createdAt: new Date().toISOString(),
        // No TTL — persists permanently
      });

      return jsonResponse(200, { saved: true });
    }

    // DELETE /my-learning?courseId=xxx — remove a course
    if (method === 'DELETE') {
      const courseId = event.queryStringParameters?.courseId;
      if (!courseId) return jsonResponse(400, { error: 'courseId required' });

      // Delete by overwriting with a delete marker (or use DeleteCommand)
      const { DynamoDBClient } = await import('@aws-sdk/client-dynamodb');
      const { DynamoDBDocumentClient, DeleteCommand } = await import('@aws-sdk/lib-dynamodb');
      const client = DynamoDBDocumentClient.from(new DynamoDBClient({}));
      await client.send(new DeleteCommand({
        TableName: process.env.TABLE_NAME ?? 'OpenPathTable',
        Key: { PK: sessionPK(sessionId), SK: `MYCOURSE#${courseId}` },
      }));

      return jsonResponse(200, { deleted: true });
    }

    return jsonResponse(400, { error: 'Unsupported method' });
  } catch (err) {
    console.error('myLearning error:', err);
    return jsonResponse(500, { error: 'Internal error' });
  }
}
