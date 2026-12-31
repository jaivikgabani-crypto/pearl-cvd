// Floor fixes of 31-12-2026: the seed laser job card (LJ/0073), the QR on every Brother label, and the run line of a lot.
import { describe, expect, it } from 'vitest';
import { labelLevel, labelQr, LABEL_QUIET_MM } from '../src/components/Qr';
import type { LaserInput } from '../src/lib/laser';
import { laserStats } from '../src/lib/lotFacts';
import { looseStock, runOfRans } from '../src/lib/runNames';
import { findHandovers, findScan, readScan } from '../src/lib/scanResolve';

const seed = (n: number, height: number | null = null) => ({ id: `i${n}`, piece_type: 'seed', piece_id: `s${n}`, piece_no: `S${n}`, status: 'pending', weight: null, height }) as unknown as LaserInput;

describe('seed laser job card', () => {
  const seeds = Array.from({ length: 17 }, (_, n) => seed(n + 1));
  it('LJ/0073: every seed counts, the ct the job went out with, a height only where one is known', () => {
    expect(laserStats(seeds, undefined, 81.13)).toEqual({ pcs: 17, h: null, ct: 81.13 });
    expect(laserStats([seed(1, 0.3), seed(2, 0.5), seed(3)], undefined, null)).toMatchObject({ pcs: 3, h: 0.4, ct: null });
  });
  it('without a job ct, the sum of the pieces', () => expect(laserStats([{ ...seed(1), weight: 1.5 }, { ...seed(2), weight: 2 }] as LaserInput[])).toMatchObject({ pcs: 2, ct: 3.5 }));
});

describe('QR on a Brother label', () => {
  const codes = ['PKT-59-A', 'PKT-41', 'CH_1127', 'PE23 P1120', 'B23341', 'S20545', 'BOX-1', 'P1084'];
  it('short codes are version 1 or 2 at level H', () => { for (const c of codes) { expect(labelLevel(c), c).toBe('H'); expect(labelQr(c, 20).size - 2 * (LABEL_QUIET_MM * (labelQr(c, 20).size) / 20), c).toBeLessThanOrEqual(25.1); } });
  it('at least 2 mm of white on every side, at every size a label prints', () => {
    for (const c of codes) for (const mm of [14.8, 15.4, 20, 22, 24, 25, 26]) {
      const q = labelQr(c, mm); const xs = [...q.d.matchAll(/M([\d.]+) ([\d.]+)h(\d+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]), w: Number(m[3]) })); const per = mm / q.size;
      const left = Math.min(...xs.map((r) => r.x)) * per, top = Math.min(...xs.map((r) => r.y)) * per, right = mm - Math.max(...xs.map((r) => r.x + r.w)) * per, bottom = mm - (Math.max(...xs.map((r) => r.y)) + 1) * per;
      for (const side of [left, top, right, bottom]) expect(side, `${c} at ${mm} mm`).toBeGreaterThanOrEqual(1.999);
      expect((mm - 4) / (q.size - (4 * q.size) / mm), 'a module no smaller than 0.4 mm').toBeGreaterThan(0.4);
    }
  });
  it('a longer text steps down to Q', () => expect(labelLevel('PEARLBOX|7b0c5e10-66aa-4c1e-9b0d-1a5e00000099|PKT-43')).toBe('Q'));
});

describe('the run line of a lot', () => {
  const r = (run: string, cycle: number) => ({ machine: 'PE17', first_machine: 'PE17', run, cycle });
  it('one run, several, none', () => {
    expect(runOfRans([r('OCT01-26', 2), r('OCT01-26', 2)])).toMatch(/^PE17 · OCT 01.* · C2$/); expect(runOfRans([r('OCT01-26', 2), r('SEP01-26', 3)])).toBe('Mixed · max C3'); expect(runOfRans([null, null])).toBeNull();
    expect(looseStock('PKT-61-A')).toBe('Loose stock · PKT-61-A');
  });
});

describe('a short QR of an issued half', () => {
  const hand = { id: 'h1', pieces: [{ no: 'B1', type: 'block' }] } as never; const info = () => ({ pk: { no: 'PKT-59' } }) as never;
  it('never picks the packet that stayed; a return is found but has to be checked', () => {
    const s = readScan('PKT-59-A'); expect(findScan(s, { pieces: [], packets: [{ id: 'p', no: 'PKT-59' }] })).toMatchObject({ hits: [], sure: false }); expect(findScan(s, { pieces: [] }).note).toContain('issued from PKT-59');
    expect(findHandovers(s, [hand], info)).toMatchObject({ ids: ['h1'], sure: false });
  });
});
