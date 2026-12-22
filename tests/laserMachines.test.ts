import { describe, expect, it } from 'vitest';
import type { OutboxItem } from '../src/lib/db';
import { refusedText } from '../src/lib/floor';
import { allInVault, jobsOnMachine, type Laser, type LaserInput, type LaserJob, machineDelta, machineLabel, projectLaser, returnerOf } from '../src/lib/laser';
import { askWays, otherText, receiveGroups, receivePlan, wayText } from '../src/lib/laserPath';

const inp = (id: string, piece_type: 'block' | 'chocolate', o: Partial<LaserInput> = {}): LaserInput => ({ id, piece_type, piece_id: `p${id}`, piece_no: id, code: id, status: 'pending', weight: 10, length: 10, width: 10, height: 4, has_seed: false, seed: null, batch_no: null, cells: null, ...o });
const job = (id: string, o: Partial<LaserJob> = {}): LaserJob => ({ id, job_no: `LJ/${id}`, operation: 'facing', status: 'issued', issued_at: '2026-12-22T00:00:00Z', to: 'Day', outside: false, challan_no: null, input_weight: 10, inputs: [inp(`${id}a`, 'block')], processes: ['Slice'], ...o });
const m = (id: string, code: string) => ({ id, code, name: code === 'L02' ? 'Two' : 'Five', caps: {}, note: null });
const base = (o: Partial<Laser> = {}): Laser => ({ server_time: '', pending: [job('1'), job('2')], operators: [{ id: 'd', name: 'Day' }, { id: 'n', name: 'Night' }], parties: [], chocolates: [], locations: [], alert_hours: 24, bands: [], colors: [], stress: [], machines: [m('m2', 'L02'), m('m5', 'L05')], ...o });
const item = (kind: string, payload: Record<string, unknown>): OutboxItem => ({ client_id: kind, kind, payload, device_time: new Date(0).toISOString(), person_session_id: 'ps', status: 'sent', attempts: 0, created_at: 0 });

describe('receive: one main way per piece', () => {
  it('a block issued for Slice or Seed Remove is cut, never quick (LJ/0037)', () => {
    for (const processes of [['Slice'], ['Seed Remove'], ['Same Ht Facing', 'Slice'], ['Side DLC', 'Seed Remove']])
      expect(receivePlan({ processes }, { piece_type: 'block' })).toEqual({ main: 'cut', other: 'table' });
    const g = receiveGroups({ processes: ['Slice'] }, ['1', '2', '3', '4', '5'].map((x) => inp(x, 'block')));
    expect(g).toHaveLength(1); expect(g[0]).toMatchObject({ main: 'cut' }); expect(g[0].pieces).toHaveLength(5);
    expect(otherText('cut', 'table')).toBe('Not cut? Came back as it was');
  });
  it('a chocolate: separated when Separate was asked for, else quick', () => {
    expect(receivePlan({ processes: ['Separate', 'Side DLC', 'Same Ht Facing'] }, { piece_type: 'chocolate' })).toEqual({ main: 'separate', other: 'table' });
    for (const p of ['Same Ht Facing', 'Side DLC', 'Slice']) expect(receivePlan({ processes: [p] }, { piece_type: 'chocolate' })).toEqual({ main: 'quick', other: 'separate' });
  });
  it('one faced block is quick, several are one table; a chocolate in the lot does not count', () => {
    expect(receiveGroups({ processes: ['Side DLC'] }, [inp('1', 'block')]).map((g) => g.main)).toEqual(['quick']);
    expect(receiveGroups({ processes: ['Side DLC'] }, [inp('1', 'block'), inp('2', 'block')]).map((g) => g.main)).toEqual(['table']);
    expect(receiveGroups({ processes: ['Side DLC'] }, [inp('c', 'chocolate'), inp('1', 'block')]).map((g) => [g.main, g.pieces.length])).toEqual([['quick', 1], ['quick', 1]]);
  });
  it('no process noted (old lots): the person says what came back', () => {
    expect(receivePlan({ processes: null }, { piece_type: 'block' }).main).toBe('ask'); expect(receivePlan({ processes: [] }, { piece_type: 'chocolate' }).main).toBe('ask');
    expect(askWays({ piece_type: 'block' })).toEqual(['quick', 'cut']); expect(askWays({ piece_type: 'chocolate' })).toEqual(['separate', 'quick']);
  });
  it('the card says what to enter; no seed attached means nothing to remove', () => {
    const t = (processes: string[], has_seed: boolean | null) => wayText('cut', { processes }, { piece_type: 'block', has_seed }).title;
    expect(t(['Slice'], true)).toBe('Enter slices'); expect(t(['Seed Remove'], true)).toBe('Enter removed seed');
    expect(t(['Slice', 'Seed Remove'], true)).toBe('Enter slices / removed seed'); expect(t(['Slice', 'Seed Remove'], false)).toBe('Enter slices');
  });
});

