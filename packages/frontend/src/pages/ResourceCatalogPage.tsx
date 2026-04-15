import { useState } from 'react';
import { useLocation, useNavigate, Navigate } from 'react-router-dom';
import { buildCourse, ApiError } from '../api/client';
import type { SearchResponse, SearchResponseResource } from '@openpath/shared';
import { groupByContentType, calculateTotalTime, canBuildCourse } from '@openpath/shared';
import { saveCourseToDB } from '../hooks/useMyCourses';

function isYouTubeUrl(url: string): boolean {
  return /youtube\.com\/watch|youtu\.be\/|youtube\.com\/embed/.test(url);
}

function getYouTubeId(url: string): string {
  const match = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]+)/);
  return match ? match[1] : '';
}

function getSourceTag(url: string, source: string, contentType: string): { label: string; color: string; icon: string } {
  const u = url.toLowerCase();
  const s = source.toLowerCase();
  if (u.includes('youtube.com') || u.includes('youtu.be')) return { label: 'YouTube', color: '#FF0000', icon: '▶' };
  if (u.includes('github.com')) return { label: 'GitHub', color: '#8B5CF6', icon: '⌨' };
  if (u.includes('medium.com')) return { label: 'Medium', color: '#00AB6C', icon: '✎' };
  if (u.includes('freecodecamp.org')) return { label: 'freeCodeCamp', color: '#F59E0B', icon: '🔥' };
  if (u.includes('udemy.com')) return { label: 'Udemy', color: '#A435F0', icon: '🎓' };
  if (u.includes('coursera.org')) return { label: 'Coursera', color: '#0056D2', icon: '🎓' };
  if (u.includes('edx.org')) return { label: 'edX', color: '#10B981', icon: '🎓' };
  if (u.includes('w3schools.com')) return { label: 'W3Schools', color: '#04AA6D', icon: '📗' };
  if (u.includes('geeksforgeeks.org')) return { label: 'GeeksforGeeks', color: '#2F8D46', icon: '💚' };
  if (u.includes('stackoverflow.com')) return { label: 'StackOverflow', color: '#F48024', icon: '💬' };
  if (u.includes('dev.to')) return { label: 'DEV.to', color: '#7C3AED', icon: '👩‍💻' };
  if (u.includes('hashnode.')) return { label: 'Hashnode', color: '#2962FF', icon: '📝' };
  if (u.includes('ocw.mit.edu')) return { label: 'MIT OCW', color: '#A31F34', icon: '🏛' };
  if (u.includes('khanacademy.org')) return { label: 'Khan Academy', color: '#14BF96', icon: '🎯' };
  if (u.includes('docs.') || u.includes('documentation')) return { label: 'Docs', color: '#3B82F6', icon: '📖' };
  if (contentType === 'video') return { label: 'Video', color: '#EF4444', icon: '▶' };
  if (contentType === 'repository') return { label: 'Repo', color: '#8B5CF6', icon: '⌨' };
  if (contentType === 'tutorial') return { label: 'Tutorial', color: '#F59E0B', icon: '🧑‍💻' };
  if (contentType === 'textbook') return { label: 'Textbook', color: '#10B981', icon: '📚' };
  if (contentType === 'documentation') return { label: 'Docs', color: '#3B82F6', icon: '📖' };
  return { label: s || 'Article', color: '#6B7280', icon: '📄' };
}

const CONTENT_TYPE_LABELS: Record<string, { label: string; icon: string }> = {
  video: { label: 'Videos', icon: '🎬' },
  article: { label: 'Articles', icon: '📄' },
  textbook: { label: 'Textbooks', icon: '📚' },
  repository: { label: 'Repositories', icon: '💻' },
  documentation: { label: 'Documentation', icon: '📖' },
  tutorial: { label: 'Tutorials', icon: '🧑‍💻' },
};

