/**
 * progressTracker Lambda — GET /courses/{courseId}/progress
 *                        — POST /courses/{courseId}/resources/{resourceId}/complete
 *
 * Handles two routes:
 * 1. GET progress: fetches course, modules, resources, and progress records
 *    to calculate per-module and overall completion.
 * 2. POST complete: marks a resource as completed and updates module/course counters.
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import {
  getItem,
  queryItems,
  putItem,
  updateItem,
  sessionPK,
  courseSK,
  progressSK,
  calculateTTL,
} from '../db.js';
import {
  ErrorCode,
  KEY_PREFIX,
  calculateModuleCompletion,
  calculateCourseCompletion,
  isModuleComplete,
} from '@openpath/shared';
import type {
  GetProgressResponse,
  ProgressModuleInfo,
  ProgressResourceInfo,
  MarkCompleteResponse,
  ApiErrorResponse,
} from '@openpath/shared';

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


// ─── GET /courses/{courseId}/progress ─────────────────────────

async function handleGetProgress(
  sessionId: string,
  courseId: string,
): Promise<APIGatewayProxyResult> {
  // 1. Fetch course from DynamoDB — try session-specific first, then public record
  let courseItem = await getItem(sessionPK(sessionId), courseSK(courseId));
  if (!courseItem) {
    // Fallback: try public record (for shared links)
    courseItem = await getItem(`${KEY_PREFIX.COURSE}${courseId}`, 'META');
  }
  if (!courseItem) {
    return errorResponse(404, ErrorCode.COURSE_NOT_FOUND, 'Course not found.');
  }

  // 2. Fetch modules for the course
  const moduleItems = await queryItems(
    `${KEY_PREFIX.COURSE}${courseId}`,
    KEY_PREFIX.MODULE,
  );

  // 3. Fetch progress records for the course
  const progressItems = await queryItems(
    `${KEY_PREFIX.COURSE}${courseId}`,
    KEY_PREFIX.PROGRESS,
  );

  // Build a progress lookup: resourceId → progress record
  const progressMap = new Map<string, Record<string, unknown>>();
  for (const item of progressItems) {
    const resourceId = item['resourceId'] as string;
    if (resourceId) {
      progressMap.set(resourceId, item);
    }
  }

  // 4. For each module, fetch its resources and build progress info
  let totalResources = 0;
  let totalCompleted = 0;

  const modules: ProgressModuleInfo[] = [];

  for (const mod of moduleItems) {
    const moduleId = mod['moduleId'] as string;
    const moduleTitle = mod['title'] as string;

    // Fetch resources for this module
    const resourceItems = await queryItems(
      `${KEY_PREFIX.MODULE}${moduleId}`,
      KEY_PREFIX.RESOURCE,
    );

    const resources: ProgressResourceInfo[] = [];
    let moduleCompleted = 0;

    for (const res of resourceItems) {
      const resourceId = res['resourceId'] as string;
      const progress = progressMap.get(resourceId);
      const completed = progress ? (progress['completed'] as boolean) === true : false;
      const quizScore = progress ? (progress['latestQuizScore'] as number | null) ?? null : null;

      if (completed) {
        moduleCompleted++;
        totalCompleted++;
      }
      totalResources++;

      resources.push({
        resourceId,
        title: res['title'] as string,
        completed,
        quizScore,
      });
    }

    const moduleTotal = resourceItems.length;
    const completionPercentage = calculateModuleCompletion(moduleCompleted, moduleTotal);
    const complete = isModuleComplete(moduleCompleted, moduleTotal);

    modules.push({
      moduleId,
      title: moduleTitle,
      complete,
      completionPercentage,
      resources,
    });
  }

  const courseCompletionPercentage = calculateCourseCompletion(totalCompleted, totalResources);

  const response: GetProgressResponse = {
    courseId,
    completionPercentage: courseCompletionPercentage,
    modules,
  };

  return jsonResponse(200, response);
}

// ─── POST /courses/{courseId}/resources/{resourceId}/complete ─

async function handleMarkComplete(
  sessionId: string,
  courseId: string,
  resourceId: string,
): Promise<APIGatewayProxyResult> {
  // 1. Verify course exists
  const courseItem = await getItem(sessionPK(sessionId), courseSK(courseId));
  if (!courseItem) {
    return errorResponse(404, ErrorCode.COURSE_NOT_FOUND, 'Course not found.');
  }

  // 2. Find which module this resource belongs to by scanning modules
  const moduleItems = await queryItems(
    `${KEY_PREFIX.COURSE}${courseId}`,
    KEY_PREFIX.MODULE,
  );

  let targetModuleId: string | null = null;
  let targetModuleSK: string | null = null;

  for (const mod of moduleItems) {
    const moduleId = mod['moduleId'] as string;
    const resourceItems = await queryItems(
      `${KEY_PREFIX.MODULE}${moduleId}`,
      KEY_PREFIX.RESOURCE,
    );

    const found = resourceItems.some(
      (r) => (r['resourceId'] as string) === resourceId,
    );

    if (found) {
      targetModuleId = moduleId;
      targetModuleSK = mod['SK'] as string;
      break;
    }
  }

  if (!targetModuleId || !targetModuleSK) {
    return errorResponse(404, ErrorCode.RESOURCE_NOT_FOUND, 'Resource not found in this course.');
  }

  // 3. Check if already completed
  const existingProgress = await getItem(
    `${KEY_PREFIX.COURSE}${courseId}`,
    progressSK(resourceId),
  );

  const ttl = calculateTTL();
  const now = new Date().toISOString();

  if (!existingProgress || !(existingProgress['completed'] as boolean)) {
    // 4. Mark resource as completed in DynamoDB progress record
    await putItem({
      PK: `${KEY_PREFIX.COURSE}${courseId}`,
      SK: progressSK(resourceId),
      resourceId,
      moduleId: targetModuleId,
      completed: true,
      completedAt: now,
      latestQuizScore: existingProgress
        ? (existingProgress['latestQuizScore'] as number | null) ?? null
        : null,
      ttl,
    });

    // 5. Update module completedCount
    await updateItem(
      `${KEY_PREFIX.COURSE}${courseId}`,
      targetModuleSK,
      'SET completedCount = completedCount + :inc',
      { ':inc': 1 },
    );

    // 6. Update course completedResources
    await updateItem(
      sessionPK(sessionId),
      courseSK(courseId),
      'SET completedResources = completedResources + :inc',
      { ':inc': 1 },
    );
  }

  // 7. Calculate updated percentages
  // Re-fetch module to get updated counts
  const updatedModule = await getItem(
    `${KEY_PREFIX.COURSE}${courseId}`,
    targetModuleSK,
  );

  const moduleCompletedCount = (updatedModule?.['completedCount'] as number) ?? 0;
  const moduleResourceCount = (updatedModule?.['resourceCount'] as number) ?? 0;
  const moduleCompletionPercentage = calculateModuleCompletion(
    moduleCompletedCount,
    moduleResourceCount,
  );

  // Re-fetch course to get updated counts
  const updatedCourse = await getItem(sessionPK(sessionId), courseSK(courseId));
  const courseCompletedResources = (updatedCourse?.['completedResources'] as number) ?? 0;
  const courseTotalResources = (updatedCourse?.['totalResources'] as number) ?? 0;
  const courseCompletionPercentage = calculateCourseCompletion(
    courseCompletedResources,
    courseTotalResources,
  );

  const response: MarkCompleteResponse = {
    resourceId,
    completed: true,
    moduleCompletionPercentage,
    courseCompletionPercentage,
  };

  return jsonResponse(200, response);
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

    const method = event.httpMethod?.toUpperCase();
    const path = event.path ?? event.resource ?? '';
    const courseId = event.pathParameters?.courseId;

    if (!courseId || typeof courseId !== 'string') {
      return errorResponse(400, ErrorCode.COURSE_NOT_FOUND, 'courseId path parameter is required.');
    }

    // Route: POST /courses/{courseId}/resources/{resourceId}/complete
    if (method === 'POST' && path.includes('/complete')) {
      const resourceId = event.pathParameters?.resourceId;
      if (!resourceId || typeof resourceId !== 'string') {
        return errorResponse(400, ErrorCode.RESOURCE_NOT_FOUND, 'resourceId path parameter is required.');
      }
      return handleMarkComplete(sessionId, courseId, resourceId);
    }

    // Route: GET /courses/{courseId}/progress
    if (method === 'GET') {
      return handleGetProgress(sessionId, courseId);
    }

    return errorResponse(400, 'INVALID_REQUEST', 'Unsupported method or route.');
  } catch (err) {
    console.error('progressTracker error:', err);
    return errorResponse(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
  }
}