describe('machines of a lot', () => {
  it('only the changes are sent', () => { expect(machineDelta(['a', 'b'], ['b', 'c'])).toEqual({ add: ['c'], remove: ['a'] }); expect(machineDelta(['a'], ['a'])).toEqual({ add: [], remove: [] }); });
  it('label: name for one, codes for several', () => { expect(machineLabel([m('m2', 'L02')])).toBe('L02 Two'); expect(machineLabel([m('m2', 'L02'), m('m5', 'L05')])).toBe('L02 + L05'); expect(machineLabel([])).toBeNull(); });
  it('a saved change shows at once and keeps what another phone put on; twice changes nothing', () => {
    const it1 = item('laser.machines', { job_id: '1', add: ['m2'], remove: [] });
    const l = projectLaser(base({ job_machines: { 1: [m('m5', 'L05')] } }), [it1, it1]);
    expect(l.job_machines?.['1'].map((x) => x.code)).toEqual(['L02', 'L05']);
    expect(projectLaser(l, [item('laser.machines', { job_id: '1', add: [], remove: ['m5'] })]).job_machines?.['1'].map((x) => x.code)).toEqual(['L02']);
  });
  it('one machine may hold two lots; outside lots are never on ours', () => {
    const l = base({ pending: [job('1'), job('2'), job('3', { outside: true })], job_machines: { 1: [m('m2', 'L02')], 2: [m('m2', 'L02')], 3: [m('m2', 'L02')] } });
    expect(jobsOnMachine(l, 'm2').map((j) => j.id)).toEqual(['1', '2']); expect(jobsOnMachine(l, 'm5')).toEqual([]);
  });
  it('returned by: who accepted it, or the named person when an admin accepted', () => {
    expect(returnerOf(base({ accepted: { 1: { by: 'Night', at: null } } }), job('1'))).toBe('Night');
    expect(returnerOf(base({ accepted: { 1: { by: 'The Admin', at: null } } }), job('1'))).toBe('Day'); expect(returnerOf(base(), job('1'))).toBe('Day');
  });
  it('all in the vault only when every open piece is', () => {
    const j = job('1', { inputs: [inp('a', 'block'), inp('b', 'block'), inp('c', 'block', { status: 'received' })] });
    expect(allInVault(base({ vault: { 1: { pending: 0, in_vault: 1 } } }), j)).toBe(false); expect(allInVault(base({ vault: { 1: { pending: 0, in_vault: 2 } } }), j)).toBe(true); expect(allInVault(base(), j)).toBe(false);
  });
  it('a quick receive takes the piece off the list at once', () => { expect(projectLaser(base(), [item('laser.output', { job_id: '1', input_id: '1a' })]).pending.map((j) => j.id)).toEqual(['2']); });
  it('refusals are said in plain words', () => { expect(refusedText('NOT_ACCEPTED_YET (accept the lot first, then choose its machines)')).toBe('Accept the lot first, then choose its machines.'); });
});
