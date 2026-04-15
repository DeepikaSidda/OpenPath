import { useState } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { markResourceComplete, generateQuiz } from '../api/client';

interface ResourceState {
  resource?: {
    resourceId: string;
    title: string;
    contentType: string;
    estimatedMinutes: number;
    url: string;
    completed: boolean;
  };
  courseId?: string;
}

function isYouTubeUrl(url: string): boolean {
  return /youtube\.com\/watch|youtu\.be\//.test(url);
}

function getYouTubeEmbedUrl(url: string): string {
  const match = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]+)/);
  return match ? `https://www.youtube.com/embed/${match[1]}` : '';
}

export default function ResourceDetailPage() {
  const { courseId, resourceId } = useParams<{ courseId: string; resourceId: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  const state = location.state as ResourceState | null;
  const resource = state?.resource;

  const [completing, setCompleting] = useState(false);
  const [generatingQuiz, setGeneratingQuiz] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!courseId || !resourceId) return null;

  const title = resource?.title ?? 'Resource';
  const contentType = resource?.contentType ?? '';
  const url = resource?.url ?? '';
  const estimatedMinutes = resource?.estimatedMinutes ?? 0;

  async function handleMarkCompleteAndQuiz() {
    setError(null);
    setCompleting(true);

    try {
      await markResourceComplete(courseId!, resourceId!);
      setCompleting(false);
      setGeneratingQuiz(true);

      const quizRes = await generateQuiz({ courseId: courseId!, resourceId: resourceId! });
      navigate(`/course/${courseId}/quiz/${resourceId}`, {
        state: { quiz: quizRes, courseId },
      });
    } catch {
      setError('Something went wrong. Please try again.');
    } finally {
      setCompleting(false);
      setGeneratingQuiz(false);
    }
  }

  return (
    <div className="resource-detail-page">
      <button
        type="button"
        className="back-link"
        onClick={() => navigate(`/course/${courseId}`)}
      >
        ← Back to Course
      </button>

      <h1 className="resource-detail-title">{title}</h1>

      <div className="resource-detail-meta">
        {contentType && <span className="resource-type-badge">{contentType}</span>}
        {estimatedMinutes > 0 && (
          <span className="resource-time">{estimatedMinutes}m estimated</span>
        )}
      </div>

      {/* YouTube embed */}
      {url && isYouTubeUrl(url) && (
        <div className="resource-embed">
          <iframe
            src={getYouTubeEmbedUrl(url)}
            title={title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="resource-iframe"
          />
        </div>
      )}

      {/* External link */}
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="resource-open-button"
        >
          Open Resource ↗
        </a>
      )}

      {error && <p className="resource-detail-error">{error}</p>}

      <button
        type="button"
        className="resource-complete-button"
        onClick={handleMarkCompleteAndQuiz}
        disabled={completing || generatingQuiz}
      >
        {completing ? (
          <>
            <span className="spinner small" aria-hidden="true" />
            Marking Complete…
          </>
        ) : generatingQuiz ? (
          <>
            <span className="spinner small" aria-hidden="true" />
            Generating Quiz…
          </>
        ) : (
          'Mark Complete & Take Quiz'
        )}
      </button>
    </div>
  );
}
