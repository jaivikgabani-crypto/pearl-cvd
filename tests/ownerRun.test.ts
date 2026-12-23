// The run page of a past run (owner 23-12-2026): its own name, recipe and pieces, never those of the batch on the machine now; heights by number.
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { heightGrid } from '../src/lib/resultEdit';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push() {}, replace() {} }), usePathname: () => '/machine', useSearchParams: () => new URLSearchParams() }));
vi.mock('../src/lib/session', () => ({ useSession: () => ({ person: { id: 'p', personId: 'p', name: 'A', role: 'admin' }, boot: { people: [], device: { id: 'd' } }, can: () => true, online: true }) }));
import { OwnerRun } from '../src/components/floor/OwnerMachine';

const m = { id: 'm1', code: 'PE01', state: 'operational', cycle: { id: 'c9', cycle_no: 1, start_at: '2026-12-20T00:00:00Z', run_no: 'DEC-26-04', shutdown_at: '2026-12-22T00:00:00Z' },
  batch: { id: 'bNow', batch_no: 'PE01-DEC-26-04', ident_run: 'DEC-26-04', recipe: 'NOW-RECIPE', total_pieces: 99, cells: [], recipe_changes: [{ at: '2026-12-21T00:00:00Z', from: 'A', to: 'NOW-CHANGE', by: null }] } };
const run = (over: object, batch: object | null) => { const cyc = { id: 'c1', batch_id: 'bOld', cycle_no: 6, run_no: 'AUG-26-01', status: 'finished', start_at: '2026-08-01T00:00:00Z', end_at: '2026-08-10T00:00:00Z', ...over };
  return { cyc, runs: [cyc], reasons: {}, rd: [], reps: [], hist: [], who: {}, ph: [], urls: {}, full: {}, batch, recipe: null, leaks: [], heat: [], cells: null, now: Date.parse('2026-12-23T00:00:00Z') }; };
const draw = (d: object) => renderToString(createElement(OwnerRun, { m, d, actions: [], go: () => {}, onFloor: () => {}, pick: () => {} } as never));

describe('the run page', () => {
  it('a past run never shows the running batch', () => {
    const html = draw(run({}, { batch_no: 'PE01-AUG-26-01', ident_run: 'AUG-26-01' })); expect(html).toMatch(/Aug.{0,20}01|AUG-26-01/); expect(html).not.toMatch(/NOW-|DEC-26-04|Dec.{0,10}04|Shut down/);
    expect(draw(run({}, null))).not.toMatch(/NOW-|DEC-26-04|Dec.{0,10}04/);   // its batch row not read
    expect(draw(run({ batch_id: null }, null))).not.toMatch(/NOW-|DEC-26-04/);
  });
  it('the run on the machine still takes what is newer from the machine', () => { expect(draw(run({ id: 'c9', batch_id: 'bNow', status: 'running', end_at: null, start_at: '2026-12-20T00:00:00Z' }, null))).toContain('NOW-RECIPE'); });
});
describe('heights in the result card', () => {
  const id = (n: number) => `0ef185aa-0000-4000-8000-${String(n).padStart(12, '0')}`;
  it('cell ids become numbers, in number order', () => {
    const cells = [10, 2, 1].map((n) => ({ id: id(n), cell_no: n }));
    expect(heightGrid({ [id(10)]: [1, 3], [id(1)]: [1, '2.5'], [id(2)]: [1, null] }, cells).map((x) => [x.no, x.h])).toEqual([['1', 2.5], ['2', null], ['10', 3]]);
  });
  it('an unknown id is never written out; other keys stay; nothing to show is fine', () => {
    expect(heightGrid({ [id(7)]: [1, 2], B12: [1, 2], '3': null }, null).map((x) => x.no)).toEqual(['3', 'B12', '?']); expect(heightGrid(null, undefined)).toEqual([]);
  });
});
