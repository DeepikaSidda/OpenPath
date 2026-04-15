/**
 * DynamoDB single-table helper module for OpenPath.
 *
 * Provides a DocumentClient, key-builder functions that use the shared
 * KEY_PREFIX constants, generic CRUD helpers, and a TTL calculator.
 */

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import type {
  PutCommandInput,
  GetCommandInput,
  QueryCommandInput,
  UpdateCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { KEY_PREFIX, TTL_DURATION_SECONDS } from '@openpath/shared';

// ─── Table name ──────────────────────────────────────────────

export const TABLE_NAME = process.env.TABLE_NAME ?? 'OpenPathTable';

// ─── DynamoDB DocumentClient ─────────────────────────────────

const ddbClient = new DynamoDBClient({});

export const docClient = DynamoDBDocumentClient.from(ddbClient, {
  marshallOptions: { removeUndefinedValues: true },
});

// ─── Key builder functions ───────────────────────────────────

/** `SESSION#<sessionId>` */
export const sessionPK = (sessionId: string): string =>
  `${KEY_PREFIX.SESSION}${sessionId}`;

/** `SEARCH#<searchId>` */
export const searchPK = (searchId: string): string =>
  `${KEY_PREFIX.SEARCH}${searchId}`;

/** `COURSE#<courseId>` — used as both PK and SK depending on entity */
export const courseSK = (courseId: string): string =>
  `${KEY_PREFIX.COURSE}${courseId}`;

/** `MODULE#<moduleId>` */
export const modulePK = (moduleId: string): string =>
  `${KEY_PREFIX.MODULE}${moduleId}`;

/** `QUIZ#<resourceId>` */
export const quizSK = (resourceId: string): string =>
  `${KEY_PREFIX.QUIZ}${resourceId}`;

/** `PROGRESS#<resourceId>` */
export const progressSK = (resourceId: string): string =>
  `${KEY_PREFIX.PROGRESS}${resourceId}`;

/** `CHAT#<timestamp>#<role>` */
export const chatSK = (timestamp: string, role: string): string =>
  `${KEY_PREFIX.CHAT}${timestamp}#${role}`;

// ─── TTL calculator ──────────────────────────────────────────

/** Returns a Unix epoch (seconds) 24 hours from now. */
export const calculateTTL = (): number =>
  Math.floor(Date.now() / 1000) + TTL_DURATION_SECONDS;

// ─── Generic CRUD helpers ────────────────────────────────────

/** Put a single item into the table. */
export async function putItem(
  item: Record<string, unknown>,
): Promise<void> {
  const params: PutCommandInput = {
    TableName: TABLE_NAME,
    Item: item,
  };
  await docClient.send(new PutCommand(params));
}

/** Get a single item by PK + SK. */
export async function getItem(
  pk: string,
  sk: string,
): Promise<Record<string, unknown> | undefined> {
  const params: GetCommandInput = {
    TableName: TABLE_NAME,
    Key: { PK: pk, SK: sk },
  };
  const result = await docClient.send(new GetCommand(params));
  return result.Item as Record<string, unknown> | undefined;
}

/** Query items by PK with an optional SK begins-with prefix. */
export async function queryItems(
  pk: string,
  skPrefix?: string,
): Promise<Record<string, unknown>[]> {
  const params: QueryCommandInput = {
    TableName: TABLE_NAME,
    KeyConditionExpression: skPrefix
      ? 'PK = :pk AND begins_with(SK, :sk)'
      : 'PK = :pk',
    ExpressionAttributeValues: skPrefix
      ? { ':pk': pk, ':sk': skPrefix }
      : { ':pk': pk },
  };
  const result = await docClient.send(new QueryCommand(params));
  return (result.Items ?? []) as Record<string, unknown>[];
}

/** Update an item with an update expression. */
export async function updateItem(
  pk: string,
  sk: string,
  updateExpression: string,
  expressionAttributeValues: Record<string, unknown>,
  expressionAttributeNames?: Record<string, string>,
): Promise<void> {
  const params: UpdateCommandInput = {
    TableName: TABLE_NAME,
    Key: { PK: pk, SK: sk },
    UpdateExpression: updateExpression,
    ExpressionAttributeValues: expressionAttributeValues,
    ...(expressionAttributeNames && {
      ExpressionAttributeNames: expressionAttributeNames,
    }),
  };
  await docClient.send(new UpdateCommand(params));
}
