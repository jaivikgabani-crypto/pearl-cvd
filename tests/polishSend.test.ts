import { describe, expect, it } from 'vitest';
import type { OutboxItem } from '../src/lib/db';
import { refusedText } from '../src/lib/floor';
import type { PolishItem } from '../src/lib/handover';
import { type PolishBoard, type PolishJob, type PolishPiece, projectPolish } from '../src/lib/polish';
import { byDie, ctWarning, hRange, initialH, lotHeights, polishFixes, type PolishWork, preOff, sendProblem, sendRows } from '../src/lib/polishSend';
import { ackFor } from '../src/lib/saved';

const piece = (cell_no: number, before: number | null = 2.5): PolishPiece => ({ cell_no, type: 'block', piece_id: `p${cell_no}`, no: `B2000${cell_no}`, code: null, side: 'growth', before, after: null, held: false, reason: null });
const pieces = [piece(1), piece(2), piece(3)];
const work = (o: Partial<PolishWork> = {}): PolishWork => ({ pre: {}, after: { 1: '2400', 2: '2410', 3: '2500' }, dia: { 1: ' 7 ' }, held: {}, ...o });

describe('before the PIN', () => {
  it('Initial H is filled in with the height it came with, and can be changed or emptied', () => {
    expect(initialH(work(), pieces[0])).toBe('2500'); expect(initialH(work({ pre: { 1: '2520' } }), pieces[0])).toBe('2520'); expect(initialH(work({ pre: { 1: '' } }), pieces[0])).toBe('');
  });
  it('complete work passes; the same height as before is allowed', () => expect(sendProblem(pieces, work(), '85', 1)).toBeNull());
  it('says what is missing or wrong, in order', () => {
    expect(sendProblem([piece(1, null), ...pieces.slice(1)], work(), '85', 1)).toBe('Enter the height before polish of piece 1.');
    expect(sendProblem(pieces, work({ after: { 1: '2400' } }), '85', 1)).toMatch(/after polish for piece 2, 3, or hold it/);
    expect(sendProblem(pieces, work({ after: { 1: '2400', 2: '2600', 3: '2400' } }), '85', 1)).toMatch(/^Piece 2: height after polish is more than before/);
    expect(sendProblem(pieces, work({ pre: { 2: '2700' }, after: { 1: '2400', 2: '2600', 3: '2400' } }), '85', 1)).toBeNull();   // the corrected Initial H counts
    for (const t of ['', '0', 'x']) expect(sendProblem(pieces, work(), t, 1)).toMatch(/total ct/);
    expect(sendProblem(pieces, work(), '85', 0)).toMatch(/group photo/);
  });
  it('only a wrong unit stops: 3.24 or 32400 for 3240', () => {
    const one = [piece(1, 3.24)]; const p = (pre: string, after: string) => sendProblem(one, work({ pre: { 1: pre }, after: { 1: after } }), '5', 1);
    expect(p('3.24', '3200')).toMatch(/3.24 µm before polish cannot be right/); expect(p('32400', '3200')).toMatch(/cannot be right/); expect(p('3240', '3.2')).toMatch(/3.2 µm after polish cannot be right/); expect(p('3240', '3200')).toBeNull();
    expect(p('3600', '3200')).toBeNull();   // far from the laser's height, but a height
  });
  it('more than 5% from the laser is only said', () => {
    const at = (v: string) => preOff({ pre: { 1: v } }, piece(1, 3)); expect(at('3150')).toBe(false); expect(at('3160')).toBe(true); expect(at('2840')).toBe(true); expect(at('3')).toBe(false); expect(preOff({ pre: { 1: '3000' } }, piece(1, null))).toBe(false);
  });
  it('sorted by Die No.: numbers as numbers, the ones without at the end', () => expect(byDie([piece(1), piece(2), piece(3), piece(4)], { 1: '10', 2: '', 3: '2', 4: '10' }).map((x) => x.cell_no)).toEqual([3, 1, 4, 2]));
  it('a held piece needs no height', () => expect(sendProblem([piece(1, null), ...pieces.slice(1)], work({ held: { 1: 'crack' }, heldCt: { 1: '2.2' }, after: { 2: '2400', 3: '2400' } }), '85', 1)).toBeNull());
  it('more ct than was issued is a warning only, and only when the issued ct is known', () => {
    expect(ctWarning('90.5', 90)).toBe('90.500 ct is 0.500 ct more than the 90.000 ct that went to polish.'); expect(sendProblem(pieces, work(), '900', 1)).toBeNull();
    expect(ctWarning('90', 90)).toBeNull(); expect(ctWarning('90', null)).toBeNull(); expect(ctWarning('', 90)).toBeNull();
  });
});

