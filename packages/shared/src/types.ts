/**
 * Shared entity interfaces for OpenPath.
 * Derived from the DynamoDB single-table design in the design document.
 */

/** Content type for a learning resource */
export type ContentType =
  | 'video'
  | 'article'
  | 'textbook'
  | 'repository'
  | 'documentation'
  | 'tutorial';

/** Question type for quizzes */
export type QuestionType = 'multiple_choice' | 'true_false' | 'short_answer';

/** Chat message role */
export type ChatRole = 'user' | 'assistant';

/** A free educational resource discovered by the search system */
export interface Resource {
  resourceId: string;
  title: string;
  url: string;
  contentType: ContentType;
  estimatedMinutes: number;
  description: string;
  source: string;
}

/** A search result stored in DynamoDB, extends Resource with search metadata */
export interface SearchResult extends Resource {
  searchId: string;
  sessionId: string;
  topic: string;
  createdAt: string;
  ttl: number;
}

/** A resource within a module, with ordering info */
export interface ModuleResource {
  resourceId: string;
  title: string;
  url: string;
  contentType: ContentType;
  estimatedMinutes: number;
  order: number;
}

/** A module within a course */
export interface Module {
  moduleId: string;
  title: string;
  learningObjective: string;
  resources: ModuleResource[];
  order: number;
}

/** A structured course built from selected resources */
export interface Course {
  courseId: string;
  title: string;
  description: string;
  totalEstimatedMinutes: number;
  modules: Module[];
}

/** A single quiz question */
export interface Question {
  questionId: string;
  type: QuestionType;
  text: string;
  options: string[] | null;
  correctAnswer: string;
  explanation: string;
  order: number;
}

/** A quiz generated for a specific resource */
export interface Quiz {
  quizId: string;
  resourceId: string;
  questions: Question[];
  createdAt: string;
  ttl: number;
}

/** A student's answer to a single question */
export interface QuizAnswer {
  questionId: string;
  answer: string;
}

/** Result for a single question after grading */
export interface QuestionResult {
  questionId: string;
  correct: boolean;
  correctAnswer: string;
  explanation: string;
}

/** A complete quiz attempt record */
export interface QuizAttempt {
  quizId: string;
  courseId: string;
  resourceId: string;
  score: number;
  passed: boolean;
  answers: {
    questionId: string;
    studentAnswer: string;
    correct: boolean;
  }[];
  createdAt: string;
  ttl: number;
}

/** A chat message in the AI tutor conversation */
export interface ChatMessage {
  role: ChatRole;
  content: string;
  citations: Citation[] | null;
  createdAt?: string;
  ttl?: number;
}

/** A citation referencing a specific resource */
export interface Citation {
  resourceTitle: string;
  resourceId: string;
}

/** Progress record for a single resource within a course */
export interface ProgressRecord {
  resourceId: string;
  moduleId: string;
  completed: boolean;
  completedAt: string | null;
  latestQuizScore: number | null;
  ttl: number;
}
