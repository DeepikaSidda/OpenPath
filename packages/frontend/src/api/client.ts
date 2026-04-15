import type {
  SearchRequest,
  SearchResponse,
  BuildCourseRequest,
  BuildCourseResponse,
  GenerateQuizRequest,
  GenerateQuizResponse,
  SubmitQuizRequest,
  SubmitQuizResponse,
  ChatRequest,
  ChatResponse,
  GetProgressResponse,
  MarkCompleteResponse,
  ApiErrorResponse,
} from '@openpath/shared';

const BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';

/** Course-related path patterns that indicate session expiry on 404 */
const SESSION_EXPIRY_PATTERNS = ['/courses', '/quizzes', '/chat'];

/** Typed API error thrown by the client */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public suggestions?: string[],
  ) {
    super(`${code}: ${status}`);
    this.name = 'ApiError';
  }
}

function getSessionId(): string {
  const SESSION_KEY = 'openpath_session_id';
  let id = localStorage.getItem(SESSION_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(SESSION_KEY, id);
  }
  return id;
}

function isSessionExpiry(status: number, path: string): boolean {
  return status === 404 && SESSION_EXPIRY_PATTERNS.some((p) => path.startsWith(p));
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'x-session-id': getSessionId(),
      ...options.headers,
    },
  });

  if (!res.ok) {
    if (isSessionExpiry(res.status, path)) {
      // Session expired — clear stale data and redirect home
      localStorage.removeItem('openpath_session_id');
      window.location.href = '/?expired=1';
      throw new ApiError(res.status, 'SESSION_EXPIRED');
    }

    const body = (await res.json().catch(() => ({
      error: 'UNKNOWN',
      message: res.statusText,
    }))) as ApiErrorResponse;
    throw new ApiError(res.status, body.error, body.suggestions);
  }

  return res.json() as Promise<T>;
}

/** POST /search — search for free resources on a topic */
export function searchResources(body: SearchRequest): Promise<SearchResponse> {
  return request<SearchResponse>('/search', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** POST /courses — build a course from selected resources */
export function buildCourse(body: BuildCourseRequest): Promise<BuildCourseResponse> {
  return request<BuildCourseResponse>('/courses', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** POST /quizzes — generate a quiz for a resource */
export function generateQuiz(body: GenerateQuizRequest): Promise<GenerateQuizResponse> {
  return request<GenerateQuizResponse>('/quizzes', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** POST /quizzes/:quizId/submit — submit quiz answers */
export function submitQuiz(quizId: string, body: SubmitQuizRequest): Promise<SubmitQuizResponse> {
  return request<SubmitQuizResponse>(`/quizzes/${quizId}/submit`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** POST /chat — send a message to the AI tutor */
export function chat(body: ChatRequest): Promise<ChatResponse> {
  return request<ChatResponse>('/chat', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/** GET /courses/:courseId/progress — get course progress */
export function getProgress(courseId: string): Promise<GetProgressResponse> {
  return request<GetProgressResponse>(`/courses/${courseId}/progress`);
}

/** POST /courses/:courseId/resources/:resourceId/complete — mark resource complete */
export function markResourceComplete(
  courseId: string,
  resourceId: string,
): Promise<MarkCompleteResponse> {
  return request<MarkCompleteResponse>(
    `/courses/${courseId}/resources/${resourceId}/complete`,
    { method: 'POST' },
  );
}

/** GET /my-learning — get saved courses list */
export function getMyLearning(): Promise<{ courses: any[] }> {
  return request<{ courses: any[] }>('/my-learning');
}

/** POST /my-learning — save a course */
export function saveToMyLearning(course: {
  courseId: string;
  title: string;
  description: string;
  totalEstimatedMinutes: number;
  moduleCount: number;
  resourceCount: number;
}): Promise<{ saved: boolean }> {
  return request<{ saved: boolean }>('/my-learning', {
    method: 'POST',
    body: JSON.stringify(course),
  });
}

/** DELETE /my-learning — remove a course */
export function removeFromMyLearning(courseId: string): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/my-learning?courseId=${courseId}`, {
    method: 'DELETE',
  });
}
