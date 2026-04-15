import { useState, useCallback, useEffect } from 'react';
import { getMyLearning, saveToMyLearning, removeFromMyLearning } from '../api/client';

export interface SavedCourse {
  courseId: string;
  title: string;
  description: string;
  totalEstimatedMinutes: number;
  moduleCount: number;
  resourceCount: number;
  createdAt: string;
}

const CACHE_KEY = 'openpath_my_courses';

function getCached(): SavedCourse[] {
  try {
    const s = localStorage.getItem(CACHE_KEY);
    return s ? JSON.parse(s) : [];
  } catch { return []; }
}

function setCache(courses: SavedCourse[]) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(courses)); } catch {}
}

export function useMyCourses() {
  // Load from cache instantly, then refresh from API
  const [courses, setCourses] = useState<SavedCourse[]>(getCached);
  const [loading, setLoading] = useState(getCached().length === 0);

  useEffect(() => {
    getMyLearning()
      .then((data) => {
        const fresh = data.courses as SavedCourse[];
        setCourses(fresh);
        setCache(fresh);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const addCourse = useCallback(async (course: SavedCourse) => {
    setCourses((prev) => {
      if (prev.some((c) => c.courseId === course.courseId)) return prev;
      const updated = [course, ...prev];
      setCache(updated);
      return updated;
    });
    try { await saveToMyLearning(course); } catch {}
  }, []);

  const removeCourse = useCallback(async (courseId: string) => {
    setCourses((prev) => {
      const updated = prev.filter((c) => c.courseId !== courseId);
      setCache(updated);
      return updated;
    });
    try { await removeFromMyLearning(courseId); } catch {}
  }, []);

  return { courses, loading, addCourse, removeCourse };
}

export function saveCourseToDB(course: SavedCourse) {
  // Save to cache immediately for instant display
  const cached = getCached();
  if (!cached.some((c) => c.courseId === course.courseId)) {
    setCache([course, ...cached]);
  }
  // Also save to API
  saveToMyLearning(course).catch(() => {});
}
