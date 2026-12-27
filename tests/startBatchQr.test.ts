import { describe, expect, it } from 'vitest';
import { contFind } from '../src/lib/continuePick';
import type { Batch } from '../src/lib/floor';
import { centreDelta, KB_BAR, keyboardInset } from '../src/lib/focus';
import { startQr } from '../src/lib/labels';
import { cycleDefects } from '../src/lib/runInsight';
import { withBatch } from '../src/lib/scanRoute';
import { labelBatch, normalizeScan } from '../src/lib/shortcode';

const mk = (id: string, no: string, mc: string) => ({ id, batch_no: no, ident_machine: mc, ident_run: 'DEC01-26', cells: [], cycles_done: 1, last_cycle: { cycle_no: 1, machine: mc, is_final: false, end_at: '2026-12-01T00:00:00Z', chocolate: null } }) as unknown as Batch;
const list = [mk('1', 'P1120', 'PE07'), mk('2', 'P1121', 'PE07')];
describe('start label QR names its batch', () => {
  const qr = startQr('PE07', 'P1121');
  it('still opens the machine, and carries the batch', () => {
    expect(qr).toBe('PE07 P1121'); expect(labelBatch('https://pearllgd.com/scan?c=PE07&batch=P1121')).toBe('P1121'); expect(labelBatch(qr)).toBe('P1121'); expect(normalizeScan(qr)).toBe('PE07');
    expect(withBatch('/machine?code=PE07', labelBatch(qr))).toBe('/machine?code=PE07&batch=P1121'); expect(withBatch('/piece?q=x', 'P1121')).toBe('/piece?q=x');
  });
  it('picks that exact batch where the machine alone is ambiguous', () => {
    expect(contFind(list, qr)?.id).toBe('2'); expect(contFind(list, 'https://pearllgd.com/scan?c=PE07&batch=P1121')?.id).toBe('2'); expect(contFind(list, '/machine?code=PE07&batch=P1120')?.id).toBe('1'); expect(contFind(list, 'https://pearllgd.com/machine?code=PE07&batch=P1120')?.id).toBe('1');
    expect(contFind(list, 'PE07')).toBeNull();
  });
  it('a named batch that is not waiting gives nothing, never another batch', () => { expect(contFind([list[0]], qr)).toBeNull(); });
  it('old labels have no batch', () => { expect(labelBatch(startQr('PE07'))).toBeNull(); expect(labelBatch('PE07')).toBeNull(); expect(labelBatch(null)).toBeNull(); });
});
describe('height cell above the keyboard', () => {
  it('counts a keyboard, not the address bar', () => { expect(keyboardInset(844, 508, 0)).toBe(336); expect(keyboardInset(844, 790, 0)).toBe(0); });
  it('a centred box needs no scroll, a covered one scrolls up', () => {
    const view = { top: 0, height: 500 }; const d = centreDelta({ top: 600, bottom: 650 }, view); expect(d).toBeGreaterThan(300);
    expect(centreDelta({ top: 600 - d, bottom: 650 - d }, view)).toBe(0); expect(650 - d).toBeLessThan(500 - KB_BAR);
  });
});
describe('cycle-wide defects on the tile', () => {
  it('an older crack stays after a clean reading; routine ones are apart', () => {
    const r = cycleDefects({ defect_remarks: [{ remark: '2 pcs crack' }, { remark: 'dots' }] }, 'all ok'); expect(r.serious).toEqual(['Crack']); expect(r.routine).toHaveLength(1);
    expect(cycleDefects({ defect_remarks: [{ remark: 'no crack' }] }, null)).toEqual({ serious: [], routine: [] }); expect(cycleDefects(null)).toEqual({ serious: [], routine: [] });
  });
});
