/**
 * API request and response types for all OpenPath endpoints.
 * Matches the contracts defined in the design document.
 */

import type {
  ContentType,
  QuestionType,
  Citation,
} from './types.js';

// ─── POST /search ────────────────────────────────────────────

export interface SearchRequest {
  topic: string;
}

export interface SearchResponseResource {
  resourceId: string;
  title: string;
  url: string;
  contentType: ContentType;
  estimatedMinutes: number;
  description: string;
  source: string;
}

export interface SearchResponse {
  searchId: string;
  topic: string;
  resources: SearchResponseResource[];
}

// ─── POST /courses ───────────────────────────────────────────

export interface BuildCourseRequest {
  searchId: string;
  selectedResourceIds: string[];
}

export interface BuildCourseModuleResource {
  resourceId: string;
  title: string;
  url: string;
  contentType: string;
  estimatedMinutes: number;
  order: number;
}

export interface BuildCourseModule {
  moduleId: string;
  title: string;
  learningObjective: string;
  resources: BuildCourseModuleResource[];
  order: number;
}

export interface BuildCourseResponse {
  courseId: string;
  title: string;
  description: string;
  totalEstimatedMinutes: number;
  modules: BuildCourseModule[];
}

// ─── POST /quizzes ───────────────────────────────────────────

export interface GenerateQuizRequest {
  courseId: string;
  resourceId: string;
}

export interface GenerateQuizQuestion {
  questionId: string;
  type: QuestionType;
  text: string;
  options: string[] | null;
  order: number;
}

export interface GenerateQuizResponse {
  quizId: string;
  resourceId: string;
  questions: GenerateQuizQuestion[];
}

// ─── POST /quizzes/{quizId}/submit ───────────────────────────

export interface SubmitQuizAnswer {
  questionId: string;
  answer: string;
}

export interface SubmitQuizRequest {
  answers: SubmitQuizAnswer[];
}

export interface SubmitQuizQuestionResult {
  questionId: string;
  correct: boolean;
  correctAnswer: string;
  explanation: string;
}

export interface SubmitQuizResponse {
  quizId: string;
  score: number;
  passed: boolean;
  results: SubmitQuizQuestionResult[];
  recommendation: string | null;
}

// ─── POST /chat ──────────────────────────────────────────────

export interface ChatRequest {
  courseId: string;
  message: string;
}

export interface ChatResponse {
  reply: string;
  citations: Citation[];
}

// ─── GET /courses/{courseId}/progress ─────────────────────────

export interface ProgressResourceInfo {
  resourceId: string;
  title: string;
  completed: boolean;
  quizScore: number | null;
}

export interface ProgressModuleInfo {
  moduleId: string;
  title: string;
  complete: boolean;
  completionPercentage: number;
  resources: ProgressResourceInfo[];
}

export interface GetProgressResponse {
  courseId: string;
  completionPercentage: number;
  modules: ProgressModuleInfo[];
}

// ─── POST /courses/{courseId}/resources/{resourceId}/complete ─

export interface MarkCompleteResponse {
  resourceId: string;
  completed: true;
  moduleCompletionPercentage: number;
  courseCompletionPercentage: number;
}

// ─── Error response (shared across all endpoints) ────────────

export interface ApiErrorResponse {
  error: string;
  message: string;
  suggestions?: string[];
}
