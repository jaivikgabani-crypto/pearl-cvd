import { describe, expect, it } from 'vitest';
import { byRun, changedOf, ctDiff, type FreePiece, heldAfter, lotRun, type Ran, ranName, reasonLine, splitOf, splitText, heightOk, heightText, verdicts } from '@/lib/holdCustody';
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
  const ran = (machine: string, cycle: number | null): Ran => ({ machine, first_machine: machine, run: 'DEC04', cycle });
  it('names the run and the cycle held after; a mixed lot says the highest', () => {
    expect(ranName(ran('PE27', 3))).toBe('PE27 · DEC 04 · C3');
    expect(heldAfter([{ ran: ran('PE27', 3), height: 2.25 }, { ran: ran('PE27', 3), height: 2.25 }])).toBe('PE27 · DEC 04 · Held after C3 at 2.25 mm');
    expect(heldAfter([{ ran: ran('PE27', null), height: null }])).toBe('PE27 · DEC 04 · Held before C1');
    expect(lotRun([{ ran: ran('PE27', 3) }, { ran: ran('PE22', 2) }])).toBe('Mixed · max C3');
    expect(lotRun([{ ran: null }])).toBeNull();
  });
  it('writes each reason once, cut at a word, nothing when blank', () => {
    expect(reasonLine(['crack', 'Crack', 'thin', null, ''])).toBe('Reason: crack, thin');
    expect(reasonLine(['polycrystalline growth on the edge', 'inclusion near the corner'])).toBe('Reason: polycrystalline growth on the edge…');
    expect(reasonLine([null, '  '])).toBeNull();
  });
  it('says what was handed over on the green tick', () => {
    expect(ackFor('hold.handover', { ct: 14.2, pieces: pieces.map((p) => ({ tag: p.proposed })) })?.sub).toBe('7 pieces · proposed 4 OK · 3 REJECT · 14.20 ct');
  });
});

describe('stage 1 groups', () => {
  const p = (id: string, batch_no: string) => ({ cell_id: id, piece_id: id, batch_no, ran: null }) as unknown as FreePiece;
  const list = [p('a', 'P1002'), p('b', 'P1010'), p('c', 'P1002')];
  it('the newest held run first; without hold times the newest batch', () => {
    expect(byRun(list).map((g) => g.key)).toEqual(['P1010', 'P1002']);
    expect(byRun(list, { a: '2026-12-01', b: '2026-12-02', c: '2026-12-30' }).map((g) => [g.key, g.pieces.length])).toEqual([['P1002', 2], ['P1010', 1]]);
  });
});

describe('stage 2 heights (0211)', () => {
  const p = [{ cell_id: 'a', height: 2.25 }, { cell_id: 'b', height: null }, { cell_id: 'c', height: 2.4 }];
  it('is filled from the known height and takes the correction', () => {
    expect(heightText(undefined, 2.25)).toBe('2.25'); expect(heightText('2.31', 2.25)).toBe('2.31'); expect(heightText(undefined, null)).toBe('');
    expect([heightOk(''), heightOk('0'), heightOk('101'), heightOk('2.31')]).toEqual([false, false, false, true]);
  });
  it('sends a height for the OK pieces only', () => {
    const tag = (x: (typeof p)[number]) => (x.cell_id === 'c' ? 'REJECT' as const : 'OK' as const);
    expect(verdicts(p, tag, { b: '1.9' })).toEqual([{ cell_id: 'a', tag: 'OK', height: 2.25 }, { cell_id: 'b', tag: 'OK', height: 1.9 }, { cell_id: 'c', tag: 'REJECT' }]);
  });
});
