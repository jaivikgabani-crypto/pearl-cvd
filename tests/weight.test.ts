import { describe, expect, it } from 'vitest';
import { weightMatch } from '../src/lib/shortcode';

describe('carat search', () => {
  it('6.9 finds 6.900–6.999', () => { expect(weightMatch('6.9', 6.948)).toBe(true); expect(weightMatch('6.9', 7.01)).toBe(false); });
  it('6.94 and "6.94 ct"', () => { expect(weightMatch('6.94', '6.948')).toBe(true); expect(weightMatch('6.94 ct', 6.94)).toBe(true); expect(weightMatch('6.95', 6.948)).toBe(false); });
  it('no dot = code / number, not a weight', () => { expect(weightMatch('6', 6.948)).toBe(false); expect(weightMatch('527', 527)).toBe(false); });
  it('no weight → no match', () => { expect(weightMatch('6.9', null)).toBe(false); });
});
