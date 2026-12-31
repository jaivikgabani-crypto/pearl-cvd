// The audit of 25-12-2026: one test for each rule it changed on the phone (the server side: supabase/tests/audit_fixes_test.sql).
import { describe, expect, it, vi } from 'vitest';
import { fixLabel, fixText, fixTone, groupOf } from '../src/lib/adminFix';
import { contMatches, contSort } from '../src/lib/continuePick';
import { type Batch, formerList, refusedText } from '../src/lib/floor';
import { holderMm, placeCells } from '../src/lib/layout';
import { mayEditJob, mayOpenJob, workText } from '../src/lib/openJob';
import { type PacketInfo, packetFree, packetText, type PItem } from '../src/lib/packets';
import { triesText } from '../src/lib/pin';
import { batchCode, chocolateCode } from '../src/lib/peCode';
import { parseTarget, seedStartText, srText, targetText, umToMm } from '../src/lib/seedHeight';

describe('target seed height (Seed Remove)', () => {
  it('takes µm or mm and gives µm', () => {
    for (const [t, um] of [['500', 500], ['600 µm', 600], ['550um', 550], ['0.5', 500], ['0,60 mm', 600], [' 0.65 ', 650], ['1.2 mm', 1200], ['50', 50]] as const) expect(parseTarget(t), t).toBe(um);
  });
  it('refuses nonsense: nothing, a word, 0, too thin, too thick', () => { for (const t of ['', null, undefined, 'abc', '0', '20', '0.02', '9000', '-5', '5 0']) expect(parseTarget(t), String(t)).toBeNull(); });
  it('is written in both units, short on the label', () => {
    expect(umToMm(500)).toBe('0.50 mm'); expect(umToMm(1125)).toBe('1.125 mm'); expect(targetText(600)).toBe('600 µm (0.60 mm)'); expect(srText(500)).toBe('SR 500 µm'); expect(srText(null)).toBeNull();
    expect(workText(['Separate', 'Seed Remove'], 500)).toBe('Separate + Seed Remove · SR 500 µm'); expect(workText([], null)).toBe('Laser work');
  });
  it('the seed itself: mm and µm, or that cycle 1 is not linked', () => { expect(seedStartText({ mm: 0.7, um: 700 })).toBe('0.70 mm · 700 µm'); expect(seedStartText(null)).toBe('C1 not linked'); });
});

describe('holder Ø', () => {
  it('counts only when it is wider than a piece and at most 200 mm (PE04 had none, P1153 had 5 mm)', () => {
    expect(holderMm(77, 10)).toBe(77); for (const d of [null, undefined, 0, 5, 10, 201]) expect(holderMm(d, 10), String(d)).toBeNull();
  });
  it('a layout with an impossible Ø is drawn as "not known", never as a 5 mm circle', () => {
    const cells = [1, 2].map((n) => ({ row: 1, col: n, x: null, y: null })) as unknown as Parameters<typeof placeCells>[0];
    for (const d of [null, 0, 5]) { const p = placeCells(cells, { seed_size: 10, holder_size: d }); expect(p.known, String(d)).toBe(false); expect(p.D).toBeGreaterThan(20); }
    const ok = placeCells(cells, { seed_size: 10, holder_size: 77 }); expect(ok.known).toBe(true); expect(ok.D).toBe(77);
  });
});

describe('batch pickers', () => {
  const b = (no: string, end: string | null) => ({ id: no, batch_no: no, cells: [], last_cycle: end ? { cycle_no: 1, end_at: end } : null }) as unknown as Batch;
  it('new batches without a cycle stand on top, newest made first, then the newest-ended', () => {
    expect(contSort([b('P1100', '2026-12-01T00:00:00Z'), b('P1156', null), b('P1120', '2026-12-20T00:00:00Z'), b('P1157', null)]).map((x) => x.batch_no)).toEqual(['P1157', 'P1156', 'P1120', 'P1100']);
  });
  it('earlier numbers are plain texts on an imported batch: no "undefined"', () => {
    expect(formerList(['PE26/NOV01-26'])).toEqual([{ no: 'PE26/NOV01-26' }]); expect(formerList([{ no: 'P1', from_cycle: 1, to_cycle: 2 }])[0].to_cycle).toBe(2); expect(formerList(null)).toEqual([]);
    const old = { ...b('P1133', null), former_nos: ['PE26/OCT91-26'] } as unknown as Batch; expect(contMatches(old, 'OCT91')).toBe(true); expect(contMatches(old, 'undefined')).toBe(false);
  });
});

