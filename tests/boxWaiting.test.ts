import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { boxesFor, boxFor, firstStep, labelHref, lotHint, type WaitBox, waitingIds, type WaitLot } from '../src/lib/boxWaiting';

const lot = (o: Partial<WaitLot> = {}): WaitLot => ({ key: 'chocolate:1', kind: 'chocolate', id: '1', no: 'CH_1109', batch_id: null, batch_no: null, cycle_id: 'cy', machine: 'PE12', run: 'AUG01-26', pcs: 30, ct: 200, hold: null, at: '', box_id: null, packet_id: null, packet_no: null, to_box: 'BOX-1', cells: null, blocks: null, seeds: null, ...o });
const boxes: WaitBox[] = ['BOX-1', 'BOX-3', 'BOX-4'].map((box_no) => ({ id: box_no.toLowerCase(), box_no, name: null, purpose: 'any' }));

describe('to put in box (0177)', () => {
  it('a chocolate is never offered BOX-3 or BOX-4; pieces are', () => {
    expect(boxesFor(lot(), boxes).map((b) => b.box_no)).toEqual(['BOX-1']); expect(boxesFor(lot({ kind: 'packet' }), boxes)).toHaveLength(3);
    expect(boxFor(lot(), boxes, 'box-3')).toBeNull(); expect(boxFor(lot({ to_box: 'BOX-3' }), boxes)).toBeNull();
  });
  it('the meant box, until another is chosen', () => { const l = lot({ kind: 'packet', hold: 'REJECT', to_box: 'BOX-3' }); expect(boxFor(l, boxes)?.box_no).toBe('BOX-3'); expect(boxFor(l, boxes, 'box-1')?.box_no).toBe('BOX-1'); expect(boxFor(lot({ to_box: null }), boxes)).toBeNull(); });
  it('held pieces: choose first, then their packet; in a box or packet already they are only confirmed', () => {
    expect(firstStep(lot({ kind: 'held', hold: '?' }))).toBe('decide'); expect(firstStep(lot({ kind: 'held', hold: 'OK' }))).toBe('packet'); expect(firstStep(lot({ kind: 'held', hold: 'OK', box_id: 'b' }))).toBeNull();
    expect(firstStep(lot({ kind: 'held', hold: 'OK', packet_id: 'p' }))).toBeNull(); expect(firstStep(lot())).toBeNull(); expect(firstStep(lot({ kind: 'pieces' }))).toBeNull();
  });
  it('label links and the tag', () => {
    expect(labelHref(lot())).toBe('/labels/packet?cycle=cy'); expect(labelHref(lot({ kind: 'packet', packet_id: 'p' }))).toBe('/boxes?box=p&print=label'); expect(labelHref(lot({ kind: 'held', cycle_id: null }))).toBeNull();
    expect([...waitingIds({ boxes, lots: [lot(), lot({ kind: 'packet', id: 'p', packet_id: 'p' }), lot({ kind: 'pieces', id: 'cy' })] })]).toEqual(['1', 'p']); expect(lotHint(lot({ kind: 'held' }))).toMatchObject({ kind: 'batch' });
  });
  it('no laser issue code looks at the list: a lot is issued whether it was confirmed or not', () => {
    const sql = fs.readFileSync('supabase/migrations/0177_box_placement.sql', 'utf8'); expect(sql).not.toMatch(/patch\('public\.(laser|polish)|create or replace function public\.(laser|polish)|create (constraint )?trigger/i);
    expect(sql.replace(/--.*$/gm, '')).not.toMatch(/\b(drop|truncate|delete from)\b/i);
  });
});
