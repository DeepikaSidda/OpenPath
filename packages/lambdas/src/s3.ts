/**
 * S3 helper module for OpenPath.
 *
 * Stores and retrieves per-resource JSON summaries used by the
 * quiz-generation and AI-tutor Lambdas.
 *
 * Object key layout: `<sessionId>/<courseId>/<resourceId>.json`
 */

import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';

// ─── Bucket name ─────────────────────────────────────────────

export const BUCKET_NAME = process.env.BUCKET_NAME ?? 'openpath-resources';

// ─── S3 client ───────────────────────────────────────────────

const s3Client = new S3Client({});

// ─── Types ───────────────────────────────────────────────────

/** Shape of a resource summary stored in S3. */
export interface ResourceSummary {
  resourceId: string;
  title: string;
  url: string;
  contentType: string;
  /** Bedrock-generated summary (~500-1000 words) */
  summary: string;
  keyTopics: string[];
  scrapedAt: string; // ISO 8601
}

// ─── Helpers ─────────────────────────────────────────────────

/** Build the S3 object key for a resource summary. */
const buildKey = (sessionId: string, courseId: string, resourceId: string) =>
  `${sessionId}/${courseId}/${resourceId}.json`;

/** Build the prefix for listing all summaries in a course. */
const buildCoursePrefix = (sessionId: string, courseId: string) =>
  `${sessionId}/${courseId}/`;

// ─── Public API ──────────────────────────────────────────────

/** Write a resource summary as JSON to S3. */
export async function putResourceSummary(
  sessionId: string,
  courseId: string,
  resourceId: string,
  summary: ResourceSummary,
): Promise<void> {
  await s3Client.send(
    new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: buildKey(sessionId, courseId, resourceId),
      Body: JSON.stringify(summary),
      ContentType: 'application/json',
    }),
  );
}

/** Read and parse a single resource summary from S3. */
export async function getResourceSummary(
  sessionId: string,
  courseId: string,
  resourceId: string,
): Promise<ResourceSummary> {
  const result = await s3Client.send(
    new GetObjectCommand({
      Bucket: BUCKET_NAME,
      Key: buildKey(sessionId, courseId, resourceId),
    }),
  );
  const body = await result.Body!.transformToString();
  return JSON.parse(body) as ResourceSummary;
}

/** List and read all resource summaries for a course. */
export async function getAllResourceSummaries(
  sessionId: string,
  courseId: string,
): Promise<ResourceSummary[]> {
  const prefix = buildCoursePrefix(sessionId, courseId);

  const listResult = await s3Client.send(
    new ListObjectsV2Command({
      Bucket: BUCKET_NAME,
      Prefix: prefix,
    }),
  );

  const keys = (listResult.Contents ?? [])
    .map((obj) => obj.Key)
    .filter((k): k is string => k !== undefined);

  if (keys.length === 0) return [];

  const summaries = await Promise.all(
    keys.map(async (key) => {
      const result = await s3Client.send(
        new GetObjectCommand({ Bucket: BUCKET_NAME, Key: key }),
      );
      const body = await result.Body!.transformToString();
      return JSON.parse(body) as ResourceSummary;
    }),
  );

  return summaries;
}
