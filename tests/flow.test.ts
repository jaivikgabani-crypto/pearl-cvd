import { describe, expect, it } from 'vitest';
import type { Batch, Floor, Machine } from '../src/lib/floor';
import { batchStats, cardNote, flowCards, pieceKind, shortStep, stageOf, waitText } from '../src/lib/flow';
import { normFloor, project } from '../src/lib/floor';
import { canSendToPolish, needsSeparating } from '../src/lib/polish';
import type { OutboxItem } from '../src/lib/db';

const batch = (over: Partial<Batch> = {}): Batch => ({ id: 'b1', batch_no: 'P1002', seed_size: 10, holder_size: 80, recipe: 'Main Run', moly_stacking_text: null,
  status: 'growing', total_pieces: 3, total_weight: 1.2, cells: [1, 2, 3].map((n) => ({ cell_no: n, row: 0, col: n, piece_type: 'seed', piece_no: `S${n}`, start_weight: 0.4, start_width: 10, start_height: 1 })),
  cycles_done: 1, last_cycle: { cycle_no: 1, is_final: false, end_at: '2026-12-04T00:00:00Z', final_heights: null, machine: 'PE01', output: 'chocolate',
    chocolate: { id: 'c1', chocolate_no: 'CH_1002', weight: 3, length: 12, width: 12, height: 2, status: 'available' } }, route: null, ...over });
const machine = (over: Partial<Machine> = {}): Machine => ({ id: 'm1', code: 'PE05', site_id: 's', capacity_kw: 12, area: null, area_sort: 0, state: 'prep_needed',
  since: '2026-12-04T00:00:00Z', down_reason: null, checklist_run_id: null, checklist_done: [], checklist_complete: null, batch: null, cycle: null, runs_this_month: 0, last_reading: null, ...over });
const floor = (machines: Machine[], batches: Batch[]): Floor => ({ server_time: '', machines, batches, recipes: [], reasons: [], checklist_steps: [], colors: [], stress: [], molies: [] });
const step = (dept: 'laser' | 'polish', back: string | null) => ({ dept, what: dept === 'laser' ? 'Separate' : 'Growth side', job_no: 'J1', out_at: '2026-12-04T02:00:00Z', back_at: back, mode: dept === 'laser' ? 'separate' : null });

