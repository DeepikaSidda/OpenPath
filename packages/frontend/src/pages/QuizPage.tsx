import { useState } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { submitQuiz } from '../api/client';
import type { GenerateQuizResponse, SubmitQuizResponse, GenerateQuizQuestion } from '@openpath/shared';

interface QuizState {
  quiz?: GenerateQuizResponse;
  courseId?: string;
}

export default function QuizPage() {
  const { courseId } = useParams<{ courseId: string; resourceId: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  const state = location.state as QuizState | null;
  const quiz = state?.quiz;

  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [results, setResults] = useState<SubmitQuizResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!courseId || !quiz) {
    return (
      <div className="quiz-page">
        <p>No quiz data available.</p>
        <button type="button" className="back-link" onClick={() => navigate(`/course/${courseId}`)}>
          ← Back to Course
        </button>
      </div>
    );
  }

  function setAnswer(questionId: string, value: string) {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
  }

  async function handleSubmit() {
    setError(null);
    setSubmitting(true);

    try {
      const res = await submitQuiz(quiz!.quizId, {
        answers: quiz!.questions.map((q) => ({
          questionId: q.questionId,
          answer: answers[q.questionId] ?? '',
        })),
      });
      setResults(res);
    } catch {
      setError('Failed to submit quiz. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="quiz-page">
      <button
        type="button"
        className="back-link"
        onClick={() => navigate(`/course/${courseId}`)}
      >
        ← Back to Course
      </button>

      <h1 className="quiz-title">Quiz</h1>

      {!results ? (
        /* ─── Question form ─── */
        <div className="quiz-questions">
          {quiz.questions.map((q, idx) => (
            <QuestionCard
              key={q.questionId}
              question={q}
              index={idx}
              value={answers[q.questionId] ?? ''}
              onChange={(val) => setAnswer(q.questionId, val)}
              disabled={submitting}
            />
          ))}

          {error && <p className="quiz-error">{error}</p>}

          <button
            type="button"
            className="quiz-submit-button"
            onClick={handleSubmit}
            disabled={submitting}
          >
            {submitting ? (
              <>
                <span className="spinner small" aria-hidden="true" />
                Submitting…
              </>
            ) : (
              'Submit Answers'
            )}
          </button>
        </div>
      ) : (
        /* ─── Results ─── */
        <div className="quiz-results">
          <div className={`quiz-score-card ${results.passed ? 'passed' : 'failed'}`}>
            <span className="quiz-score-value">{Math.round(results.score)}%</span>
            <span className="quiz-score-label">
              {results.passed ? 'Passed!' : 'Not Passed'}
            </span>
          </div>

          {results.recommendation && (
            <p className="quiz-recommendation">{results.recommendation}</p>
          )}

          <div className="quiz-result-list">
            {results.results.map((r, idx) => {
              const q = quiz.questions[idx];
              return (
                <div
                  key={r.questionId}
                  className={`quiz-result-item ${r.correct ? 'correct' : 'incorrect'}`}
                >
                  <div className="quiz-result-header">
                    <span className="quiz-result-icon">{r.correct ? '✓' : '✗'}</span>
                    <span className="quiz-result-q">Q{idx + 1}: {q?.text}</span>
                  </div>
                  <p className="quiz-result-answer">
                    Correct answer: <strong>{r.correctAnswer}</strong>
                  </p>
                  <p className="quiz-result-explanation">{r.explanation}</p>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            className="quiz-back-button"
            onClick={() => navigate(`/course/${courseId}`)}
          >
            Back to Course
          </button>
        </div>
      )}
    </div>
  );
}

/* ─── Question Card ──────────────────────────────────────── */

function QuestionCard({
  question,
  index,
  value,
  onChange,
  disabled,
}: {
  question: GenerateQuizQuestion;
  index: number;
  value: string;
  onChange: (val: string) => void;
  disabled: boolean;
}) {
  return (
    <fieldset className="quiz-question-card" disabled={disabled}>
      <legend className="quiz-question-text">
        Q{index + 1}: {question.text}
      </legend>

      {question.type === 'multiple_choice' && question.options && (
        <div className="quiz-options">
          {question.options.map((opt) => (
            <label key={opt} className="quiz-option">
              <input
                type="radio"
                name={question.questionId}
                value={opt}
                checked={value === opt}
                onChange={() => onChange(opt)}
              />
              <span>{opt}</span>
            </label>
          ))}
        </div>
      )}

      {question.type === 'true_false' && (
        <div className="quiz-options">
          {['True', 'False'].map((opt) => (
            <label key={opt} className="quiz-option">
              <input
                type="radio"
                name={question.questionId}
                value={opt}
                checked={value === opt}
                onChange={() => onChange(opt)}
              />
              <span>{opt}</span>
            </label>
          ))}
        </div>
      )}

      {question.type === 'short_answer' && (
        <input
          type="text"
          className="quiz-text-input"
          placeholder="Type your answer…"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </fieldset>
  );
}
