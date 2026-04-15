import { useState, useEffect, useCallback } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { getProgress } from '../api/client';
import type { BuildCourseResponse, GetProgressResponse, ProgressModuleInfo } from '@openpath/shared';
import ChatPanel from '../components/ChatPanel';
import AnalyticsDashboard from '../components/AnalyticsDashboard';

export default function CourseViewPage() {
  const { courseId } = useParams<{ courseId: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  const courseResponseFromState = (location.state as { courseResponse?: BuildCourseResponse } | null)
    ?.courseResponse;

  // Store course response so it persists even when progress loads
  const [courseData, setCourseData] = useState<BuildCourseResponse | undefined>(courseResponseFromState);
  const [progress, setProgress] = useState<GetProgressResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Save course data to sessionStorage so it survives navigation
  useEffect(() => {
    if (courseResponseFromState && courseId) {
      sessionStorage.setItem(`openpath_course_${courseId}`, JSON.stringify(courseResponseFromState));
      setCourseData(courseResponseFromState);
    } else if (courseId && !courseData) {
      const saved = sessionStorage.getItem(`openpath_course_${courseId}`);
      if (saved) setCourseData(JSON.parse(saved) as BuildCourseResponse);
    }
  }, [courseId, courseResponseFromState]);

  const fetchProgress = useCallback(async () => {
    if (!courseId) return;
    try {
      const data = await getProgress(courseId);
      setProgress(data);
      setError(null);
    } catch {
      if (!progress) {
        setError('Failed to load progress.');
      }
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    fetchProgress();
  }, [fetchProgress]);

  // Refresh progress when navigating back from resource/quiz pages
  useEffect(() => {
    const handleFocus = () => fetchProgress();
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [fetchProgress]);

  if (!courseId) return null;

  const [copied, setCopied] = useState(false);

  const title = courseData?.title ?? 'Your Course';
  const description = courseData?.description ?? '';
  const overallCompletion = progress?.completionPercentage ?? 0;

  const modules: DisplayModule[] = buildDisplayModules(courseData, progress);

  async function handleShare() {
    const publicUrl = `https://d14rlkaurblk08.cloudfront.net/course/${courseId}`;
    const text = `Check out this free course: ${title}\n${publicUrl}`;

    try {
      if (navigator.share) {
        await navigator.share({ title: `OpenPath: ${title}`, text, url: publicUrl });
      } else {
        await navigator.clipboard.writeText(publicUrl);
        setCopied(true);
        setTimeout(() => setCopied(false), 3000);
      }
    } catch {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    }
  }

  return (
    <div className="course-layout">
      <div className="course-main">
        <div className="course-top-bar">
          <button type="button" className="back-link" onClick={() => navigate('/')}>
            ← New Search
          </button>
          <button type="button" className="share-button" onClick={handleShare}>
            {copied ? '✓ Link Copied!' : '🔗 Share Course'}
          </button>
        </div>

        <div className="course-title-row">
          <h1 className="course-title">{title}</h1>
          {(courseData as any)?.difficulty && (
            <span className={`difficulty-badge difficulty-${(courseData as any).difficulty}`}>
              {(courseData as any).difficulty}
            </span>
          )}
        </div>
        {description && <p className="course-description">{description}</p>}

        {/* Progress Bar */}
        <div className="progress-bar-container">
          <div className="progress-bar-label">
            <span>Overall Progress</span>
            <span>{Math.round(overallCompletion)}%</span>
          </div>
          <div className="progress-bar-track">
            <div
              className="progress-bar-fill"
              style={{ width: `${overallCompletion}%` }}
              role="progressbar"
              aria-valuenow={Math.round(overallCompletion)}
              aria-valuemin={0}
              aria-valuemax={100}
            />
          </div>
        </div>

        {/* Analytics Dashboard */}
        <AnalyticsDashboard progress={progress} totalEstimatedMinutes={courseData?.totalEstimatedMinutes ?? 0} />

        {loading && !progress && (
          <div className="course-loading">
            <div className="spinner" />
            <p>Loading course…</p>
          </div>
        )}

        {error && !progress && <p className="course-error">{error}</p>}

        {/* Module list */}
        <div className="module-list">
          {modules.map((mod) => (
            <section key={mod.moduleId} className="module-section">
              <div className="module-header">
                <h2 className="module-title">{mod.title}</h2>
                <span className="module-progress-badge">
                  {Math.round(mod.completionPercentage)}%
                </span>
              </div>
              {mod.learningObjective && (
                <p className="module-objective">{mod.learningObjective}</p>
              )}

              <ul className="module-resources">
                {mod.resources.map((res) => (
                  <li key={res.resourceId} className="module-resource-item">
                    <button
                      type="button"
                      className="module-resource-link"
                      onClick={() =>
                        navigate(`/course/${courseId}/resource/${res.resourceId}`, {
                          state: { resource: res, courseId },
                        })
                      }
                    >
                      <span className="resource-status-icon">
                        {res.completed ? '✓' : '○'}
                      </span>
                      <span className="resource-link-info">
                        <span className="resource-link-title">{res.title}</span>
                        <span className="resource-link-meta">
                          <span className="resource-type-badge">{res.contentType}</span>
                          <span className="resource-time">{res.estimatedMinutes}m</span>
                          {res.quizScore !== null && res.quizScore !== undefined && (
                            <span className="resource-quiz-score">
                              Quiz: {res.quizScore}%
                            </span>
                          )}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>

      <ChatPanel courseId={courseId} />
    </div>
  );
}

/* ─── Helper types and functions ─────────────────────────── */

interface DisplayResource {
  resourceId: string;
  title: string;
  contentType: string;
  estimatedMinutes: number;
  url: string;
  completed: boolean;
  quizScore: number | null;
}

interface DisplayModule {
  moduleId: string;
  title: string;
  learningObjective: string;
  completionPercentage: number;
  resources: DisplayResource[];
}

function buildDisplayModules(
  courseResponse: BuildCourseResponse | undefined,
  progress: GetProgressResponse | null,
): DisplayModule[] {
  // Use course response as the base (has all rich data)
  if (courseResponse) {
    // Build a progress lookup if available
    const progressMap = new Map<string, { completed: boolean; quizScore: number | null }>();
    const moduleProgressMap = new Map<string, number>();

    if (progress) {
      for (const pm of progress.modules) {
        moduleProgressMap.set(pm.moduleId, pm.completionPercentage);
        for (const r of pm.resources) {
          progressMap.set(r.resourceId, { completed: r.completed, quizScore: r.quizScore });
        }
      }
    }

    return courseResponse.modules.map((m) => ({
      moduleId: m.moduleId,
      title: m.title,
      learningObjective: m.learningObjective,
      completionPercentage: moduleProgressMap.get(m.moduleId) ?? 0,
      resources: m.resources.map((r) => {
        const prog = progressMap.get(r.resourceId);
        return {
          resourceId: r.resourceId,
          title: r.title,
          contentType: r.contentType,
          estimatedMinutes: r.estimatedMinutes,
          url: r.url,
          completed: prog?.completed ?? false,
          quizScore: prog?.quizScore ?? null,
        };
      }),
    }));
  }

  // Fallback: only progress data (no course response saved)
  if (progress) {
    return progress.modules.map((pm: ProgressModuleInfo) => ({
      moduleId: pm.moduleId,
      title: pm.title,
      learningObjective: '',
      completionPercentage: pm.completionPercentage,
      resources: pm.resources.map((r) => ({
        resourceId: r.resourceId,
        title: r.title,
        contentType: '',
        estimatedMinutes: 0,
        url: '',
        completed: r.completed,
        quizScore: r.quizScore,
      })),
    }));
  }

  return [];
}
