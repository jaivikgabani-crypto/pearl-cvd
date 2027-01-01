import { describe, expect, it, vi } from 'vitest';
import { digest, type Fix, FIX_LABEL, FIX_GROUPS, fixText, groupOf, pieceForm, pieceGroups, pieceSet } from '@/lib/adminFix';

const w = (iso: string) => iso.slice(0, 10);
describe('admin corrections in words', () => {
  it('pieces changed alike are one line, with the unit', () => {
    expect(pieceGroups([{ no: 'B1', status: 'at_laser' }, { no: 'B2', status: 'at_laser' }, { no: 'B3', weight: 1.5 }], [{ no: 'B1', status: 'available' }, { no: 'B2', status: 'available' }, { no: 'B3', weight: 1.55 }]))
      .toEqual([{ text: 'at laser → in stock', nos: ['B1', 'B2'] }, { text: 'weight 1.5 ct → 1.55 ct', nos: ['B3'] }]);
    expect(pieceGroups([{ no: 'F/80', status: 'in_use' }], [{ no: 'F/80', status: 'available' }], true)[0].text).toBe('in use → free'); expect(pieceGroups(null, [{ no: 'B1', colour: 'D' }])[0].text).toBe('colour — → D');
  });
  it('batch corrections say before and after', () => {
    vi.setSystemTime('2026-12-15'); // a run of the current year is written without it
    expect(fixText({ kind: 'fix_batch_name', old: { machine: null, run: null }, new: { machine: 'PE05', run: 'DEC02-26' } }, w)).toBe('no name → PE05 · DEC 02');
    expect(fixText({ kind: 'fix_cycle_no', old: { cycles: [1, 2] }, new: { cycles: [4, 5] } }, w)).toBe('cycles 1–2 → cycles 4–5');
    expect(fixText({ kind: 'fix_batch_moly', old: { molies: null, holder: 80 }, new: { molies: ['F/90'], holder: 90 } }, w)).toBe('none → F/90 · holder Ø 80 → 90');
    expect(fixText({ kind: 'cancel_start', old: { machine: 'PE05', cycle: 1, start_at: '2026-12-20T00:00:00Z' }, new: { machine_is: 'ready' } }, w)).toBe('PE05 · cycle 1 · started 2026-12-20 · machine ready again');
    expect(fixText({ kind: 'cancel_batch', old: { machine: 'PE04', run: 'DEC03-26' }, new: { 'back in stock': 1 } }, w)).toBe('PE04 · DEC 03 · 1 piece back in stock'); expect(fixText({ kind: 'start_at', old: 1, new: 2 }, w)).toBeNull();
    vi.useRealTimers();
  });
  it('every kind has a label and one group', () => { for (const k of Object.keys(FIX_LABEL)) expect(FIX_GROUPS.filter(([, , ks]) => (ks as readonly string[]).includes(k))).toHaveLength(1); expect(groupOf('cancel_start')).toBe('cancel'); });
  it('the digest counts this week against the last and groups by factory day', () => {
    const now = Date.parse('2026-12-24T06:00:00Z'); const r = (at: string, kind = 'fix_pieces') => ({ id: at, kind, at, reason: 'x' }) as Fix;
    const d = digest([r('2026-12-23T19:00:00Z', 'cancel_start'), r('2026-12-23T17:00:00Z'), r('2026-12-14T00:00:00Z')], now);
    expect([d.week, d.before, d.counts.cancel, d.counts.pieces]).toEqual([2, 1, 1, 1]); expect(d.days.map((x) => x.day)).toEqual(['2026-12-24', '2026-12-23', '2026-12-14']); expect(digest([r('2026-12-23T17:00:00Z')], now, 'cancel').days).toEqual([]);
  });
});
describe('correcting pieces', () => {
  const row = { id: 'a', no: 'B1', status: 'in_batch', weight: 1.5, length: 10, width: 10, height: 0.4 };
  it('sends only what differs', () => {
    expect(pieceSet([row], pieceForm(row))).toEqual({ set: {}, error: 'Nothing is changed yet.' }); expect(pieceSet([row], { ...pieceForm(row), weight: '1.50', height: '0.45', status: 'available' })).toEqual({ set: { status: 'available', height: 0.45 }, error: null });
    expect(pieceSet([row], { ...pieceForm(row), weight: '' }).set).toEqual({}); expect(pieceSet([row], { ...pieceForm(row), height: '400' }).error).toMatch(/height cannot be right/);
  });
  it('many at once: status and colour only', () => { expect(pieceSet([row, { ...row, id: 'b' }], { ...pieceForm(row), weight: '9', status: 'scrapped', color: 'c1' }).set).toEqual({ status: 'scrapped', color_id: 'c1' }); });
});
