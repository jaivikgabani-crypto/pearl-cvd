import { describe, expect, it } from 'vitest';
import { numMatch } from '../src/lib/numMatch';
describe('numMatch', () => {
  it('matches at the typed precision', () => {
    expect(numMatch('4.6', 0.42, 4.65)).toBe(true);
    expect(numMatch('4.6', 4.7)).toBe(false);
    expect(numMatch('212.35', 212.35)).toBe(true);
    expect(numMatch('212', 212.99)).toBe(true);
    expect(numMatch('1.2ct', 1.2)).toBe(true);
  });
  it('ranges and non-numbers', () => {
    expect(numMatch('200-250', 210)).toBe(true);
    expect(numMatch('250-200', 251)).toBe(false);
    expect(numMatch('C527', 527)).toBe(false);
    expect(numMatch('4.6', null, undefined)).toBe(false);
  });
});
