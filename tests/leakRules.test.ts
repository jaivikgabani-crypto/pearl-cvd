// Leak-test pass / fail (owner 28-12-2026): mTorr/min, the 0.70 / 1.00 bands, the 3-lap timing rules, and the Admin / Owner alert.
import { describe, expect, it } from 'vitest';
import { alertSummary, reactorAlerts } from '../src/lib/command';
import type { Machine } from '../src/lib/floor';
import { band, describeSaved, fromTorrMin, judgeLaps, judgeTimed, lapProblems, leakFailure, mtorrRate, noteText, rateU } from '../src/lib/leakRules';
import { prepOf } from '../src/lib/prepFlow';
import { ackFor } from '../src/lib/saved';

// a 30-minute Timed Δ test at this many mTorr/min
const timed = (m: number) => judgeTimed(0.01, 0.01 + (m * 30) / 1000, 1800)!;

describe('unit', () => {
  it('shows Torr/min × 1000', () => {
    expect(fromTorrMin(0.0002)).toBe('0.20 mTorr/min'); expect(rateU(mtorrRate(0.006, 1800))).toBe('0.20 mTorr/min');
    expect(fromTorrMin(null)).toBe('—'); expect(noteText('Timed Δ · 30 min · 0.0002 Torr/min')).toBe('Timed Δ · 30 min · 0.20 mTorr/min');
  });
});

describe('Timed Δ thresholds', () => {
  it.each([[0.69, 'pass', 'pass'], [0.7, 'high', 'fail'], [0.9, 'high', 'fail'], [0.99, 'high', 'fail'], [1, 'over', 'fail'], [2.5, 'over', 'fail']])('%s mTorr/min → %s', (rate, b, result) => {
    expect(timed(rate as number)).toMatchObject({ rate, band: b, result });
  });
  it('says why', () => {
    expect(timed(0.7).headline).toBe('Leak rate is high — failed'); expect(timed(1).headline).toBe('Leak rate over limit — failed'); expect(timed(0.69).headline).toBeNull();
  });
  it('is judged on the 2 decimals shown', () => { expect(band(0.69)).toBe('pass'); expect(timed(0.694).result).toBe('pass'); expect(timed(0.696)).toMatchObject({ rate: 0.7, result: 'fail' }); });
  it('no rise passes; a fall is a typing mistake; a manual Fail stands', () => {
    expect(judgeTimed(0.01, 0.01, 1800)).toMatchObject({ rate: 0, result: 'pass' }); expect(judgeTimed(0.01, 0.009, 1800)).toBeNull();
    expect(judgeTimed(0.01, 0.011, 1800, true)).toMatchObject({ result: 'fail', reason: 'marked failed by the operator' });
  });
});

describe('3-lap timing rules', () => {
  it('lap 1: 149 s fails, 150 s passes', () => {
    expect(judgeLaps([149])).toMatchObject({ result: 'fail', lapRule: true }); expect(judgeLaps([150])).toBeNull();   // still running
    expect(lapProblems([149])).toEqual(['under 2:30']); expect(lapProblems([150])).toEqual([null]);
  });
  it('lap 2 must be longer than lap 1', () => {
    expect(judgeLaps([160, 159])?.result).toBe('fail'); expect(judgeLaps([160, 160])?.result).toBe('fail'); expect(judgeLaps([160, 160.1])).toBeNull();
    expect(lapProblems([160, 160])[1]).toBe('not longer than lap 1');
  });
  it('lap 3 must be longer than lap 2', () => {
    expect(judgeLaps([150, 170, 170])?.result).toBe('fail'); expect(judgeLaps([150, 170, 165])?.result).toBe('fail');
    expect(judgeLaps([150, 170, 171])).toMatchObject({ result: 'pass', lapRule: false, rate: 0.37 });
  });
  it('the reason names the lap times', () => { expect(judgeLaps([160, 150])?.reason).toBe('lap time rule: L1 2:40 · L2 2:30 not longer than lap 1'); });
  it('the overall rate counts too', () => { expect(judgeLaps([60])).toMatchObject({ rate: 1, band: 'over', result: 'fail' }); expect(judgeLaps([80, 90, 100])?.rate).toBe(0.67); });
  it('Fail early', () => { expect(judgeLaps([], true)).toMatchObject({ result: 'fail', rate: null }); expect(judgeLaps([])).toBeNull(); });
});

