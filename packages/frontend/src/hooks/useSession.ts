import { useMemo } from 'react';

const SESSION_KEY = 'openpath_session_id';

function safeSetItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    // localStorage quota exceeded — clear old OpenPath data and retry
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('openpath_') && k !== SESSION_KEY) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
      localStorage.setItem(key, value);
      return true;
    } catch {
      // Still failing — fall through, session will be in-memory only
      console.warn('localStorage unavailable — session will not persist across reloads');
      return false;
    }
  }
}

/**
 * Returns a stable sessionId for the current browser session.
 * Generates a UUID on first visit and persists it in localStorage.
 * Handles localStorage quota exceeded gracefully.
 */
export function useSession(): string {
  const sessionId = useMemo(() => {
    try {
      const existing = localStorage.getItem(SESSION_KEY);
      if (existing) return existing;
    } catch {
      // localStorage read failed — generate in-memory id
    }

    const id = crypto.randomUUID();
    safeSetItem(SESSION_KEY, id);
    return id;
  }, []);

  return sessionId;
}