describe('flow stages', () => {
  it('new batch → layout; ended with chocolate → ended with "Send CH to laser"', () => {
    expect(stageOf(batch({ cycles_done: 0, last_cycle: null }))).toBe('layout');
    const [c] = flowCards(floor([], [batch()]));
    expect(c.stage).toBe('ended'); expect(c.action?.label).toBe('Send CH_1002 to laser →'); expect(c.action?.href).toBe('/laser?issue=c1');
  });
  it('at laser, at polish, back from laser → lasered, from polish → polished', () => {
    expect(stageOf(batch({ route: { after_cycle: 1, at: 'laser', steps: [step('laser', null)], polish_job: null } }))).toBe('laser');
    expect(stageOf(batch({ route: { after_cycle: 1, at: 'polish', steps: [step('laser', '2026-12-04T03:00:00Z'), step('polish', null)], polish_job: null } }))).toBe('polish');
    const b = batch({ last_cycle: { ...batch().last_cycle!, output: 'pieces', chocolate: null }, route: { after_cycle: 1, at: 'lab', steps: [step('laser', '2026-12-04T03:00:00Z'), step('polish', '2026-12-05T01:00:00Z')], polish_job: null } });
    const [c] = flowCards(floor([], [b]));
    expect(c.stage).toBe('polished'); expect(c.done).toEqual(['Lasered', 'Polished']); expect(c.since).toBe('2026-12-05T01:00:00Z'); expect(c.action?.label).toBe('Start cycle 2 →'); expect(c.alt).toBeUndefined();
    const lz = batch({ last_cycle: { ...batch().last_cycle!, output: 'pieces', chocolate: null }, route: { after_cycle: 1, at: 'lab', steps: [step('laser', '2026-12-04T03:00:00Z')], polish_job: null } });
    const [d] = flowCards(floor([], [lz]));
    expect(d.stage).toBe('lasered'); expect(d.done).toEqual(['Lasered']); expect(d.action).toEqual({ label: 'Send to polish →', href: '/polish?batch=b1' }); expect(d.alt?.label).toBe('or start cycle 2');
  });
  it('chocolate back from the laser WHOLE (side DLC, not separated) → not for polish, separate at laser first (P00270, owner 09-12-2026)', () => {
    const whole = batch({ route: { after_cycle: 4, at: 'lab', steps: [{ ...step('laser', '2026-12-04T03:00:00Z'), what: 'Side DLC', mode: null }], polish_job: null } });
    expect(canSendToPolish(whole)).toBe(false); expect(needsSeparating(whole)).toBe(true);
    const [c] = flowCards(floor([], [whole]));
    expect(c.action).toEqual({ label: 'Separate CH_1002 at laser (before polish) →', href: '/laser?issue=c1' }); expect(c.alt?.label).toBe('or start cycle 2');
    const sep = batch({ last_cycle: { ...batch().last_cycle!, output: 'pieces', chocolate: null }, route: { after_cycle: 1, at: 'lab', steps: [step('laser', '2026-12-04T03:00:00Z')], polish_job: null } });
    expect(canSendToPolish(sep)).toBe(true); expect(needsSeparating(sep)).toBe(false);
  });
  it('final cycle ended → final; machine running → growing; batch on a machine being cleaned → ready (not listed twice)', () => {
    expect(stageOf(batch({ last_cycle: { ...batch().last_cycle!, is_final: true } }))).toBe('final');
    const b = batch({ id: 'b2', cycles_done: 0, last_cycle: null });
    const cards = flowCards(floor([machine({ batch: b, state: 'cleaning', checklist_done: [1, 2] }), machine({ id: 'm2', code: 'PE06', state: 'operational', batch: batch({ id: 'b3' }),
      cycle: { id: 'cy', cycle_no: 2, run_no: null, start_at: '2026-12-03T00:00:00Z', input_type: 'batch', start_heights: null, weight_entering: null } })], [b]));
    expect(cards.map((c) => c.stage).sort()).toEqual(['growing', 'ready']);
    expect(cards.find((c) => c.stage === 'ready')?.action?.label).toBe('Checklist 2/8 →');
  });
  it('wait text', () => { expect(waitText(0.2)).toBe('12 min'); expect(waitText(30)).toBe('30 h'); expect(waitText(100)).toBe('4 days'); });
  it('a sent "send to polish" already in the server copy is not added twice', () => {
    const T = '2026-12-05T10:00:00.000Z';
    const b = batch({ last_cycle: { ...batch().last_cycle!, output: 'pieces', chocolate: null }, route: { after_cycle: 1, at: 'polish', steps: [step('laser', '2026-12-04T03:00:00Z'), { dept: 'polish', what: 'Growth side', job_no: 'PJ/1', out_at: '2026-12-05T10:00:00+00:00', back_at: null, mode: null }], polish_job: null } });
    const it = { client_id: 'x', kind: 'polish.issue', payload: { job_id: 'j', batch_id: 'b1', sides: 1, cells: [] }, device_time: T, person_session_id: 'p', created_at: 0, status: 'sent' } as unknown as OutboxItem;
    const f = project(floor([], [b]), [it]);
    expect(f.batches![0].route!.steps.filter((x) => x.dept === 'polish')).toHaveLength(1);
    const fresh = project(floor([], [batch({ last_cycle: { ...batch().last_cycle!, output: 'pieces', chocolate: null }, route: { after_cycle: 1, at: 'lab', steps: [step('laser', '2026-12-04T03:00:00Z')], polish_job: null } })]), [it]);
    expect(fresh.batches![0].route!.at).toBe('polish'); expect(fresh.batches![0].route!.steps.filter((x) => x.dept === 'polish')).toHaveLength(1);
  });
});

