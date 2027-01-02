import { describe, expect, it } from 'vitest';
import { holdAge, polishedText, weightNow } from '@/lib/pieceFacts';
import { issueLabels, type PBox } from '@/lib/packets';

describe('weight on a piece / batch (0216)', () => {
  it('shows the present weight, else the last polished, else the first; never 0 while one is known', () => {
    expect(weightNow({ initial_ct: 10, polished: { ct: 8 } }, 9)).toEqual({ ct: 9, from: 'current' });
    expect(weightNow({ initial_ct: 10, polished: { ct: 8 }, current_ct: 0 })).toEqual({ ct: 8, from: 'polished' });
    expect(weightNow({ initial_ct: 10, polished: { group_ct: 18, pcs: 2 } })).toEqual({ ct: 10, from: 'initial' });
    expect(weightNow({})).toBeNull();
  });
  it('a reading of several pieces is said as that, never as one piece', () => {
    expect(polishedText(null)).toBe('Not polished yet');
    expect(polishedText({ at: '2027-01-02T06:00:00Z', ct: 8, pcs: 1 })).toBe('Last polished 02 Jan 2027 · 8.00 ct');
    expect(polishedText({ at: '2027-01-02T06:00:00Z', group_ct: 18, pcs: 2 })).toContain('18.00 ct for 2 pcs weighed together');
  });
  it('age of a hold', () => {
    const now = Date.parse('2027-01-05T12:00:00Z');
    expect(holdAge('2027-01-05T11:30:00Z', now)).toBe('just now');
    expect(holdAge('2027-01-05T07:00:00Z', now)).toBe('5 h');
    expect(holdAge('2027-01-02T12:00:00Z', now)).toBe('3 d');
    expect(holdAge(null, now)).toBe('');
  });
});

describe('polish keeps the packet number (0216)', () => {
  const box = { id: 'b', box_no: 'PKT-5', name: null, items: [1, 2, 3, 4, 5].map((n) => ({ id: `p${n}`, no: `B${n}`, status: 'available', weight: 2, height: 3 })) } as unknown as PBox;
  it('no split: the part that goes and the part that stays both say PKT-5', () => {
    const { splits, labels } = issueLabels({ b: { box, ids: ['p1', 'p2'] } }, {}, true);
    expect(splits).toEqual([]);
    expect(labels.map((l) => [l.part, l.qr, l.pcs])).toEqual([['issued', 'PKT-5', 2], ['kept', 'PKT-5', 3]]);
  });
  it('the laser still splits', () => {
    expect(issueLabels({ b: { box, ids: ['p1'] } }, {}).splits).toEqual([{ box_id: 'b', expect_seq: 0 }]);
  });
});
