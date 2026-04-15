import { describe, it, expect } from 'vitest';
import fc from 'fast-check';

describe('monorepo setup', () => {
  it('vitest runs', () => {
    expect(1 + 1).toBe(2);
  });

  it('fast-check works', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer(), (a, b) => {
        expect(a + b).toBe(b + a);
      })
    );
  });
});
