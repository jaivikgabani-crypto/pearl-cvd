import { describe, expect, it } from 'vitest';
import { piecesOpen } from '../src/components/floor/BatchPieces';
import type { OutboxItem } from '../src/lib/db';
import { type Floor, type Batch, batchWhere, project, refusedText } from '../src/lib/floor';
import { flowCards } from '../src/lib/flow';
import { ageOf, ages, hoursOf, lossOf, nextSteps, numbered, type Pass, repeats, shareOf } from '../src/lib/passes';
import { type PolishBoard, type PolishJob, projectPolish } from '../src/lib/polish';
import { stagesOf, unitsOf } from '../src/lib/processLoad';
import { ackFor } from '../src/lib/saved';
import type { Handover } from '../src/lib/handover';
import type { Laser } from '../src/lib/laser';

describe('ct and height that came off', () => {
  it('says nothing when the two fit, and nothing at all when a ct is not known', () => {
    expect(lossOf({ dept: 'polish', wi: 90, wo: 86, hb: 2.5, ha: 2.4, pcs: 16 })).toMatchObject({ warn: null }); expect(lossOf({ dept: 'polish', wi: null, wo: 86 })).toBeNull(); expect(lossOf({ dept: 'laser', wi: 90, wo: 0 })).toBeNull();
    const l = lossOf({ dept: 'polish', wi: 90, wo: 86.4, hb: 2.5, ha: 2.4 })!; expect(l.ct).toBeCloseTo(3.6); expect(l.pct).toBeCloseTo(4); expect(l.mm).toBeCloseTo(0.1); expect(l.hPct).toBeCloseTo(4);
  });
  it('a missing piece: more ct gone than the height explains, with the count', () => {
    expect(lossOf({ dept: 'polish', wi: 80, wo: 72, hb: 2.5, ha: 2.45, pcs: 16 })!.warn).toMatch(/10\.0 % of the ct is gone, but the height went down only 2\.0 %\. That is about the ct of 1 piece: count them/);
    expect(lossOf({ dept: 'polish', wi: 80, wo: 66, hb: 2.5, ha: 2.4, pcs: 16 })!.warn).toMatch(/2 pieces/); expect(lossOf({ dept: 'polish', wi: 80, wo: 76, pcs: 16 })!.warn).toBeNull(); expect(lossOf({ dept: 'polish', wi: 80, wo: 60 })!.warn).toMatch(/25\.0 % of the ct is gone\. Count/);
  });
  it('the laser takes edges off too: more is allowed for Separate, Side DLC and Slice', () => {
    const x = { dept: 'laser' as const, wi: 100, wo: 76, hb: 3.1, ha: 2.9 }; expect(lossOf({ ...x, work: ['Same Ht Facing'] })!.warn).toMatch(/24\.0 %/); expect(lossOf({ ...x, work: 'Separate + Same Ht Facing' })!.warn).toMatch(/24\.0 %/); expect(lossOf({ ...x, work: ['Separate', 'Side DLC', 'Same Ht Facing'] })!.warn).toBeNull();
  });
  it('more ct than went in, or far less than the height says: check the scale', () => { expect(lossOf({ dept: 'laser', wi: 50, wo: 51 })!.warn).toMatch(/1\.00 ct more/); expect(lossOf({ dept: 'polish', wi: 50, wo: 49.9, hb: 2.5, ha: 2.3 })!.warn).toMatch(/height went down 8\.0 %, but the ct only 0\.2 %/); });
  it('the share of a part: own ct, else by height, else by count', () => {
    const p = [{ before: 2.5 }, { before: 2.5 }, { before: 5 }]; expect(shareOf(100, p, p.slice(0, 1))).toBeCloseTo(25); expect(shareOf(100, p, p)).toBe(100); expect(shareOf(null, p, p.slice(0, 1))).toBeNull(); expect(shareOf(100, p, [])).toBeNull();
    expect(shareOf(null, [{ weight: 3 }, { weight: 4 }], [{ weight: 4 }])).toBe(4); expect(shareOf(90, [{ before: null }, { before: 2 }, { before: 2 }], [{ before: 2 }])).toBeCloseTo(30);
  });
});

