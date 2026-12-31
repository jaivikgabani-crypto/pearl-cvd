// One status per lot (owner 30-12-2026). PE12 · JUN 02 · C5 (P1014) showed "REJECT" and the blue "Hold for Laser" (BOX-1) at once.
import { describe, expect, it } from 'vitest';
import { lotRun } from '../src/lib/holdCustody';
import { holdStatus, lotStanding, ranOf } from '../src/lib/lotStanding';
import { firstStep, type WaitLot } from '../src/lib/boxWaiting';
import type { BoxRole } from '../src/lib/boxRole';

const box = (n: number, role: BoxRole) => ({ id: `id${n}`, box_no: `BOX-${n}`, role });
const BOXES = [box(1, 'hold_laser'), box(2, 'laser'), box(3, 'reject'), box(4, 'ok'), box(5, 'loading')];
const at = (hold: 'OK' | 'REJECT' | '?' | null, to_box: string | null, kind = 'held') => ({ hold, to_box, kind });

describe('lotStanding', () => {
  it('P1014: REJECT pieces recorded in Hold for Laser → the Rejection Box, Hold for Laser only as "now in"', () => {
    const s = lotStanding(at('REJECT', 'BOX-1'), BOXES);
    expect([s.status?.label, s.box?.box_no, s.wrong?.box_no]).toEqual(['REJECT', 'BOX-3', 'BOX-1']);
  });
  it('never names a box that may not hold the verdict', () => {
    for (const hold of ['OK', 'REJECT'] as const) for (const b of BOXES) {
      const s = lotStanding(at(hold, b.box_no, 'packet'), BOXES);
      expect(s.box?.role).not.toBe('hold_laser'); expect(s.box?.role).not.toBe('laser');
      if (hold === 'REJECT') expect(s.box?.role).toBe('reject'); else expect(['ok', 'loading']).toContain(s.box?.role);
    }
  });
  it('an OK lot stays in the Loading Box', () => expect(lotStanding(at('OK', 'BOX-5'), BOXES).box?.box_no).toBe('BOX-5'));
  it('a mixed packet says its split and has no one box', () => {
    const s = lotStanding(at(null, 'BOX-1', 'packet'), BOXES, ['OK', 'OK', 'OK', 'REJECT', 'REJECT']);
    expect([s.status?.label, s.box, s.wrong?.box_no]).toEqual(['3 OK · 2 REJECT', null, 'BOX-1']);
    expect(holdStatus(['REJECT', null])?.label).toBe('1 REJECT · 1 not held');
  });
  it('undecided pieces have no box until OK or REJECT is chosen; unheld lots keep theirs', () => {
    expect(lotStanding(at('?', 'BOX-1'), BOXES)).toMatchObject({ status: { label: 'OK or REJECT?' }, box: null, wrong: null });
    expect(lotStanding(at(null, 'BOX-1', 'pieces'), BOXES)).toMatchObject({ status: null, box: { box_no: 'BOX-1' }, wrong: null });
    expect(lotStanding(at(null, 'BOX-2', 'chocolate'), BOXES).box?.box_no).toBe('BOX-2');
  });
});

describe('run name and cycle of a row', () => {
  const n = (machine: string, cycle: number) => ({ ran: ranOf({ machine, run: 'JUN02', cycle }) });
  it('one run', () => expect(lotRun([n('PE12', 5), n('PE12', 5)])).toBe('PE12 · JUN 02 · C5'));
  it('several', () => expect(lotRun([n('PE12', 3), n('PE07', 2)])).toBe('Mixed · max C3'));
  it('a moved batch leads with where it is, and the cycle can come from the batch', () =>
    expect(lotRun([{ ran: ranOf({ machine: 'PE22', now_machine: 'PE20', run: 'MAY03' }, 4) }])).toBe('PE20/PE22 · MAY 03 · C4'));
});

// owner 31-12-2026: P1014 (2 held pieces, recorded in BOX-1, no packet) was ticked straight into a Vault box, with no packet and no label
describe('firstStep', () => {
  const lot = (kind: WaitLot['kind'], o: Partial<WaitLot> = {}) => ({ kind, hold: null, box_id: null, packet_id: null, ...o }) as WaitLot;
  it('held pieces in no packet need one first, OK and REJECT, recorded in a box or not', () => {
    for (const hold of ['OK', 'REJECT'] as const) for (const box_id of [null, 'BOX-1']) expect(firstStep(lot('held', { hold, box_id }))).toBe('packet');
    expect(firstStep(lot('held', { hold: '?' }))).toBe('decide');
  });
  it('packets, chocolates and whole batch lots are ticked straight in', () => {
    expect([lot('held', { hold: 'OK', packet_id: 'k' }), lot('packet', { hold: 'REJECT', packet_id: 'k' }), lot('chocolate'), lot('pieces')].map(firstStep)).toEqual([null, null, null, null]);
  });
});
