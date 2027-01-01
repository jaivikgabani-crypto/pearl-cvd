import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { boxesFor, firstStep, labelHref, lotHint, type WaitBox, waitingIds, type WaitLot, waitTime } from '../src/lib/boxWaiting';

const lot = (o: Partial<WaitLot> = {}): WaitLot => ({ key: 'chocolate:1', kind: 'chocolate', id: '1', no: 'CH_1109', batch_id: null, batch_no: null, cycle_id: 'cy', machine: 'PE12', run: 'AUG01-26', pcs: 30, ct: 200, hold: null, at: '', box_id: null, packet_id: null, packet_no: null, to_box: 'BOX-1', cells: null, blocks: null, seeds: null, ...o });
const ROLES = { 'BOX-1': 'hold_laser', 'BOX-3': 'reject', 'BOX-4': 'ok', 'BOX-5': 'loading' } as const;
const boxes: WaitBox[] = (Object.keys(ROLES) as (keyof typeof ROLES)[]).map((box_no) => ({ id: box_no.toLowerCase(), box_no, name: null, purpose: 'any', role: ROLES[box_no] }));

describe('to put in box (0177)', () => {
  it('a chocolate is never offered the Rejection, OK or Loading Box; pieces are (by role, never by number: 0180)', () => {
    expect(boxesFor(lot(), boxes).map((b) => b.box_no)).toEqual(['BOX-1']); expect(boxesFor(lot({ kind: 'packet' }), boxes).map((b) => b.box_no)).toEqual(['BOX-1', 'BOX-4', 'BOX-5']);   // 0190: Rejection takes rejected pieces only
    expect(boxesFor(lot({ kind: 'packet', hold: 'REJECT' }), boxes).map((b) => b.box_no)).toEqual(['BOX-3']);
    expect(boxesFor(lot(), [{ ...boxes[1], role: null }])).toHaveLength(1);
  });
  it('held pieces: choose first, then their packet; only pieces in a packet already are confirmed as they are (owner 31-12-2026)', () => {
    expect(firstStep(lot({ kind: 'held', hold: '?' }))).toBe('decide'); expect(firstStep(lot({ kind: 'held', hold: 'OK' }))).toBe('packet'); expect(firstStep(lot({ kind: 'held', hold: 'OK', box_id: 'b' }))).toBe('packet');
    expect(firstStep(lot({ kind: 'held', hold: 'OK', packet_id: 'p' }))).toBeNull(); expect(firstStep(lot())).toBeNull(); expect(firstStep(lot({ kind: 'pieces' }))).toBeNull();
  });
  it('label links and the tag', () => {
    expect(labelHref(lot())).toBe('/labels/packet?cycle=cy'); expect(labelHref(lot({ kind: 'packet', packet_id: 'p' }))).toBe('/packet?id=p&print=label'); expect(labelHref(lot({ kind: 'held', cycle_id: null }))).toBeNull();
    expect([...waitingIds({ boxes, lots: [lot(), lot({ kind: 'packet', id: 'p', packet_id: 'p' }), lot({ kind: 'pieces', id: 'cy' })] })]).toEqual(['1', 'p']); expect(lotHint(lot({ kind: 'held' }))).toMatchObject({ kind: 'batch' });
  });
  it('when the cycle ended / the lot arrived, in factory time', () => {
    expect(waitTime(lot({ at: '2026-12-28T15:20:00Z' }))).toBe('Ended 28 Dec, 8:50 pm'); expect(waitTime(lot({ kind: 'packet', at: '2026-12-28T15:20:00Z' }))).toBe('28 Dec, 8:50 pm'); expect(waitTime(lot({ at: '' }))).toBeNull();
  });
  it('no laser issue code looks at the list: a lot is issued whether it was confirmed or not', () => {
    const sql = fs.readFileSync('supabase/migrations/0177_box_placement.sql', 'utf8'); expect(sql).not.toMatch(/patch\('public\.(laser|polish)|create or replace function public\.(laser|polish)|create (constraint )?trigger/i);
    expect(sql.replace(/--.*$/gm, '')).not.toMatch(/\b(drop|truncate|delete from)\b/i);
  });
});
