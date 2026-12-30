import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { countdown, dueText, type Handover, handoverOf, handoverSummary, nextAt, okTags, obsText, planGap, planLabel, planPayload, plansText, seenLine, tagChips, toggleTag, unreadFor } from '../src/lib/shiftHandover';
import { isOkay } from '../src/lib/runFeed';

const T = Date.parse('2026-12-24T16:00:00Z');   // 21:30 IST, Night shift since 20:00
const iso = (h: number) => new Date(T + h * 3_600_000).toISOString();
const m = (h: Partial<Handover> | null, x: object = {}) => ({ code: 'PE01', state: 'operational', cycle: {}, handover: h && { plans: [], note: null, report: null, seen: [], ...h }, ...x });
const note = (h: number, by_id = 'ravi', text = 'Grit · Uneven growth') => ({ id: 'n', at: iso(h), text, tags: null, by: 'Ravi Patel', by_id });

describe('observations', () => {
  it('Okay is one tap and hands nothing over', () => {
    expect(obsText(okTags())).toBe('Okay'); expect(isOkay(obsText(okTags()))).toBe(true); expect(isOkay(obsText(['plasma_ok', 'pieces_ok']))).toBe(true); expect(obsText([])).toBeNull();
    expect(isOkay(obsText(okTags(), 'check the gate valve'))).toBe(false);
  });
  it('Grit and Inclusion are ticks of their own; a clean tick and a defect tick exclude each other', () => {
    expect(obsText(['grit', 'inclusion', 'plasma_dim'])).toBe('Inclusion · Grit · Plasma dim'); expect(isOkay('Grit')).toBe(false);
    expect(toggleTag(okTags(), 'crack').sort()).toEqual(['crack', 'gas_ok', 'plasma_ok']); expect(toggleTag(['crack', 'dots'], 'pieces_ok')).toEqual(['pieces_ok']); expect(toggleTag(['crack'], 'dots')).toEqual(['crack', 'dots']);
    expect(tagChips(['pieces_ok', 'crack'])).toEqual([{ label: 'Crack seen', n: null, serious: true }]); expect(tagChips(null)).toBeNull();
  });
  it('the database uses the same words for "all okay"', () => {
    const sql = readFileSync('supabase/migrations/0167_plans_handover.sql', 'utf8'); const js = readFileSync('src/lib/runFeed.ts', 'utf8');
    const words = (s: string) => /\^\(ok\(ay\)\?.*?\)\[\.! \]\*\$/.exec(s)![0]; expect(words(sql)).toBe(words(js));
  });
});

