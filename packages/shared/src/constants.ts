/**
 * Shared constants for OpenPath.
 */

// ─── DynamoDB key prefixes ───────────────────────────────────

export const KEY_PREFIX = {
  SESSION: 'SESSION#',
  SEARCH: 'SEARCH#',
  COURSE: 'COURSE#',
  MODULE: 'MODULE#',
  QUIZ: 'QUIZ#',
  ATTEMPT: 'ATTEMPT#',
  PROGRESS: 'PROGRESS#',
  CHAT: 'CHAT#',
  RESOURCE: 'RESOURCE#',
  META: 'META',
  QUIZATTEMPT: 'QUIZATTEMPT#',
} as const;

// ─── TTL ─────────────────────────────────────────────────────

/** 24 hours in seconds */
export const TTL_DURATION_SECONDS = 24 * 60 * 60; // 86400

// ─── Content types ───────────────────────────────────────────

export enum ContentTypeEnum {
  VIDEO = 'video',
  ARTICLE = 'article',
  TEXTBOOK = 'textbook',
  REPOSITORY = 'repository',
  DOCUMENTATION = 'documentation',
  TUTORIAL = 'tutorial',
}

// ─── Error codes ─────────────────────────────────────────────

export enum ErrorCode {
  INVALID_SESSION = 'INVALID_SESSION',
  INVALID_TOPIC = 'INVALID_TOPIC',
  NO_RESOURCES_FOUND = 'NO_RESOURCES_FOUND',
  INSUFFICIENT_SELECTION = 'INSUFFICIENT_SELECTION',
  SEARCH_NOT_FOUND = 'SEARCH_NOT_FOUND',
  COURSE_NOT_FOUND = 'COURSE_NOT_FOUND',
  RESOURCE_NOT_FOUND = 'RESOURCE_NOT_FOUND',
  QUIZ_NOT_FOUND = 'QUIZ_NOT_FOUND',
  AI_TIMEOUT = 'AI_TIMEOUT',
  AI_THROTTLED = 'AI_THROTTLED',
  SEARCH_API_ERROR = 'SEARCH_API_ERROR',
  STORAGE_ERROR = 'STORAGE_ERROR',
  AI_PARSE_ERROR = 'AI_PARSE_ERROR',
}
