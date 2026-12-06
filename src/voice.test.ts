import { describe, expect, it } from 'vitest';
import { cosineSimilarity } from './voice';

describe('voice profile similarity', () => {
  it('matches identical profiles', () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1);
  });

  it('distinguishes opposite profiles', () => {
    expect(cosineSimilarity([1, 0, 0], [-1, 0, 0])).toBeCloseTo(-1);
  });

  it('returns zero for empty profiles', () => {
    expect(cosineSimilarity([], [])).toBe(0);
  });
});
