import { describe, expect, it } from 'vitest';
import { type Machine, machineStatus, machineStatusLabel } from '../src/lib/floor';

type C = NonNullable<Machine['cycle']>;
const cyc = (over: Partial<C> = {}) => ({ id: 'c1', cycle_no: 1, start_at: '2026-12-20T00:00:00Z', shutdown_at: null, ...over }) as unknown as C;
const m = (state: Machine['state'], cycle: Machine['cycle'] = null) => ({ state, cycle });

describe('machineStatus: one status for board, tile, machine page, dashboard, maintenance (audit P1-6)', () => {
  it('down wins, even with a cycle', () => { expect(machineStatus(m('down'))).toBe('down'); expect(machineStatus(m('down', cyc()))).toBe('down'); });
  it('operational + open cycle → running', () => { expect(machineStatus(m('operational', cyc()))).toBe('running'); expect(machineStatusLabel(m('operational', cyc()))).toBe('Running'); });
  it('operational + shut-down cycle → shut (not running)', () => {
    const x = m('operational', cyc({ shutdown_at: '2026-12-21T01:00:00Z' }));
    expect(machineStatus(x)).toBe('shut'); expect(machineStatusLabel(x)).toBe('Shut down · result due');
  });
  it('operational with no cycle → available', () => { expect(machineStatus(m('operational'))).toBe('available'); expect(machineStatusLabel(m('operational'))).toBe('Available'); });
  it('prep / cleaning / ready / loaded → idle, keeping their own words', () => {
    for (const s of ['prep_needed', 'cleaning', 'available', 'loaded'] as const) expect(machineStatus(m(s))).toBe('idle');
    expect(machineStatusLabel(m('cleaning'))).toBe('Cleaning'); expect(machineStatusLabel(m('loaded'))).toBe('Loaded');
  });
  it('board headline counts running only', () => {
    const list = [m('operational', cyc()), m('operational', cyc({ shutdown_at: '2026-12-21T01:00:00Z' })), m('operational'), m('down'), m('cleaning')];
    expect(list.filter((x) => machineStatus(x) === 'running').length).toBe(1);
  });
});