const pass = (o: Partial<Pass>): Pass => ({ dept: 'polish', id: 'a', root: 'a', no: 'PJ/1', work: 'Growth side', out: '2026-12-20T08:00:00Z', ...o });
describe('passes', () => {
  it('are numbered per department, parts under the number of their job', () => {
    const l = numbered([pass({ dept: 'laser', id: 'l', root: 'l', out: '2026-12-19T08:00:00Z' }), pass({ id: 'p1', root: 'p' }), pass({ id: 'p', root: 'p' }), pass({ id: 'q', root: 'q', out: '2026-12-22T08:00:00Z' })]);
    expect(l.map((x) => x.label)).toEqual(['Laser 1', 'Polish 1 · part 1', 'Polish 1 · part 2', 'Polish 2']);
  });
  it('time runs from the accept, and goes on while it is out', () => { expect(hoursOf(pass({ start: '2026-12-20T10:00:00Z', back: '2026-12-21T10:00:00Z' }))).toBe(24); expect(hoursOf(pass({}), Date.parse('2026-12-20T11:00:00Z'))).toBe(3); });
  it('a second polish is always a repeat; the laser only when the same process was done', () => {
    const steps = [{ dept: 'laser' as const, what: 'Separate, Same Ht Facing', job_no: 'LJ/1', out_at: '1', back_at: '2' }, { dept: 'polish' as const, what: 'Growth side', job_no: 'PJ/1', out_at: '3', back_at: '4' }];
    expect(repeats(steps, 'polish')).toEqual({ no: 'PJ/1', what: 'Growth side' }); expect(repeats(steps, 'laser', ['Side DLC'])).toBeNull(); expect(repeats([{ ...steps[0], what: 'Same Ht Facing · 14 pcs' }], 'laser', ['Same Ht Facing'])).toMatchObject({ no: 'LJ/1' });
    expect(repeats(steps.slice(0, 1), 'polish')).toBeNull(); expect(repeats([{ ...steps[1], back_at: null }], 'polish')).toBeNull(); expect(repeats(undefined, 'laser', ['Slice'])).toBeNull();
  });
});

describe('what next, after the Lab took it back', () => {
  const b = { id: 'b', last_cycle: { chocolate: { id: 'c' } } } as unknown as Batch; const all = () => true; const x = { kind: 'laser_return' as const, faced: true, whole: false, rest: 0, acid: false, batch: b, loose: false };
  it('faced goes to polish, not faced goes back for facing, whole goes to be separated', () => {
    expect(nextSteps(x, all).steps[0]).toEqual({ label: 'Send to polish', href: '/polish?batch=b' }); const n = nextSteps({ ...x, faced: false }, all).steps; expect(n[0].href).toBe('/laser?pieces=b'); expect(n.some((s) => s.href.startsWith('/polish'))).toBe(false);
    expect(nextSteps({ ...x, whole: true }, all).steps[0].href).toBe('/laser?issue=c');
  });
  it('after polish: acid first, then the rest, then the next cycle', () => {
    const p = { ...x, kind: 'polish_return' as const }; expect(nextSteps({ ...p, acid: true }, all)).toMatchObject({ steps: [] }); expect(nextSteps({ ...p, rest: 5 }, all).say).toMatch(/^5 pieces still at polish/); expect(nextSteps(p, all).steps.map((s) => s.label)).toEqual(['Start the next cycle', 'Polish again', 'Back to the laser']);
    expect(nextSteps({ ...p, batch: null, loose: true }, all).steps[0].href).toBe('/batches?make=1');
  });
  it('only what this person may do', () => expect(nextSteps(x, (k) => k === 'floor.start_cycle').steps.map((s) => s.label)).toEqual(['Start the next cycle']));
});

describe('on the phone before the server answers', () => {
  const pcs = [1, 2, 3].map((n) => ({ cell_no: n, type: 'block', piece_id: `p${n}`, no: `B${n}`, side: 'growth', before: 2.5, after: null, held: false }));
  const it1 = { kind: 'polish.send', device_time: 't', payload: { job_id: 'j', send_id: 's', total_weight: 30, cells: [2], rows: [{ cell_no: 2, before: 2.5, after: 2.4 }] } } as unknown as OutboxItem;
  it('a part leaves the rest on the job', () => {
    const board = projectPolish({ server_time: '', open: [{ id: 'j', job_no: 'PJ/7', pieces: pcs, status: 'issued' } as unknown as PolishJob], recent: [] } as PolishBoard, [it1]);
    expect(board.open[0].pieces.map((p) => p.cell_no)).toEqual([1, 3]); expect(board.recent[0]).toMatchObject({ part_of: 'PJ/7', weight_out: 30, status: 'received' }); expect(board.recent[0].pieces).toHaveLength(1);
  });
  it('the ghanti shows at once', () => expect(projectPolish(null, [{ kind: 'polish.ghanti', device_time: 't', payload: { job_id: 'j', code: 'G02' } } as unknown as OutboxItem]).extra).toMatchObject({ j: { ghanti: 'G02' } }));
  it('the batch stays at polish until the last piece is back', () => {
    const f = (): Floor => ({ machines: [], molies: [], batches: [{ id: 'b', batch_no: 'P1', cells: pcs, cycles_done: 1, last_cycle: null, route: { after_cycle: 1, at: 'polish', steps: [{ dept: 'polish', what: 'x', out_at: '1', back_at: null }], polish_job: { id: 'j', sides: 1, issued_at: '1', to: null, cells: pcs } } }] } as unknown as Floor);
    const a = project(f(), [it1]).batches![0]; expect(a.route).toMatchObject({ at: 'polish', polish_job: { cells: [{ cell_no: 1 }, { cell_no: 3 }] } });
    const z = project(f(), [{ ...it1, payload: { job_id: 'j', rows: [1, 2, 3].map((n) => ({ cell_no: n, after: 2.4 })) } } as OutboxItem]).batches![0]; expect(z.route!.at).toBe('lab');
  });
  it('says it in plain words', () => { expect(ackFor('polish.send', { count: 5, cells: [1, 2, 3, 4, 5], left: 11, total_weight: 27 })).toMatchObject({ title: '5 pieces sent to Lab Office Vault', sub: '27.00 ct · 11 pieces still at polish' }); expect(refusedText('POLISH_JOB_IS_RECEIVED (only a job at polish runs on a ghanti)')).toBe('Only a job at polish runs on a ghanti.'); });
});

