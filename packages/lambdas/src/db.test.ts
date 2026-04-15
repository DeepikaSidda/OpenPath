import { describe, it, expect, vi } from 'vitest';
import {
  sessionPK,
  searchPK,
  courseSK,
  modulePK,
  quizSK,
  progressSK,
  chatSK,
  calculateTTL,
  TABLE_NAME,
} from './db.js';

describe('db key builders', () => {
  it('sessionPK builds SESSION# prefix', () => {
    expect(sessionPK('abc-123')).toBe('SESSION#abc-123');
  });

  it('searchPK builds SEARCH# prefix', () => {
    expect(searchPK('s-1')).toBe('SEARCH#s-1');
  });

  it('courseSK builds COURSE# prefix', () => {
    expect(courseSK('c-1')).toBe('COURSE#c-1');
  });

  it('modulePK builds MODULE# prefix', () => {
    expect(modulePK('m-1')).toBe('MODULE#m-1');
  });

  it('quizSK builds QUIZ# prefix', () => {
    expect(quizSK('r-1')).toBe('QUIZ#r-1');
  });

  it('progressSK builds PROGRESS# prefix', () => {
    expect(progressSK('r-1')).toBe('PROGRESS#r-1');
  });

  it('chatSK builds CHAT#<timestamp>#<role>', () => {
    expect(chatSK('2024-01-01T00:00:00Z', 'user')).toBe(
      'CHAT#2024-01-01T00:00:00Z#user',
    );
  });
});

describe('calculateTTL', () => {
  it('returns epoch seconds roughly 24h from now', () => {
    const now = Math.floor(Date.now() / 1000);
    const ttl = calculateTTL();
    // Should be within a small tolerance of now + 86400
    expect(ttl).toBeGreaterThanOrEqual(now + 86400 - 2);
    expect(ttl).toBeLessThanOrEqual(now + 86400 + 2);
  });
});

describe('TABLE_NAME', () => {
  it('defaults to OpenPathTable', () => {
    expect(TABLE_NAME).toBe('OpenPathTable');
  });
});
