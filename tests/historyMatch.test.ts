import { describe, expect, it } from 'vitest';
import { fromIstInput, istInput } from '@/lib/maintenance';
import { type Cand, emptySheet, isUnsure, type BenchRow, bench, beside, type Match, type MatchCand, nextSheet, piecesText, pickSet, preview, sheetPayload, sheetProblem, sheetRow, sheetTimes, type StoryCycle } from '@/lib/runHistory';

const cells = (n: number, from = 1) => Array.from({ length: n }, (_, i) => from + i); const day = (d: number) => new Date(Date.UTC(2026, 0, 1 + d)).toISOString();
const cand = (no: string, nos: number[], same: number, line: number, s: number, e: number, o: Partial<Cand> = {}): Cand => ({ batch_id: no, batch_no: no, machine: 'PE19', run: 'JAN01-26', kodllin: true, code: null, pieces: 28, status: 'completed', same, line, cells: cells(line), by_name: false, nos, start: day(s), end: day(e), ...o });
const need = (have: number[], pieces: number, seen = pieces) => { const top = Math.max(...have); return { have, missing: Array.from({ length: top }, (_, i) => i + 1).filter((x) => !have.includes(x)), pieces, seen }; };
const got = (n: ReturnType<typeof need>, cs: Cand[]) => pickSet(n, cs).map((c) => c.batch_no).join(' ');

describe('which older batches hold the missing cycles: the cases of the factory', () => {
  it('PE19/P00338: three batches with the same 28 pieces, not the older life of the mother blocks', () => {
    expect(got(need([5], 28), [cand('P00088', [2, 3], 0, 28, 44, 53), cand('P00337', [4], 28, 28, 253, 265), cand('P00087', [1], 0, 28, 42, 44), cand('P00336', [2, 3], 28, 28, 184, 237), cand('P00321', [1], 28, 28, 178, 180, { machine: 'PE13' }), cand('P00320', [1, 2, 3, 4, 5, 6], 0, 22, 177, 297), cand('P00014', [3, 4], 0, 12, 1, 10)])).toBe('P00321 P00336 P00337');
  });
  it('PE23/P00324: cycle 2 ran in two batches that were mixed later; 3 and 6 stay for the sheet', () => {
    const a = cells(22), b = cells(12, 23); const cs = [cand('P00323', [1, 2, 4], 0, 34, 272, 295), cand('P00317', [4, 5], 34, 34, 203, 235), cand('P00080', [1, 2, 3], 0, 22, 42, 79, { cells: a }), cand('P00287', [2], 22, 22, 139, 143, { cells: a }), cand('P00220', [1], 22, 22, 115, 127, { cells: a }), cand('P00288', [1], 0, 22, 152, 158, { cells: a }), cand('P00188', [2], 12, 12, 128, 136, { cells: b })];
    expect(got(need([7], 34), cs)).toBe('P00220 P00287 P00188 P00317');
  });
  it('fewer same pieces further back: cut from them is enough when the numbers go on', () => {
    expect(got(need([5], 24), [cand('P00185', [1], 7, 24, 127, 135), cand('P00199', [2, 3, 4], 24, 24, 146, 193), cand('P00100', [1, 2, 3, 4], 0, 24, 52, 112), cand('P00303', [1], 0, 16, 218, 220)])).toBe('P00185 P00199');
    expect(got(need([6], 22), [cand('P00201', [4, 5], 22, 22, 129, 139), cand('P00102', [1], 2, 22, 54, 59), cand('P00116', [2, 3], 22, 22, 71, 92), cand('P00031', [2], 0, 12, 26, 30)])).toBe('P00102 P00116 P00201');
    expect(got(need([7], 10), [cand('P00339', [1, 2, 3, 4, 5, 6], 0, 10, 167, 222, { by_name: true }), cand('P00176', [1, 2], 0, 10, 124, 154), cand('P00347', [1, 2, 3], 0, 9, 269, 312)])).toBe('P00339');
    expect(got(need([4], 36), [cand('P00270', [1, 2, 3], 0, 36, 259, 286), cand('P00346', [1], 0, 36, 302, 307)])).toBe('P00270');
  });
  it('a batch that ran beside it is never picked, and what nobody recorded stays open', () => {
    expect(got(need([6], 36), [cand('P00355', [1, 2, 4, 5], 16, 36, 215, 299), cand('P00352', [2, 3, 4], 0, 27, 44, 148), cand('P00353', [0, 1, 3], 0, 16, 213, 294)])).toBe('P00355');
    expect(got({ have: [0, 1, 3], missing: [2], pieces: 30, seen: 25 }, [cand('P00352', [2, 3, 4], 14, 25, 44, 148), cand('P00035', [1], 5, 17, 1, 3)])).toBe('');
  });
  it('PE28/P00348: the same name is not enough when the pieces are known from elsewhere', () => {
    const cs = [cand('P1037', [1], 0, 0, 303, 303, { by_name: true, pieces: 15 }), cand('P00234', [3, 4, 5, 6, 7], 8, 8, 156, 256)]; expect(got(need([4], 8), cs)).toBe('');
    expect(got(need([4], 15, 0), cs.slice(0, 1))).toBe('P1037');   // registered again in this app: the name is all there is
    expect(got(need([4], 40, 0), cs.slice(0, 1))).toBe('');        // … but not with 15 pieces for 40
  });
  it('says it in words', () => {
    expect(piecesText({ same: 28, line: 28 }, 28)).toBe('28 of 28 the same pieces'); expect(piecesText({ same: 0, line: 10 }, 10)).toBe('10 of 10 cut from its pieces'); expect(piecesText({ same: 7, line: 24 }, 24)).toBe('24 of 24 the same or cut from them (7 the same)'); expect(piecesText({ same: 0, line: 0 }, 8)).toBe('');
  });
});