it('a held piece leaves the group: its own ct is needed and is less than the total (0184)', () => {
  const h = (heldCt: Record<string, string>) => sendProblem(pieces, work({ held: { 3: 'chip' }, heldCt }), '85', 1);
  expect(h({})).toMatch(/Weigh held piece 3 on its own/); expect(h({ 3: '85' })).toMatch(/cannot weigh as much/); expect(h({ 3: '3.1' })).toBeNull();
});
describe('what is saved', () => {
  it('Dia # goes only with the polish operator’s own entry', () => {
    expect(sendRows(pieces, work({ held: { 3: 'chip' }, heldCt: { 3: '3.1' } }), true)).toEqual([{ cell_no: 1, before: 2.5, after: 2.4, dia_no: '7' }, { cell_no: 2, before: 2.5, after: 2.41, dia_no: null }, { cell_no: 3, hold: true, reason: 'chip', before: 2.5, weight: 3.1 }]);
    expect(JSON.stringify(sendRows(pieces, work(), false))).not.toContain('dia_no');
  });
  it('a correction sends only what was changed', () => {
    const items: PolishItem[] = [{ id: 'a', no: 'B1', type: 'block', before: 2.5, after: 2.4, dia_no: '7' }, { id: 'b', no: 'B2', type: 'block', before: 2.5, after: 2.41 }];
    expect(polishFixes(items, { a: { before: '2500', after: '2350' }, b: { after: '2410' } }, true)).toEqual([{ id: 'a', after: 2.35 }]);
    expect(polishFixes(items, { a: { dia: '' }, b: { dia: '9' } }, true)).toEqual([{ id: 'a', dia_no: null }, { id: 'b', dia_no: '9' }]); expect(polishFixes(items, { a: { dia: '1' } }, false)).toEqual([]);
  });
});

describe('what the Lab Office reads', () => {
  it('average and range before → after, held pieces left out', () => {
    const h = lotHeights([{ before: 2.6, after: 2.4 }, { before: 2.5, after: 2.5 }, { before: 9, after: null, held: true }]);
    expect(h.before!.avg).toBeCloseTo(2.55); expect(h.after!.avg).toBeCloseTo(2.45); expect(h.after).toMatchObject({ min: 2.4, max: 2.5 }); expect(hRange([null, 0])).toBeNull();
  });
});

describe('on the phone', () => {
  it('a sent job leaves "At polish" at once, with its heights and ct', () => {
    const job = { id: 'j', pieces, status: 'issued' } as unknown as PolishJob;
    const b = projectPolish({ server_time: '', open: [job], recent: [] } as PolishBoard, [{ kind: 'polish.send', device_time: 't', payload: { job_id: 'j', total_weight: 85, rows: sendRows(pieces, work({ pre: { 1: '2520' } }), true) } } as unknown as OutboxItem]);
    expect(b.open).toHaveLength(0); expect(b.recent[0]).toMatchObject({ status: 'received', weight_out: 85 }); expect(b.recent[0].pieces[0]).toMatchObject({ before: 2.5, pre: 2.52, after: 2.4 });
  });
  it('refusals and saves are said in plain words', () => {
    expect(refusedText('POLISH_ONLY (the polish operator enters this work)')).toBe('The polish operator enters this work.'); expect(refusedText('LASER_ONLY (only the laser chooses the machines of a lot)')).toMatch(/^Only the laser/);
    expect(ackFor('polish.send', { count: 3, total_weight: 85 })).toMatchObject({ title: 'Sent to Lab Office Vault', sub: '3 pieces · 85.00 ct · waits for their PIN' });
  });
});