const at = (min: number) => new Date(Date.UTC(2026, 11, 28, 4, min)).toISOString();
const row = (min: number, result: 'pass' | 'fail', phase: 'pre' | 'post' = 'pre') => ({ id: `t${min}`, phase, result, start_torr: 0.01, end_torr: result === 'fail' ? 0.0358 : 0.011, laps: [] as number[], total_s: 1800, at: at(min), by: 'Asha' });

describe('after a failed test', () => {
  const st = (stage: string, min: number, result: 'done' | 'pass' = 'done') => ({ id: `${stage}${min}`, stage, result, at: at(min), by: 'Asha', data: {} });
  const cond = [st('chamber_load', 0), st('condition_check', 5, 'pass')];
  it('the floor carries on to O₂ and the start, saying it failed', () => {
    expect(prepOf(cond, [row(10, 'fail')])).toMatchObject({ rail: 3, label: 'O₂ 0/2 · Leak rate failed' });
    expect(prepOf([...cond, st('o2_treatment', 20), st('o2_treatment', 30)], [row(10, 'fail')])).toMatchObject({ rail: 4, label: 'Ready to start · Leak rate failed', next: 'Start methane' });
  });
  it('a later pass clears it and keeps the O₂ rounds signed before it', () => {
    expect(prepOf([...cond, st('o2_treatment', 20)], [row(10, 'fail'), row(40, 'pass')])).toMatchObject({ rail: 3, label: 'O₂ 1/2' });
    expect(leakFailure([row(10, 'fail'), row(40, 'pass')], 'pre')).toBeNull();
  });
  it('history is not re-judged: a saved pass stays a pass', () => {
    expect(describeSaved({ result: 'pass', start_torr: 0.01, end_torr: 0.04, total_s: 1800 })).toEqual({ failed: false, rate: 1, reason: null });
  });
});

describe('Admin / Owner alert', () => {
  const now = Date.parse(at(60));
  const machine = (o: Partial<Machine>) => ({ id: 'm1', code: 'PE07', state: 'loaded', since: at(0), cycle: null, prep: null, ...o }) as Machine;
  it('machine, phase, rate, reason, signer and time, from the server answer', () => {
    const [a] = reactorAlerts([machine({})], now, { leaks: [{ ...row(10, 'fail'), machine: 'PE07' }] });
    expect(a).toMatchObject({ level: 'red', kind: 'leak', title: 'PE07 Leak rate failed · Pre-leak', href: '/machine?code=PE07' });
    expect(a.sub).toContain('0.86 mTorr/min · high (0.70–0.99) · Asha · 28 Dec');
    expect(alertSummary([a], 'red').parts).toBe('1 leak fail');
  });
  it('without it, from the tests on the floor snapshot, also on a machine that is down', () => {
    const ms = [machine({ state: 'down', prep: { stages: [], leak_tests: [row(10, 'fail')] } })];
    expect(reactorAlerts(ms, now, { leaks: null }).map((a) => a.title)).toEqual(['PE07 Leak rate failed · Pre-leak', 'PE07 down']);
  });
  it('the operator card', () => {
    expect(ackFor('leak.test', { phase: 'pre', result: 'fail', rate_mtorr: 0.86, reason: 'high (0.70–0.99)' })).toMatchObject({ title: 'Leak rate failed', sub: 'Pre-leak · 0.86 mTorr/min · high (0.70–0.99)', keep: true });
    expect(ackFor('leak.test', { phase: 'post', result: 'pass', rate_mtorr: 0.2 })).toMatchObject({ title: 'Post-leak PASS', sub: '0.20 mTorr/min' });
  });
});
