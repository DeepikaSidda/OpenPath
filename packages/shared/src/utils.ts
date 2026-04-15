/**
 * Shared pure utility functions for OpenPath.
 */

import type { Resource, ContentType, ChatMessage } from './types.js';

/**
 * A raw resource that may include an `isFree` flag from the search API.
 * Defaults to true if not specified (we deal with free resources).
 */
export interface RawResource extends Resource {
  isFree?: boolean;
}

/**
 * Filters resources to only those that are freely accessible.
 * If `isFree` is not specified, the resource is assumed free.
 */
export function filterFreeResources(resources: RawResource[]): RawResource[] {
  return resources.filter((r) => r.isFree !== false);
}

/**
 * Maps a raw search API result to a Resource.
 * Throws if any required field is missing or empty.
 */
export function mapRawToResource(raw: Record<string, unknown>): Resource {
  const requiredFields = [
    'title',
    'url',
    'contentType',
    'estimatedMinutes',
    'description',
    'source',
  ] as const;

  for (const field of requiredFields) {
    const value = raw[field];
    if (value === undefined || value === null) {
      throw new Error(`Missing required field: ${field}`);
    }
    if (typeof value === 'string' && value.trim() === '') {
      throw new Error(`Required field is empty: ${field}`);
    }
  }

  return {
    resourceId: typeof raw['resourceId'] === 'string' && raw['resourceId'] !== ''
      ? raw['resourceId']
      : crypto.randomUUID(),
    title: raw['title'] as string,
    url: raw['url'] as string,
    contentType: raw['contentType'] as ContentType,
    estimatedMinutes: Number(raw['estimatedMinutes']),
    description: raw['description'] as string,
    source: raw['source'] as string,
  };
}


/**
 * Groups resources by their content type into a Record.
 */
export function groupByContentType(resources: Resource[]): Record<ContentType, Resource[]> {
  const groups = {} as Record<ContentType, Resource[]>;
  for (const resource of resources) {
    if (!groups[resource.contentType]) {
      groups[resource.contentType] = [];
    }
    groups[resource.contentType].push(resource);
  }
  return groups;
}

/**
 * Sums `estimatedMinutes` for all resources in the array.
 */
export function calculateTotalTime(resources: Pick<Resource, 'estimatedMinutes'>[]): number {
  return resources.reduce((sum, r) => sum + r.estimatedMinutes, 0);
}

/**
 * Returns true iff the selected count is at least 2.
 */
export function canBuildCourse(selectedCount: number): boolean {
  return selectedCount >= 2;
}

/**
 * Calculates quiz score as (correct / total) × 100.
 * Comparison is case-insensitive with trimming.
 */
export function calculateScore(answers: string[], correctAnswers: string[]): number {
  if (correctAnswers.length === 0) return 0;
  const correct = answers.reduce((count, answer, i) => {
    if (i >= correctAnswers.length) return count;
    return answer.trim().toLowerCase() === correctAnswers[i].trim().toLowerCase()
      ? count + 1
      : count;
  }, 0);
  return (correct / correctAnswers.length) * 100;
}

/**
 * Returns true iff score is strictly less than 60.
 */
export function shouldRecommendReview(score: number): boolean {
  return score < 60;
}

/**
 * Calculates module completion as (completed / total) × 100.
 */
export function calculateModuleCompletion(completed: number, total: number): number {
  if (total === 0) return 0;
  return (completed / total) * 100;
}

/**
 * Calculates course completion as (completedResources / totalResources) × 100.
 */
export function calculateCourseCompletion(completedResources: number, totalResources: number): number {
  if (totalResources === 0) return 0;
  return (completedResources / totalResources) * 100;
}

/**
 * Returns true iff completedCount equals totalCount.
 */
export function isModuleComplete(completedCount: number, totalCount: number): boolean {
  return completedCount === totalCount;
}

/**
 * Appends a new message to the conversation history and returns the ordered array.
 */
export function buildConversationHistory(
  messages: ChatMessage[],
  newMessage: ChatMessage,
): ChatMessage[] {
  return [...messages, newMessage];
}

/**
 * Returns true iff count is between 3 and 5 inclusive.
 */
export function validateQuizQuestionCount(count: number): boolean {
  return count >= 3 && count <= 5;
}