describe('acid boiling comes first', () => {
  const b = { id: 'b', batch_no: 'P1', cells: [], cycles_done: 1, last_cycle: { cycle_no: 1, output: 'pieces' }, route: { after_cycle: 1, at: 'lab', acid: true, polish_job: null, steps: [{ dept: 'polish', what: 'x', job_no: 'PJ/1', out_at: '1', back_at: '2' }] } } as unknown as Batch;
  it('the batch says it, and its card opens Polish', () => {
    expect(batchWhere(b)).toMatchObject({ text: 'Polished · acid boiling', blocked: expect.stringMatching(/not boiled in acid yet/) }); expect(flowCards({ machines: [], batches: [b] } as unknown as Floor)[0].action).toEqual({ label: 'Acid boiling →', href: '/polish' });
    expect(batchWhere({ ...b, route: { ...b.route!, acid: undefined } }).blocked).toBeUndefined();
  });
  it('hold, add and swap stay open meanwhile: a defect is often seen right then', () => { const w = { ...b, status: 'growing' } as Batch; expect(piecesOpen(w)).toBe('yes'); expect(piecesOpen({ ...w, route: { ...w.route!, at: 'polish' } })).toBe('no'); expect(piecesOpen({ ...w, last_cycle: { ...w.last_cycle!, final_pending: true } } as Batch)).toBe('no'); });
});

describe('waiting times and load', () => {
  const now = Date.parse('2026-12-24T12:00:00Z'); const ago = (h: number) => new Date(now - h * 3_600_000).toISOString();
  it('sorts hours into the four ages', () => { expect(ages([1, 23, 24, 50, 100, null])).toEqual([3, 1, 1, 1]); expect(ageOf(72)).toBe(3); });
  const laser = { pending: [{ id: 'l1', job_no: 'LJ/1', processes: ['Slice'], issued_at: ago(80), to: 'K', outside: false, inputs: [{ id: 'i', piece_type: 'chocolate', piece_id: 'c', piece_no: 'CH_1', status: 'pending', weight: 90, cells: [1, 2] }] }, { id: 'l2', job_no: 'LJ/2', issued_at: ago(2), to: 'K', outside: false, inputs: [] }], job_machines: { l1: [{ id: 'm', code: 'L08' }, { id: 'n', code: 'L09' }] } } as unknown as Laser;
  const hand = { id: 'l2', kind: 'laser', sent_at: ago(2), pieces: [{ no: 'B1', type: 'block' }], count: 1, total_ct: 3 } as unknown as Handover;
  const s = stagesOf({ laser, polish: null, pending: [hand], cards: [] }, now); const at = (k: string) => s.find((x) => x.k === k)!.lots;
  it('a job not accepted yet waits for the laser, not at it', () => { expect(at('to_laser').map((x) => x.key)).toEqual(['l2']); expect(at('laser')).toMatchObject([{ key: 'l1', h: 80, pcs: 2, ct: 90, what: 'Slice · L08 + L09' }]); });
  it('a lot on two machines counts on both, with the usual hours beside it', () => {
    const u = unitsOf([{ code: 'L08', name: 'a' }, { code: 'L09', name: 'b' }, { code: 'L10', name: 'c' }], at('laser'), (k) => (laser.job_machines![k] ?? []).map((m) => m.code), { L08: { n: 4, h: 30 } });
    expect(u.map((x) => x.lots.length)).toEqual([1, 1, 0]); expect(u[0]).toMatchObject({ pcs: 2, ct: 90, oldest: 80, usual: 30, n: 4 }); expect(u[2].oldest).toBeNull();
  });
});
