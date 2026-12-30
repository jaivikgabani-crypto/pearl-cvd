import { describe, expect, it } from 'vitest';
import { changedOf, ctDiff, splitOf, splitText } from '@/lib/holdCustody';
import { ackFor } from '@/lib/saved';

const pieces = ['OK', 'OK', 'OK', 'OK', 'REJECT', 'REJECT', 'REJECT'].map((proposed, i) => ({ cell_id: String(i), proposed: proposed as 'OK' | 'REJECT' }));

describe('two-stage hold handover (0204)', () => {
  it('counts the split and names only the changed pieces', () => {
    expect(splitText(pieces.map((p) => p.proposed))).toBe('4 OK · 3 REJECT');
    const verdict = (p: (typeof pieces)[number]) => (p.cell_id === '4' ? 'OK' : p.proposed);
    expect(splitOf(pieces.map(verdict))).toEqual({ ok: 5, reject: 2 });
    expect(changedOf(pieces, verdict).map((p) => p.cell_id)).toEqual(['4']);
  });
  it('shows the ct difference only when every group is weighed', () => {
    expect(ctDiff(14.2, 10.1, null, { ok: 5, reject: 2 })).toBeNull();
    expect(ctDiff(14.2, 10.1, 4, { ok: 5, reject: 2 })).toBe('−0.10');
    expect(ctDiff(14.2, 14.3, null, { ok: 7, reject: 0 })).toBe('+0.10');
    expect(ctDiff(14.2, 14.2, null, { ok: 7, reject: 0 })).toBeNull();
  });
  it('says what was handed over on the green tick', () => {
    expect(ackFor('hold.handover', { ct: 14.2, pieces: pieces.map((p) => ({ tag: p.proposed })) })?.sub).toBe('7 pieces · proposed 4 OK · 3 REJECT · 14.20 ct');
  });
});
