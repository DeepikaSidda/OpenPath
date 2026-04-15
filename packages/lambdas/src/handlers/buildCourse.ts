/**
 * buildCourse Lambda — POST /courses
 *
 * Takes the user's selected resources from a prior search and builds
 * a structured course via Bedrock, stores summaries in S3, and
 * persists the course/module/resource structure in DynamoDB.
 */

import type { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { converseAndParseJSON } from '../bedrock.js';
import {
  putItem,
  queryItems,
  searchPK,
  sessionPK,
  calculateTTL,
} from '../db.js';
import { putResourceSummary, type ResourceSummary } from '../s3.js';
import {
  ErrorCode,
  KEY_PREFIX,
  calculateTotalTime,
} from '@openpath/shared';
import type {
  BuildCourseRequest,
  BuildCourseResponse,
  BuildCourseModule,
  BuildCourseModuleResource,
  ApiErrorResponse,
} from '@openpath/shared';

// ─── Bedrock prompts ─────────────────────────────────────────

const COURSE_STRUCTURE_SYSTEM_PROMPT = `You are an expert curriculum designer. Given a list of educational resources, organize them into a structured course with logical modules.

Group resources by subtopic similarity and sequence modules from foundational concepts to advanced topics. Sequence resources within each module in a logical learning order.

Return a JSON object with:
- title: a concise course title
- description: a 1-2 sentence course description
- difficulty: one of "beginner", "intermediate", "advanced" — assess based on the resource titles and descriptions
- modules: an array of module objects, each with:
  - moduleId: a unique UUID string
  - title: module title
  - learningObjective: a clear learning objective for the module
  - resourceIds: array of resourceId strings assigned to this module
  - order: zero-based module order (0, 1, 2, ...)

Every provided resourceId MUST appear in exactly one module. Do not omit or duplicate any resource.

Respond with ONLY valid JSON — no markdown, no explanation.`;

const RESOURCE_SUMMARY_SYSTEM_PROMPT = `You are an educational content summarizer. Given a resource's title, URL, and content type, generate a comprehensive summary.

Return a JSON object with:
- summary: a detailed summary of the resource content (500-1000 words). Since you may not have access to the actual content, infer what the resource covers based on its title, URL, and content type.
- keyTopics: an array of 3-8 key topics covered by this resource

Respond with ONLY valid JSON — no markdown, no explanation.`;

// ─── Types ───────────────────────────────────────────────────

interface BedrockCourseStructure {
  title: string;
  description: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  modules: {
    moduleId: string;
    title: string;
    learningObjective: string;
    resourceIds: string[];
    order: number;
  }[];
}

interface BedrockResourceSummary {
  summary: string;
  keyTopics: string[];
}

interface DynamoResource {
  resourceId: string;
  title: string;
  url: string;
  contentType: string;
  estimatedMinutes: number;
  description: string;
  source: string;
}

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

/** Zero-pad a number to 3 digits for sort key ordering. */
function zeroPad(n: number): string {
  return String(n).padStart(3, '0');
}

/** Validate the course structure returned by Bedrock. */
function validateCourseStructure(course: BedrockCourseStructure): string | null {
  if (!course.title || course.title.trim() === '') return 'Course title is empty';
  if (!course.description || course.description.trim() === '') return 'Course description is empty';
  if (!Array.isArray(course.modules) || course.modules.length === 0) return 'Course has no modules';

  for (const mod of course.modules) {
    if (!mod.title || mod.title.trim() === '') return `Module missing title`;
    if (!mod.learningObjective || mod.learningObjective.trim() === '')
      return `Module "${mod.title}" missing learning objective`;
    if (!Array.isArray(mod.resourceIds) || mod.resourceIds.length === 0)
      return `Module "${mod.title}" has no resources`;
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
    let parsed: BuildCourseRequest;
    try {
      parsed = JSON.parse(event.body ?? '{}') as BuildCourseRequest;
    } catch {
      return errorResponse(400, ErrorCode.INSUFFICIENT_SELECTION, 'Invalid request body.');
    }

    const { searchId, selectedResourceIds } = parsed;

    if (!searchId || typeof searchId !== 'string') {
      return errorResponse(400, ErrorCode.INSUFFICIENT_SELECTION, 'searchId is required.');
    }

    if (
      !Array.isArray(selectedResourceIds) ||
      selectedResourceIds.length < 2
    ) {
      return errorResponse(
        400,
        ErrorCode.INSUFFICIENT_SELECTION,
        'At least 2 resources must be selected to build a course.',
      );
    }

    // 3. Fetch selected resources from DynamoDB
    const allResources = await queryItems(searchPK(searchId), KEY_PREFIX.RESOURCE);

    if (allResources.length === 0) {
      return errorResponse(
        404,
        ErrorCode.SEARCH_NOT_FOUND,
        'Search not found. Please perform a new search.',
      );
    }

    const selectedSet = new Set(selectedResourceIds);
    const selectedResources: DynamoResource[] = allResources
      .filter((item) => {
        const sk = item['SK'] as string;
        const resourceId = sk.replace(KEY_PREFIX.RESOURCE, '');
        return selectedSet.has(resourceId);
      })
      .map((item) => ({
        resourceId: (item['SK'] as string).replace(KEY_PREFIX.RESOURCE, ''),
        title: item['title'] as string,
        url: item['url'] as string,
        contentType: item['contentType'] as string,
        estimatedMinutes: item['estimatedMinutes'] as number,
        description: item['description'] as string,
        source: item['source'] as string,
      }));

    if (selectedResources.length < 2) {
      return errorResponse(
        400,
        ErrorCode.INSUFFICIENT_SELECTION,
        'At least 2 valid resources must be selected.',
      );
    }

    // 4. Send resources to Bedrock to structure into modules
    let courseStructure: BedrockCourseStructure;
    try {
      const userMessage = JSON.stringify(
        selectedResources.map((r) => ({
          resourceId: r.resourceId,
          title: r.title,
          url: r.url,
          contentType: r.contentType,
          description: r.description,
        })),
      );

      courseStructure = await converseAndParseJSON<BedrockCourseStructure>(
        COURSE_STRUCTURE_SYSTEM_PROMPT,
        [{ role: 'user', content: [{ text: userMessage }] }],
        4096,
      );
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('timeout') || err.name === 'TimeoutError')
      ) {
        return errorResponse(504, ErrorCode.AI_TIMEOUT, 'AI course structuring timed out. Please try again.');
      }
      throw err;
    }

    // 5. Validate course structure
    const validationError = validateCourseStructure(courseStructure);
    if (validationError) {
      console.error('Invalid course structure from Bedrock:', validationError);
      throw new Error(`Invalid course structure: ${validationError}`);
    }

    // 6. Build a resource lookup map
    const resourceMap = new Map(selectedResources.map((r) => [r.resourceId, r]));

    // 7. Generate courseId and prepare data
    const courseId = crypto.randomUUID();
    const ttl = calculateTTL();
    const now = new Date().toISOString();

    // 8. Generate summaries for each resource and store in S3
    for (const resource of selectedResources) {
      try {
        const summaryUserMessage = JSON.stringify({
          title: resource.title,
          url: resource.url,
          contentType: resource.contentType,
          description: resource.description,
        });

        const bedrockSummary = await converseAndParseJSON<BedrockResourceSummary>(
          RESOURCE_SUMMARY_SYSTEM_PROMPT,
          [{ role: 'user', content: [{ text: summaryUserMessage }] }],
          2048,
        );

        const resourceSummary: ResourceSummary = {
          resourceId: resource.resourceId,
          title: resource.title,
          url: resource.url,
          contentType: resource.contentType,
          summary: bedrockSummary.summary,
          keyTopics: bedrockSummary.keyTopics,
          scrapedAt: now,
        };

        await putResourceSummary(sessionId, courseId, resource.resourceId, resourceSummary);
      } catch (err) {
        console.error(`Failed to generate summary for resource ${resource.resourceId}:`, err);
        // Continue with other resources — summary generation is best-effort
      }
    }

    // 9. Persist course in DynamoDB (session-specific + public record for sharing)
    const totalEstimatedMinutes = calculateTotalTime(selectedResources);
    const totalResources = selectedResources.length;

    const courseData = {
      title: courseStructure.title,
      description: courseStructure.description,
      difficulty: courseStructure.difficulty || 'intermediate',
      totalEstimatedMinutes,
      totalResources,
      completedResources: 0,
      createdAt: now,
      ttl,
      sessionId,
    };

    // Session-specific record
    await putItem({
      PK: sessionPK(sessionId),
      SK: `${KEY_PREFIX.COURSE}${courseId}`,
      ...courseData,
    });

    // Public record — anyone with courseId can read this
    await putItem({
      PK: `${KEY_PREFIX.COURSE}${courseId}`,
      SK: 'META',
      ...courseData,
    });

    // 10. Persist modules and module-resource links
    const responseModules: BuildCourseModule[] = [];

    for (const mod of courseStructure.modules) {
      const moduleId = mod.moduleId || crypto.randomUUID();
      const moduleOrder = mod.order;

      // Build module resources from the resource map
      const moduleResources: BuildCourseModuleResource[] = [];
      let resourceOrder = 0;

      for (const resId of mod.resourceIds) {
        const res = resourceMap.get(resId);
        if (!res) continue;

        moduleResources.push({
          resourceId: res.resourceId,
          title: res.title,
          url: res.url,
          contentType: res.contentType,
          estimatedMinutes: res.estimatedMinutes,
          order: resourceOrder,
        });

        // Store module-resource link
        await putItem({
          PK: `${KEY_PREFIX.MODULE}${moduleId}`,
          SK: `${KEY_PREFIX.RESOURCE}${zeroPad(resourceOrder)}`,
          resourceId: res.resourceId,
          title: res.title,
          url: res.url,
          contentType: res.contentType,
          estimatedMinutes: res.estimatedMinutes,
          order: resourceOrder,
          ttl,
        });

        resourceOrder++;
      }

      // Store module
      await putItem({
        PK: `${KEY_PREFIX.COURSE}${courseId}`,
        SK: `${KEY_PREFIX.MODULE}${zeroPad(moduleOrder)}`,
        moduleId,
        title: mod.title,
        learningObjective: mod.learningObjective,
        resourceCount: moduleResources.length,
        completedCount: 0,
        order: moduleOrder,
        ttl,
      });

      responseModules.push({
        moduleId,
        title: mod.title,
        learningObjective: mod.learningObjective,
        resources: moduleResources,
        order: moduleOrder,
      });
    }

    // 11. Return BuildCourseResponse
    const response = {
      courseId,
      title: courseStructure.title,
      description: courseStructure.description,
      difficulty: courseStructure.difficulty || 'intermediate',
      totalEstimatedMinutes,
      modules: responseModules,
    };

    return jsonResponse(200, response);
  } catch (err) {
    console.error('buildCourse error:', err);

    if (
      err instanceof Error &&
      (err.message.includes('timeout') || err.name === 'TimeoutError')
    ) {
      return errorResponse(504, ErrorCode.AI_TIMEOUT, 'Request timed out. Please try again.');
    }

    return errorResponse(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
  }
}