let k = 0; const cy = (no: number, s: number, e: number, h_in: number | null, h_out: number | null, o: Partial<StoryCycle> = {}): StoryCycle => ({ id: `y${++k}`, batch_id: 'x', batch_no: 'X', no, era: 'kodllin', machine: 'PE19', run: null, start: day(s), end: day(e), running: false, final: false, hours: 100, pcs: 28, h_in, h_out, w_in: null, w_out: null, chocolate: null, out: null, ...o });
const mc = (no: string, cycles: StoryCycle[], o: Partial<MatchCand> = {}): MatchCand => ({ batch_id: no, batch_no: no, machine: 'PE19', run: 'JAN01-26', kodllin: true, code: null, pieces: 28, status: 'completed', same: 28, line: 28, cells: cells(28), by_name: true, note: null, used_by: null, cycles, ...o });
const target = (cycles: StoryCycle[], o: Partial<Match> = {}): Match => ({ batch: { batch_id: 't', batch_no: 'T', machine: 'PE19', run: 'JAN01-26', kodllin: true, code: null, pieces: 28, status: 'growing', note: null, cells: 28 }, cycles, linked: [], seen: 28, cands: [], ...o });
const nm = (b: { batch_no: string | null }) => b.batch_no ?? '?'; const tones = (p: ReturnType<typeof preview>) => p.checks.map((c) => `${c.k}:${c.tone}`).join(' ');
describe('a look before linking', () => {
  const own = [cy(4, 60, 70, 2.45, 3.4)];
  it('fits: pieces, dates, heights; the sheet still has to give cycle 2', () => {
    const p = preview(target(own), [mc('A', [cy(1, 1, 10, 0.5, 1.2)]), mc('B', [cy(3, 40, 50, 1.6, 2.62)])], nm);
    expect([p.level, p.fills, p.left]).toEqual(['ok', [1, 3], [2]]); expect(tones(p)).toBe('pieces:ok dates:ok h4:ok left:info');
    expect(p.rows.map((r) => `${r.no}${r.c ? (r.from?.batch_no ?? '*') : '?'}${r.step ?? ''}`)).toEqual(['1A', '2?', '3B', '4*-0.17']);
    expect(p.checks.find((c) => c.k === 'h4')!.t).toBe('Cycle 3 ended at 2.62 mm, cycle 4 began at 2.45 mm (−0.17), as usual after facing and polish.'); expect(p.checks.at(-1)!.t).toBe('Still missing after this: cycle 2. Add it from the paper sheet.');
  });
  it('a start higher than the end before, or far lower, wants a look', () => {
    expect(tones(preview(target(own), [mc('B', [cy(3, 40, 50, 1.2, 2.0)])], nm))).toContain('h4:look'); expect(tones(preview(target(own), [mc('B', [cy(3, 40, 50, 1.2, 3.9)])], nm))).toContain('h4:look');
    expect(preview(target(own), [mc('B', [cy(3, 40, 50, 1.2, 2.3)])], nm).checks.find((c) => c.k === 'h4')!.tone).toBe('ok');   // +0.15 is a measuring difference
  });
  it('wrong ones are said plainly: no piece in common, a number twice, dates that run backwards, nothing filled', () => {
    expect(preview(target(own), [mc('B', [cy(3, 40, 50, 1.2, 2.6)], { same: 0, line: 0, cells: [] })], nm)).toMatchObject({ level: 'bad' });
    const twice = preview(target(own), [mc('B', [cy(3, 40, 50, 1.2, 2.6), cy(4, 51, 58, 2.6, 3)])], nm); expect(twice.level).toBe('bad'); expect(twice.checks.find((c) => c.k === 'no4')!.t).toBe('Cycle 4 stands in B and in this batch.');
    expect(tones(preview(target(own), [mc('A', [cy(1, 45, 48, 1, 1.2)]), mc('B', [cy(3, 40, 50, 1.6, 2.62)])], nm))).toContain('d3:bad'); expect(tones(preview(target(own), [mc('B', [cy(3, 55, 62, 1.6, 2.62)])], nm))).toContain('d4:look');
    expect(tones(preview(target([...own, cy(1, 1, 2, 1, 2), cy(2, 3, 4, 1, 2), cy(3, 5, 6, 1, 2)]), [mc('Z', [cy(5, 1, 2, 1, 2)])], nm))).toContain('fills:bad');
  });
  it('pieces registered again in this app cannot be compared; that is no error', () => {
    const p = preview(target(own, { seen: 0 }), [mc('B', [cy(1, 1, 5, 0.4, 1), cy(2, 10, 20, 1, 1.6), cy(3, 40, 50, 1.6, 2.6)], { same: 0, line: 0, cells: [] })], nm); expect([p.level, p.left]).toEqual(['look', []]); expect(p.checks[0].t).toMatch(/cannot be compared/);
  });
  it('two batches mixed later may share a number', () => {
    const p = preview(target(own), [mc('A', [cy(3, 40, 50, 1.6, 2.6)], { cells: cells(16), same: 16, line: 16 }), mc('B', [cy(3, 41, 52, 1.6, 2.5)], { cells: cells(12, 17), same: 12, line: 12 })], nm);
    expect(p.level).toBe('ok'); expect(p.checks.find((c) => c.k === 'no3')).toMatchObject({ tone: 'info' }); expect(p.rows.filter((r) => r.twin)).toHaveLength(2);
  });
  it('heavier than before with the same pieces, or linked elsewhere: look', () => {
    expect(tones(preview(target([cy(2, 60, 70, 1.5, 3, { w_in: 90 })]), [mc('A', [cy(1, 1, 9, 0.4, 1.5, { w_out: 70 })], { used_by: 'P1080' })], nm))).toMatch(/w2:look u\S+:look/);
  });
  it('cycle 0 is a cycle, not a hole', () => { const p = preview(target([cy(0, 1, 2, 0.3, 0.4), cy(1, 5, 9, 0.4, 1), cy(3, 40, 50, 1, 2)]), [], nm); expect([p.rows.map((r) => r.no), p.left]).toEqual([[0, 1, 2, 3], [2]]); });
});

