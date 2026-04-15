import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { searchResources, ApiError } from '../api/client';
import type { SearchResponse } from '@openpath/shared';

export default function TopicSearchPage() {
  const navigate = useNavigate();
  const [topic, setTopic] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ message: string; suggestions?: string[] } | null>(null);
  const [isTimeout, setIsTimeout] = useState(false);

  const isValid = topic.trim().length >= 1 && topic.trim().length <= 200;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isValid || loading) return;

    setError(null);
    setIsTimeout(false);
    setLoading(true);

    try {
      const response: SearchResponse = await searchResources({ topic: topic.trim() });
      navigate(`/catalog/${response.searchId}`, { state: { searchResponse: response } });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'NO_RESOURCES_FOUND') {
          setError({
            message: 'No free resources found. Try refining your topic.',
            suggestions: err.suggestions,
          });
        } else if (err.code === 'AI_TIMEOUT') {
          setIsTimeout(true);
          setError({ message: 'The search took too long. Please try again.' });
        } else {
          setError({ message: `Something went wrong (${err.code}). Please try again.` });
        }
      } else {
        setError({ message: 'Network error. Please check your connection and try again.' });
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="search-page">
      {/* Decorative background */}
      <div className="search-decor">
        <div className="decor-grid" />
        <div className="decor-ring decor-ring-1" />
        <div className="decor-ring decor-ring-2" />
        <div className="decor-ring decor-ring-3" />
      </div>

      <nav className="search-nav">
        <button type="button" className="nav-my-learning" onClick={() => navigate('/my-learning')}>
          📚 My Learning
        </button>
      </nav>
      <div className="search-hero">
        <p className="search-badge">✨ Free • AI-Powered • Open Source</p>
        <h1 className="search-app-name">OpenPath</h1>
        <p className="search-tagline">
          Build your own free course from the best resources on the internet
        </p>
      </div>

      <form className="search-form" onSubmit={handleSubmit}>
        <input
          type="text"
          className="search-input"
          placeholder="What do you want to learn?"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          maxLength={200}
          disabled={loading}
          aria-label="Topic to search"
        />
        {topic.length > 0 && !isValid && (
          <p className="search-validation">Topic must be between 1 and 200 characters.</p>
        )}
        <button
          type="submit"
          className="search-button"
          disabled={!isValid || loading}
        >
          {loading ? 'Searching…' : 'Find Free Resources'}
        </button>
      </form>

      {loading && (
        <div className="search-loading">
          <div className="spinner" aria-hidden="true" />
          <p>Searching for free resources…</p>
          <p className="search-loading-hint">This may take up to 30 seconds</p>
        </div>
      )}

      {error && (
        <div className="search-error" role="alert">
          <p>{error.message}</p>
          {error.suggestions && error.suggestions.length > 0 && (
            <div className="search-suggestions">
              <p>Try one of these instead:</p>
              <ul>
                {error.suggestions.map((s) => (
                  <li key={s}>
                    <button
                      type="button"
                      className="suggestion-chip"
                      onClick={() => setTopic(s)}
                    >
                      {s}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {isTimeout && (
            <button
              type="button"
              className="retry-button"
              onClick={() => handleSubmit({ preventDefault: () => {} } as FormEvent)}
            >
              Retry Search
            </button>
          )}
        </div>
      )}

      {/* Feature highlights */}
      {!loading && !error && (
        <div className="search-features">
          <div className="feature-card">
            <div className="feature-icon-wrap" style={{background: 'rgba(108,92,231,0.12)'}}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#A29BFE" strokeWidth="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
            </div>
            <h3>Discover Resources</h3>
            <p>Search YouTube, GitHub, docs & articles — all real, all free</p>
          </div>
          <div className="feature-card">
            <div className="feature-icon-wrap" style={{background: 'rgba(0,206,201,0.12)'}}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#00CEC9" strokeWidth="2"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>
            </div>
            <h3>Build Your Course</h3>
            <p>Pick what you want — AI structures it into modules</p>
          </div>
          <div className="feature-card">
            <div className="feature-icon-wrap" style={{background: 'rgba(255,107,107,0.12)'}}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#FF6B6B" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
            </div>
            <h3>AI Tutor & Quizzes</h3>
            <p>Chat with an AI that knows your course. Quiz after every resource</p>
          </div>
          <div className="feature-card">
            <div className="feature-icon-wrap" style={{background: 'rgba(254,202,87,0.12)'}}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#FECA57" strokeWidth="2"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/></svg>
            </div>
            <h3>Share With Anyone</h3>
            <p>One link — your friends see the full course instantly</p>
          </div>
        </div>
      )}
    </div>
  );
}