describe('an open job', () => {
  it('opens for its own station and the lab, never for the other station', () => {
    const all = () => true; expect(mayOpenJob({ dept: 'laser' }, 'laser', all)).toBe(true); expect(mayOpenJob({ dept: 'laser' }, 'polish', all)).toBe(false);
    expect(mayOpenJob({ dept: 'polish' }, 'laser', all)).toBe(false); expect(mayOpenJob({ dept: 'polish' }, 'polish', all)).toBe(true); expect(mayOpenJob({ dept: 'laser' }, 'operator', () => false)).toBe(false);
  });
  it('is corrected by an Admin, not by the owner or a Shift Incharge', () => { expect(mayEditJob('admin', false)).toBe(true); expect(mayEditJob('admin', true)).toBe(false); expect(mayEditJob('supervisor', false)).toBe(false); expect(mayEditJob(null, false)).toBe(false); });
  it('stands in the corrections list as what it is, with only what changed', () => {
    expect(fixLabel('laser_entry', 'job_details')).toBe('Laser job corrected'); expect(fixLabel('polish_entry', 'job_details')).toBe('Polish job corrected');
    expect(groupOf('laser_entry', 'job_details')).toBe('pieces'); expect(fixTone('laser_entry', 'job_details')).toBe('blue'); expect(groupOf('laser_entry')).not.toBe('pieces');
    const t = fixText({ kind: 'laser_entry', field: 'job_details', old: { sr_target_um: 500 }, new: { sr_target_um: 600 } }, String) ?? '';
    expect(t).toContain('500'); expect(t).toContain('600'); expect(t).not.toMatch(/undefined|null|processes/i);
  });
});

describe('a packet at Issue', () => {
  const it_ = (id: string, status: string, hold: string | null = null) => ({ id, no: id, status, hold }) as unknown as PItem; const none = new Set<string>();
  it('leaves out what the server would refuse, with the reason (PKT-17: 17 REJECT pieces)', () => {
    expect(packetFree([it_('a', 'in_batch', 'REJECT'), it_('b', 'in_batch', 'REJECT')], none)).toEqual({ free: [], left: '2 pieces are on hold (REJECT)' });
    const r = packetFree([it_('a', 'available'), it_('b', 'at_laser'), it_('c', 'finished')], none); expect(r.free.map((x) => x.id)).toEqual(['a', 'c']); expect(r.left).toBe('1 piece is at laser');
  });
  it('takes the blocks of a batch that stands separated in the Lab', () => { expect(packetFree([it_('a', 'in_batch'), it_('b', 'in_batch')], new Set(['a', 'b']))).toMatchObject({ left: '', free: [{ id: 'a' }, { id: 'b' }] }); });
});

describe('words', () => {
  it('a cancelled start (kept as cycle -1) is no "C-1"', () => {
    vi.setSystemTime('2026-12-15'); // a run of the current year is written without it
    expect(batchCode('PE08', 'PE08/NOV01-26', { cycle: -1 })).toBe('PE08 · NOV 01 · failed start'); expect(batchCode('PE08', 'PE08/NOV01-26', { cycle: 4 })).toBe('PE08 · NOV 01 · C4'); expect(chocolateCode('PE08', 'PE08/NOV01-26', { cycle: 2 })).toBe('CH · PE08-NOV01 · C2');
    vi.useRealTimers();
  });
  it('a refusal of the new checks is read out in plain words', () => {
    expect(refusedText('MOLY_NO_DIAMETER (the top moly has no Ø in mm: pick another moly, or an admin sets its Ø first)')).toMatch(/^The top moly has no Ø in mm/i);
    for (const c of ['HOLDER_IS_NOT_THE_MOLY', 'MOLY_WRONG_SIZE', 'NO_WHOLE_CHOCOLATE', 'JOB_CLOSED', 'LASER_ALREADY_ISSUED', 'PROCESS_REQUIRED', 'SR_TARGET']) expect(refusedText(`${c} (some plain words)`), c).not.toContain(c);
  });
  it('1 try, 2 tries; a packet number is said once', () => {
    expect(triesText(1)).toBe('1 try left'); expect(triesText(4)).toBe('4 tries left'); expect(packetText(null, 'PKT-35')).toBe('PKT-35');
    expect(packetText({ kind: 'packet', machine: 'PE04', run: 'MAY01-26', cycle: 1 } as unknown as PacketInfo, 'PKT-1')).toMatch(/^PK · PE04-MAY01.*\(PKT-1\)$/);
  });
});
