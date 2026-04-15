import type { GetProgressResponse } from '@openpath/shared';

interface AnalyticsProps {
  progress: GetProgressResponse | null;
  totalEstimatedMinutes: number;
}

export default function AnalyticsDashboard({ progress, totalEstimatedMinutes }: AnalyticsProps) {
  if (!progress) return null;

  const totalResources = progress.modules.reduce((sum, m) => sum + m.resources.length, 0);
  const completedResources = progress.modules.reduce(
    (sum, m) => sum + m.resources.filter((r) => r.completed).length, 0
  );
  const quizScores = progress.modules
    .flatMap((m) => m.resources)
    .filter((r) => r.quizScore !== null)
    .map((r) => r.quizScore as number);

  const avgScore = quizScores.length > 0
    ? Math.round(quizScores.reduce((a, b) => a + b, 0) / quizScores.length)
    : 0;
  const highScore = quizScores.length > 0 ? Math.max(...quizScores) : 0;
  const lowScore = quizScores.length > 0 ? Math.min(...quizScores) : 0;
  const passRate = quizScores.length > 0
    ? Math.round((quizScores.filter((s) => s >= 60).length / quizScores.length) * 100)
    : 0;

  const estimatedTimeSpent = Math.round(
    (completedResources / Math.max(totalResources, 1)) * totalEstimatedMinutes
  );

  // Find strengths and weaknesses by module
  const moduleStats = progress.modules.map((m) => {
    const scores = m.resources.filter((r) => r.quizScore !== null).map((r) => r.quizScore as number);
    const avg = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : -1;
    return { title: m.title, avgScore: avg, completion: m.completionPercentage };
  }).filter((m) => m.avgScore >= 0);

  const strongest = moduleStats.length > 0
    ? moduleStats.reduce((a, b) => a.avgScore > b.avgScore ? a : b)
    : null;
  const weakest = moduleStats.length > 0
    ? moduleStats.reduce((a, b) => a.avgScore < b.avgScore ? a : b)
    : null;

  return (
    <div className="analytics-dashboard">
      <h3 className="analytics-title">📊 Course Analytics</h3>

      <div className="analytics-stats">
        <div className="stat-card">
          <span className="stat-value">{completedResources}/{totalResources}</span>
          <span className="stat-label">Resources Done</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{quizScores.length}</span>
          <span className="stat-label">Quizzes Taken</span>
        </div>
        <div className="stat-card">
          <span className="stat-value" style={{color: avgScore >= 60 ? 'var(--success)' : 'var(--danger)'}}>{avgScore}%</span>
          <span className="stat-label">Avg Score</span>
        </div>
        <div className="stat-card">
          <span className="stat-value">{formatTime(estimatedTimeSpent)}</span>
          <span className="stat-label">Time Spent</span>
        </div>
      </div>

      {quizScores.length > 0 && (
        <>
          <div className="analytics-scores">
            <div className="score-bar-row">
              <span className="score-bar-label">Pass Rate</span>
              <div className="score-bar-track">
                <div className="score-bar-fill" style={{width: `${passRate}%`, background: passRate >= 60 ? 'var(--success)' : 'var(--danger)'}} />
              </div>
              <span className="score-bar-value">{passRate}%</span>
            </div>
            <div className="score-bar-row">
              <span className="score-bar-label">High Score</span>
              <div className="score-bar-track">
                <div className="score-bar-fill" style={{width: `${highScore}%`, background: 'var(--accent)'}} />
              </div>
              <span className="score-bar-value">{highScore}%</span>
            </div>
            <div className="score-bar-row">
              <span className="score-bar-label">Low Score</span>
              <div className="score-bar-track">
                <div className="score-bar-fill" style={{width: `${lowScore}%`, background: 'var(--warning)'}} />
              </div>
              <span className="score-bar-value">{lowScore}%</span>
            </div>
          </div>

          {strongest && weakest && strongest.title !== weakest.title && (
            <div className="analytics-insights">
              <div className="insight-card insight-strength">
                <span className="insight-icon">💪</span>
                <div>
                  <span className="insight-label">Strongest</span>
                  <span className="insight-value">{strongest.title} ({strongest.avgScore}%)</span>
                </div>
              </div>
              <div className="insight-card insight-weakness">
                <span className="insight-icon">📖</span>
                <div>
                  <span className="insight-label">Needs Work</span>
                  <span className="insight-value">{weakest.title} ({weakest.avgScore}%)</span>
                </div>
              </div>
            </div>
          )}

          {/* Quiz score chart */}
          <div className="quiz-chart">
            <span className="quiz-chart-title">Quiz Scores</span>
            <div className="quiz-chart-bars">
              {quizScores.map((score, i) => (
                <div key={i} className="chart-bar-col">
                  <div className="chart-bar-wrapper">
                    <div
                      className="chart-bar"
                      style={{
                        height: `${score}%`,
                        background: score >= 60 ? 'var(--success)' : 'var(--danger)',
                      }}
                    />
                  </div>
                  <span className="chart-bar-label">Q{i + 1}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function formatTime(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}
