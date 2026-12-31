// 31-12-2026: P1038 (30 pcs) came back from the laser in part. PKT-53-A (21 pcs) could not go to polish: the whole batch was hidden while 9 pieces were still at the laser.
import { describe, expect, it } from 'vitest';
import type { Batch } from '@/lib/floor';
import type { Laser } from '@/lib/laser';
import { packetFree, type PItem } from '@/lib/packets';
import { labPart, partText, piecesAtLaser, type PolishJob, waitingForPolish } from '@/lib/polish';

const nos = Array.from({ length: 30 }, (_, k) => k + 1); const back = nos.slice(0, 21); const there = nos.slice(21);
const p1038 = (o: Partial<Batch> = {}) => ({ id: 'B', batch_no: 'P1038', status: 'growing', cycles_done: 2, weight_now: 90, now_heights: Object.fromEntries(nos.map((n) => [n, 2])), last_cycle: { cycle_no: 2, output: 'pieces', is_final: false },
  cells: nos.map((n) => ({ cell_no: n, piece_id: `x${n}`, piece_no: `B${20856 + n}`, piece_type: 'block' })), route: { after_cycle: 2, at: 'laser', steps: [{ dept: 'laser', what: 'Same Ht Facing · 30 pcs', out_at: 'a', back_at: null }] }, ...o }) as unknown as Batch;
const board = (pending: number[]) => ({ pending: [{ id: 'LJ', inputs: nos.map((n) => ({ piece_id: `x${n}`, status: pending.includes(n) ? 'pending' : 'received' })) }] }) as unknown as Laser;
const items = (ns: number[], status: string) => ns.map((n) => ({ id: `x${n}`, no: `B${20856 + n}`, status, hold: null })) as unknown as PItem[];
const job = (status: string, ns: number[]) => ({ id: 'PJ', batch_id: 'B', after_cycle: 2, status, pieces: ns.map((n) => ({ cell_no: n, piece_id: `x${n}` })) }) as unknown as PolishJob;
const due = (b: Batch, pending: number[], jobs: PolishJob[] = []) => waitingForPolish([labPart(b, piecesAtLaser(board(pending)))], jobs);

describe('a batch the laser gave back in part', () => {
  it('the 21 pieces in the Lab wait for polish, the 9 at the laser are only counted', () => {
    const [b] = due(p1038(), there); expect(b.cells.map((c) => c.cell_no)).toEqual(back); expect(b.laser).toBe(9); expect(b.weight_now).toBeCloseTo(63); expect(partText(b)).toBe('21 pcs ready · 9 still at laser'); });
  it('PKT-53-A can go whole; PKT-53 says where its 9 are', () => {
    const home = new Set(due(p1038(), there).flatMap((b) => b.cells.map((c) => c.piece_id!)));
    expect(packetFree(items(back, 'in_batch'), home)).toMatchObject({ left: '', free: { length: 21 } });
    expect(packetFree([...items(back, 'in_batch'), ...items(there, 'at_laser')], home)).toMatchObject({ left: '9 pieces are at laser', free: { length: 21 } });
    expect(packetFree(items(there, 'at_laser'), home)).toEqual({ free: [], left: '9 pieces are at laser' }); });
  it('a held piece stays out: the batch does not list it', () => {
    const b = p1038(); b.cells = b.cells.filter((c) => c.cell_no !== 5); const home = new Set(due(b, there)[0].cells.map((c) => c.piece_id!)); const it5 = { ...items([5], 'in_batch')[0], hold: 'REJECT' } as PItem;
    expect(home.size).toBe(20); expect(packetFree([it5, ...items([1, 2], 'in_batch')], home)).toMatchObject({ left: '1 piece is on hold (REJECT)', free: { length: 2 } }); });
  it('when some of the 21 went to polish, neither they nor the 9 are offered', () => {
    const at = p1038({ route: { after_cycle: 2, at: 'polish', steps: [{ dept: 'polish', what: '', out_at: 'b', back_at: null }] } as unknown as Batch['route'] });
    expect(due(at, there, [job('issued', back)])).toEqual([]);
    const [b] = due(at, there, [job('issued', back.slice(0, 10))]); expect(b.cells.map((c) => c.cell_no)).toEqual(back.slice(10)); expect(partText(b)).toBe('11 of 30 left · 9 still at laser'); });
  it('all at the laser, or not known which: not listed, as before. All back: the whole batch', () => {
    expect(due(p1038(), nos)).toEqual([]); expect(waitingForPolish([labPart(p1038(), piecesAtLaser(null))])).toEqual([]);
    const lab = p1038({ route: { ...p1038().route!, at: 'lab' } }); expect(due(lab, [])[0]).toBe(lab); expect(partText(lab)).toBeNull(); });
});