describe('plans', () => {
  it('a shut-down time: today, another day, the countdown', () => {
    expect(dueText(iso(1), T)).toBe('22:30'); expect(dueText(iso(12), T)).toBe('25 Dec, 09:30'); expect(nextAt('22:00', T)).toBe('2026-12-24T16:30:00.000Z'); expect(nextAt('08:00', T)).toBe('2026-12-25T02:30:00.000Z');
    expect(countdown(iso(2.5), T)).toEqual({ t: 'in 2:30 h', tone: 'sky' }); expect(countdown(iso(0.5), T).tone).toBe('amber'); expect(countdown(iso(-1), T)).toEqual({ t: '1:00 h late', tone: 'red' }); expect(countdown(iso(0), T).t).toBe('now');
  });
  it('says each plan in words; pieces follow their number of today', () => {
    expect(planLabel({ id: '1', kind: 'param', data: { param: 'power', to: 3200 } }, T)).toBe('Power → 3200 W'); expect(planLabel({ id: '1', kind: 'check', data: { what: ['Call Shift Incharge'] } }, T)).toBe('Call Shift Incharge');
    const w = { id: '1', kind: 'watch' as const, data: { what: ['Dots'], cells: [3], cell_ids: ['a'] } }; expect(planLabel(w, T)).toBe('Watch dots · piece 3'); expect(planLabel(w, T, new Map([['a', 9]]))).toBe('Watch dots · piece 9');
  });
  it('what is missing, and what older phones read', () => {
    expect(planGap([{ id: '1', kind: 'shut' }], T)).toMatch(/When/); expect(planGap([{ id: '1', kind: 'param', data: { param: 'power' } }], T)).toMatch(/to what/); expect(planGap([], T)).toBeNull(); expect(planGap([{ id: '1', kind: 'shut', due_at: iso(-1) }], T)).toMatch(/passed/);
    expect(planPayload({ items: [], close: { x: 'done' } }, T)).toEqual({ plan: 'continue', plan_hours: null, plans: [], plans_close: [{ id: 'x', how: 'done' }] });
    expect(planPayload({ items: [{ id: '1', kind: 'watch', data: {} }, { id: '2', kind: 'shut', due_at: iso(4) }], close: {} }, T)).toMatchObject({ plan: 'shut_after', plan_hours: 4 });
    expect(planPayload({ items: [{ id: '2', kind: 'shut', due_at: iso(0) }], close: {} }, T)).toMatchObject({ plan: 'shut_now', plan_hours: null });
    expect(plansText({ plan: 'change_param', plans: [{ id: '1', kind: 'param', data: { param: 'h2', to: 500 } }] })).toBe('H2 → 500 sccm'); expect(plansText({ plan: 'continue' })).toBe('Continue running');
  });
});

describe('the handover', () => {
  it('okay readings and an empty machine are never unread', () => {
    for (const h of [null, {}, { note: note(-1, 'ravi', 'Okay') }]) expect(handoverOf(m(h), T).open).toBe(false);
    expect(handoverOf(m({ note: note(-1) }, { cycle: { shutdown_at: iso(-0.5) } }), T).items).toHaveLength(0);
  });
  it('is unread for everybody but the writer until somebody else of this shift has seen it', () => {
    const h = handoverOf(m({ note: note(-3) }), T); expect(h.open).toBe(true); expect(unreadFor(h, 'ravi')).toBe(false); expect(unreadFor(h, 'mahesh')).toBe(true); expect(seenLine(h)).toBe('Not yet seen by the Night shift');
    const seen = (at: number, by_id = 'mahesh') => handoverOf(m({ note: note(-3), seen: [{ at: iso(at), by: 'Mahesh Rana', by_id }] }), T);
    expect(seen(-2).open).toBe(true);        // 19:30: the shift before
    expect(seen(-1).open).toBe(false); expect(seenLine(seen(-1))).toBe('Seen by Mahesh · Night 20:30'); expect(seen(-1, 'ravi').open).toBe(true);   // its own writer does not count
  });
  it('an observation is handed over once: two shifts later only plans are left', () => {
    const plan = { id: 'p', kind: 'shut' as const, due_at: iso(2), at: iso(-40), by: 'Ravi Patel', by_id: 'ravi' }; const h = handoverOf(m({ note: note(-14), plans: [plan] }), T);
    expect(h.items.map((i) => i.kind)).toEqual(['plan']); expect(h.open).toBe(true);
  });
  it('counts the board', () => {
    const plan = (h: number) => ({ id: `p${h}`, kind: 'shut' as const, due_at: iso(h), at: iso(-1), by: 'Ravi', by_id: 'ravi' });
    const s = handoverSummary([{ ...m({ plans: [plan(5)] }), code: 'PE01' }, { ...m({ plans: [plan(2)] }), code: 'PE02' }, { ...m({ note: note(-1) }), code: 'PE03' }, { ...m(null), code: 'PE04' }], T, 'mahesh');
    expect(s).toMatchObject({ shift: 'night', unread: ['PE01', 'PE02', 'PE03'], plans: ['PE01', 'PE02'], seenBad: ['PE03'], next: { code: 'PE02' }, shutThisShift: 2 });
  });
});