export default function ResourceCatalogPage() {
  const location = useLocation();
  const navigate = useNavigate();

  const searchResponse = (location.state as { searchResponse?: SearchResponse } | null)
    ?.searchResponse;

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showMinWarning, setShowMinWarning] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  // Redirect to home if no state (direct URL access)
  if (!searchResponse) {
    return <Navigate to="/" replace />;
  }

  const { topic, resources, searchId } = searchResponse;

  // Cast to Resource[] for shared utils (SearchResponseResource is compatible)
  const grouped = groupByContentType(resources as any);
  const selectedResources = resources.filter((r) => selectedIds.has(r.resourceId));
  const totalMinutes = calculateTotalTime(selectedResources);
  const canBuild = canBuildCourse(selectedIds.size);

  function toggleResource(resourceId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(resourceId)) {
        next.delete(resourceId);
      } else {
        next.add(resourceId);
      }
      return next;
    });
    setShowMinWarning(false);
  }

  async function handleBuildCourse() {
    if (!canBuild) {
      setShowMinWarning(true);
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const response = await buildCourse({
        searchId,
        selectedResourceIds: Array.from(selectedIds),
      });
      // Save to My Learning
      saveCourseToDB({
        courseId: response.courseId,
        title: response.title,
        description: response.description,
        totalEstimatedMinutes: response.totalEstimatedMinutes,
        moduleCount: response.modules.length,
        resourceCount: response.modules.reduce((sum, m) => sum + m.resources.length, 0),
        createdAt: new Date().toISOString(),
      });
      navigate(`/course/${response.courseId}`, { state: { courseResponse: response } });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(`Failed to build course (${err.code}). Please try again.`);
      } else {
        setError('Network error. Please check your connection and try again.');
      }
    } finally {
      setLoading(false);
    }
  }

  function formatTime(minutes: number): string {
    if (minutes < 60) return `${minutes}m`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }

  return (
    <div className="catalog-page">
      <header className="catalog-header">
        <button type="button" className="back-link" onClick={() => navigate('/')}>
          ← New Search
        </button>
        <h1>Resources for "{topic}"</h1>
        <p className="catalog-subtitle">
          {resources.length} free resource{resources.length !== 1 ? 's' : ''} found.
          Select the ones you want in your course.
        </p>
      </header>

      <div className="catalog-groups">
        {Object.entries(grouped).map(([type, items]) => {
          const meta = CONTENT_TYPE_LABELS[type] ?? { label: type, icon: '📎' };
          const allItems = items as SearchResponseResource[];
          const isExpanded = expandedGroups.has(type);
          const VISIBLE_COUNT = 6;
          const visibleItems = isExpanded ? allItems : allItems.slice(0, VISIBLE_COUNT);
          const hasMore = allItems.length > VISIBLE_COUNT;

          return (
            <section key={type} className="catalog-group">
              <h2 className="group-title">
                <span className="group-icon">{meta.icon}</span> {meta.label}
                <span className="group-count">({allItems.length})</span>
              </h2>
              <div className="resource-cards">
                {visibleItems.map((resource) => (
                  <div
                    key={resource.resourceId}
                    className={`resource-card ${selectedIds.has(resource.resourceId) ? 'selected' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.has(resource.resourceId)}
                      onChange={() => toggleResource(resource.resourceId)}
                      className="resource-checkbox"
                      id={`res-${resource.resourceId}`}
                    />
                    <div className="resource-info">
                      <div className="resource-title-row">
                        <label htmlFor={`res-${resource.resourceId}`} className="resource-title">
                          {resource.title}
                        </label>
                        <a
                          href={resource.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="resource-preview-link"
                          onClick={(e) => e.stopPropagation()}
                        >
                          Preview ↗
                        </a>
                      </div>
                      <div className="resource-meta">
                        {(() => {
                          const tag = getSourceTag(resource.url, resource.source, resource.contentType);
                          return (
                            <span
                              className="resource-source-tag"
                              style={{ background: tag.color + '20', color: tag.color, borderColor: tag.color + '40' }}
                            >
                              {tag.icon} {tag.label}
                            </span>
                          );
                        })()}
                        <span className="resource-time">{formatTime(resource.estimatedMinutes)}</span>
                        <span className="resource-type-badge">{meta.icon} {type}</span>
                      </div>
                      <p className="resource-description">{resource.description}</p>
                      {/* YouTube thumbnail for video resources */}
                      {isYouTubeUrl(resource.url) && (
                        <a
                          href={resource.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="resource-video-thumb"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <img
                            src={`https://img.youtube.com/vi/${getYouTubeId(resource.url)}/mqdefault.jpg`}
                            alt={resource.title}
                            className="resource-thumb-img"
                          />
                          <span className="resource-play-icon">▶</span>
                        </a>
                      )}
                      {/* Open link for non-video resources */}
                      {!isYouTubeUrl(resource.url) && (
                        <a
                          href={resource.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="resource-open-link"
                          onClick={(e) => e.stopPropagation()}
                        >
                          Open Resource ↗
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {hasMore && !isExpanded && (
                <button
                  type="button"
                  className="view-more-button"
                  onClick={() => setExpandedGroups((prev) => new Set([...prev, type]))}
                >
                  View More ({allItems.length - VISIBLE_COUNT} more)
                </button>
              )}
              {hasMore && isExpanded && (
                <button
                  type="button"
                  className="view-more-button"
                  onClick={() => setExpandedGroups((prev) => {
                    const next = new Set(prev);
                    next.delete(type);
                    return next;
                  })}
                >
                  Show Less
                </button>
              )}
            </section>
          );
        })}
      </div>

      <footer className="catalog-footer">
        <div className="catalog-summary">
          {selectedIds.size} resource{selectedIds.size !== 1 ? 's' : ''} selected
          {selectedIds.size > 0 && <> • {formatTime(totalMinutes)} estimated</>}
        </div>

        {showMinWarning && (
          <p className="catalog-warning" role="alert">Select at least 2 resources</p>
        )}

        {error && (
          <p className="catalog-error" role="alert">{error}</p>
        )}

        <button
          type="button"
          className="build-button"
          onClick={handleBuildCourse}
          disabled={loading}
          title={!canBuild ? 'Select at least 2 resources to build a course' : undefined}
        >
          {loading ? (
            <>
              <span className="spinner small" aria-hidden="true" />
              Building Course…
            </>
          ) : (
            'Build My Course'
          )}
        </button>
      </footer>
    </div>
  );
}