describe('batch card (owner 24-12-2026)', () => {
  const line = (c: Parameters<typeof batchStats>[0]) => batchStats(c).map((x) => `${x.label} ${x.value}`).join(' | ');
  it('three numbers: pieces, weight now, cycle and where it stands', () => {
    const [layout] = flowCards(floor([], [batch({ cycles_done: 0, last_cycle: null })])); expect(line(layout)).toBe('Pieces 3 | Weight ct 1.20 | next C1');
    const [ended] = flowCards(floor([], [batch({ weight_now: 3 })])); expect(line(ended)).toBe('Pieces 3 | Weight ct 3.00 | Height mm 2.00');
    const [ready] = flowCards(floor([machine({ batch: batch() })], [])); expect(line(ready)).toBe('Pieces 3 | Weight ct 1.20 | next · PE05 C2');
    const cycle = { id: 'c', cycle_no: 7, run_no: 'DEC01-26', start_at: '2026-12-04T00:00:00Z', input_type: 'batch' as const, start_heights: null, weight_entering: null };
    const [run] = flowCards(floor([machine({ state: 'operational', cycle, batch: batch() })], [])); expect(line(run)).toBe('Pieces 3 | Weight ct 1.20 | on PE05 C7');
    expect(cardNote(run)).toBe('Main Run'); expect(cardNote(ready)).toBe('');
  });
  it('after a cycle the third number is the average height in mm; without one the cycle stays', () => {
    const lc = batch().last_cycle!; const of = (o: Parameters<typeof batch>[0]) => batchStats(flowCards(floor([], [batch(o)]))[0])[2];
    expect(of({ last_cycle: { ...lc, final_heights: { 1: 3.1, 2: 3.14, 3: null } } })).toEqual({ label: 'Height mm', value: '3.12' });
    expect(of({ now_heights: { 1: 2.9 }, last_cycle: { ...lc, final_heights: { 1: 3.1 } } })).toMatchObject({ value: '2.90' });   // after polish / laser
    expect(of({ last_cycle: { ...lc, final_heights: null, chocolate: { ...lc.chocolate!, height: 3.4 } } })).toMatchObject({ value: '3.40' });
    for (const h of [0, null]) expect(of({ last_cycle: { ...lc, final_heights: { 1: 0 }, chocolate: { ...lc.chocolate!, height: h as number } } })).toEqual({ label: 'done · PE01', value: 'C1' });
    expect(of({ last_cycle: { ...lc, output: 'pieces', final_heights: null, chocolate: { ...lc.chocolate!, height: 3.4 } } })).toEqual({ label: 'done · PE01', value: 'C1' });   // a consumed chocolate says nothing about the pieces
  });
  it('the note keeps only what the numbers do not say; the button is short', () => {
    const [c] = flowCards(floor([], [batch({ ident_machine: 'PE01', ident_run: 'DEC01-26' })])); expect(cardNote(c)).toContain('CH_1002'); expect(cardNote(c)).not.toMatch(/After cycle|3\.00 ct/);
    expect(shortStep(c.action!.label)).toBe('To laser'); expect(shortStep('Start cycle 2 →')).toBe('Start'); expect(shortStep('Checklist 3/8 →')).toBe('Checklist'); expect(shortStep('At polish: open →')).toBe('Open');
    expect(pieceKind(batch())).toBe('Seeds'); expect(pieceKind(batch({ cells: [] }))).toBeNull();
  });
});

// PEARL-CVD-V (01-01-2027): an issued polish job with no piece rows gives route.polish_job.cells = null from the server
describe('cells: null never crashes', () => {
  const polishing = () => batch({ route: { after_cycle: 1, at: 'polish', steps: [step('polish', null)], polish_job: { id: 'pj1', sides: 2, issued_at: '2026-12-05T00:00:00Z', to: 'Pinal', cells: null as never } } });
  it('flowCards: the polish job has no cell list → the batch\'s own count', () => {
    const [c] = flowCards(floor([], [polishing()]));
    expect(c.stage).toBe('polish'); expect(c.sub).toBe('3 pcs · with Pinal');
  });
  it('the batch itself has no cell list either (not normalised) → cards, stats and the queued projection still work', () => {
    const f = floor([], [{ ...polishing(), cells: null as never }]);
    expect(flowCards(f)[0].sub).toBe('0 pcs · with Pinal');
    expect(batchStats(flowCards(f)[0])[0]).toEqual({ label: 'Pieces', value: '3' }); expect(pieceKind(f.batches![0])).toBeNull();   // falls back to total_pieces
    expect(() => project(f, [])).not.toThrow();
  });
  it('normFloor makes both lists []', () => {
    const n = normFloor(floor([], [{ ...polishing(), cells: null as never }]));
    expect(n.batches![0].cells).toEqual([]); expect(n.batches![0].route!.polish_job!.cells).toEqual([]);
  });
});