describe('a day without a time', () => {
  const now = Date.parse('2026-12-24T00:00:00Z'); const around = [{ no: 2, start: '2026-11-01T00:00:00Z', end: '2026-11-08T14:00:00Z' }, { no: 4, start: '2026-11-20T03:00:00Z', end: null }]; const r = (start: string, end = '') => emptySheet(3, { start, end });
  const ist = (x: string | null) => x && istInput(x);
  it('counts as noon, and makes room for the cycles beside it on the same day', () => {
    const t = (a: string, b = '') => { const x = sheetTimes(r(a, b), around, fromIstInput, now); return [ist(x.s), ist(x.e)]; };
    expect(t('2026-11-10', '2026-11-17')).toEqual(['2026-11-10T12:00', '2026-11-17T12:00']); expect(t('2026-11-08')[0]).toBe('2026-11-08T19:31');   // cycle 2 ended at 19:30 that day
    expect(t('2026-11-18', '2026-11-20')[1]).toBe('2026-11-20T08:29');   // cycle 4 began at 8:30
    expect(t('2026-11-10', '2026-11-10')).toEqual(['2026-11-10T12:00', '2026-11-10T12:01']); expect(t('2026-11-10T09:15')[0]).toBe('2026-11-10T09:15'); expect(t('')).toEqual([null, null]);
  });
  it('fits then, and a wrong day is still refused', () => {
    expect(sheetProblem(r('2026-11-08', '2026-11-20'), around, fromIstInput, now)).toBeNull(); expect(sheetProblem(r('2026-11-07'), around, fromIstInput, now)).toMatch(/cycle 2 ran from/); expect(sheetProblem(r('2026-11-10', '2026-11-21'), around, fromIstInput, now)).toMatch(/cycle 4 ran from/);
    expect(sheetProblem(emptySheet(5, { start: '2026-12-24' }), around, fromIstInput, now)).toBeNull(); expect(sheetProblem(emptySheet(5, { start: '2026-12-25' }), around, fromIstInput, now)).toMatch(/future/);
  });
  it('is sent as a day and comes back as a day; hours are only worked out from two times', () => {
    expect(sheetPayload(r('2026-11-10', '2026-11-17T20:00'), fromIstInput, around, now)).toMatchObject({ start_at: '2026-11-10T06:30:00.000Z', start_day: true, end_at: '2026-11-17T14:30:00.000Z', end_day: false, hours: null });
    expect(sheetRow(cy(3, 0, 1, null, null, { start: '2026-11-10T06:30:00Z', start_day: true, end: '2026-11-17T14:30:00Z' }), istInput)).toMatchObject({ start: '2026-11-10', end: '2026-11-17T20:00' });
    expect(nextSheet(emptySheet(3, { start: '2026-11-10T08:00', hours: '180' }), { end: '2026-11-17' })).toEqual({ end: '2026-11-17', hours: '' }); expect(nextSheet(emptySheet(3, { start: '2026-11-10' }), { end: '2026-11-17T20:00' })).toEqual({ end: '2026-11-17T20:00' });
  });
  it('the cycles beside a hole', () => { const b = beside(3, [cy(5, 1, 2, 1, 1), cy(1, 1, 2, 1, 1), cy(2, 1, 2, 1, 1)]); expect([b.before?.no, b.after?.no]).toEqual([2, 5]); expect(beside(1, [cy(2, 1, 2, 1, 1)]).before).toBeNull(); });
});

