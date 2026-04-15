import { useNavigate } from 'react-router-dom';
import { useMyCourses } from '../hooks/useMyCourses';

export default function MyLearningPage() {
  const navigate = useNavigate();
  const { courses, loading, removeCourse } = useMyCourses();

  function formatTime(minutes: number): string {
    if (minutes < 60) return `${minutes}m`;
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }

  return (
    <div className="my-learning-page">
      <div className="my-learning-header">
        <button type="button" className="back-link" onClick={() => navigate('/')}>
          ← Home
        </button>
        <h1>My Learning</h1>
        <p className="my-learning-subtitle">
          {courses.length === 0
            ? 'No courses yet. Search a topic and build your first course!'
            : `${courses.length} course${courses.length !== 1 ? 's' : ''} created`}
        </p>
      </div>

      {courses.length === 0 ? (
        <div className="my-learning-empty">
          <p>🎓</p>
          <p>Your courses will appear here</p>
          <button type="button" className="my-learning-cta" onClick={() => navigate('/')}>
            Start Learning
          </button>
        </div>
      ) : (
        <div className="my-learning-grid">
          {courses.map((course) => (
            <div key={course.courseId} className="my-course-card">
              <div
                className="my-course-card-body"
                onClick={() => navigate(`/course/${course.courseId}`)}
                role="button"
                tabIndex={0}
              >
                <h3 className="my-course-title">{course.title}</h3>
                <p className="my-course-desc">{course.description}</p>
                <div className="my-course-meta">
                  <span>📚 {course.moduleCount} modules</span>
                  <span>📄 {course.resourceCount} resources</span>
                  <span>⏱ {formatTime(course.totalEstimatedMinutes)}</span>
                </div>
                <div className="my-course-date">
                  Created {new Date(course.createdAt).toLocaleDateString()}
                </div>
              </div>
              <button
                type="button"
                className="my-course-remove"
                onClick={(e) => { e.stopPropagation(); removeCourse(course.courseId); }}
                title="Remove from My Learning"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