describe('workbench rows (0174)', () => {
  const row = (o: Partial<BenchRow>) => ({ batch_id: 'b', batch_no: 'P1', machine: 'PE01', now: null, run: 'NOV01-26', code: null, live: true, late: true, missing: [], links: [], next: [], sheet: [], start: '2026-11-10T20:00:00Z', tab: 'linked', ...o }) as BenchRow;
  it('old stock nobody checked stands apart; put away by hand leaves the counter', () => {
    const rows = [row({ missing: [1], tab: 'todo' }), row({ missing: [1], tab: 'archived', archive: { reason: 'Test batch', at: '', by: null } }), row({ late: false, unsure: true }), row({ late: false, tab: 'open' })]; const b = bench(rows);
    expect([b.total, b.missing, b.unsure.length, b.by.linked.length, b.by.open.length, b.by.archived.length]).toEqual([1, 1, 1, 0, 1, 1]); expect(isUnsure(row({ unsure: true, links: [{} as never] }))).toBe(false);
  });
  it('a batch found by the server (a piece number) shows, also through its link', () => { const rows = [row({ batch_id: 'a' }), row({ batch_id: 'c', links: [{ batch_id: 'k', batch_no: 'K' } as never] })]; expect(bench(rows, { q: 'B22095', ids: ['a', 'k'] }).by.linked.map((r) => r.batch_id)).toEqual(['a', 'c']); });
});
