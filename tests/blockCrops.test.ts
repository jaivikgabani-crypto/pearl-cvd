// Block cropper (owner 24-12-2026): finding the blocks, which pieces they are, names and times, small files, one upload per retry.
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type CropCell, cellsInCycle, cropCycle, cropName, cropRows, cropTakenAt, latestCrops, parseRows, photoCycle, rowsKnown } from '../src/lib/blockCrops';
import { find } from '../src/lib/blockFind';
import { encodeCrop, straighten } from '../src/lib/blockImage';
import { sizeOf } from '../src/lib/imageSize';
import { _setUploaderForTests, uploadCrops } from '../src/lib/photos';
import { photoCaption } from '../src/lib/thumbs';
import { PHOTO_PATH } from '../src/lib/s3';
import { MAX_INPUT, type Pt, shrink } from '../src/lib/plateDetect';
import { plate } from './fixtures/plate';

const mid = (q: Pt[]): Pt => [q.reduce((s, p) => s + p[0], 0) / 4, q.reduce((s, p) => s + p[1], 0) / 4];
const off = (a: Pt[], b: Pt[]) => { const p = mid(a), q = mid(b); return Math.hypot(p[0] - q[0], p[1] - q[1]) / Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1]); };

describe('finding the blocks', () => {
  for (const [rows, deg] of [[[4, 6, 6, 6, 6, 4], 0], [[5, 6, 7, 7, 6, 5], 0], [[5, 6, 7, 7, 6, 5], 7], [[3, 4, 5, 4, 3], -11]] as [number[], number][])
    it(`rows ${rows.join('-')} turned ${deg}°: every block in its own place, in layout order`, () => {
      const p = plate(rows, { deg }); const [f] = find({ img: p.img, rows, total: p.quads.length });
      expect(f.quads).toHaveLength(p.quads.length); f.quads.forEach((q, i) => expect(off(q, p.quads[i]), `block ${i + 1}`).toBeLessThan(0.12));
    }, 60_000);
  it('only the number of pieces known: the rows are read from the photo', () => {
    const p = plate([4, 5, 6, 5, 4]); const f = find({ img: p.img, rows: null, total: 24 }); expect(f.some((x) => x.rows!.join() === '4,5,6,5,4')).toBe(true);
  }, 60_000);
  it('a cut corner on an outer block is marked', () => {
    const p = plate([4, 5, 5, 4], { cut: { block: 0, size: 0.55 } }); const [f] = find({ img: p.img, rows: [4, 5, 5, 4], total: 18 }); expect(f.cuts[0][0]).not.toBe(0); expect(f.cuts[0][2]).toBe(0);
  }, 60_000);
});

const cell = (row: number, col: number, x: Partial<CropCell> = {}): CropCell => ({ id: `${row}-${col}`, cell_no: row * 10 + col, row, col, piece_type: 'block', piece_id: `b${row}${col}`, piece_no: null, x_mm: 1, ...x });
describe('which pieces', () => {
  const cells = [cell(2, 1), cell(1, 2, { held_at_cycle: 2 }), cell(1, 1), cell(2, 2, { added_at_cycle: 2 }), cell(3, 1, { deleted_at: 'x' })];
  it('cycle 1: the piece held for cycle 2 is still there, the one added for it is not', () => expect(cellsInCycle(cells, 1).map((c) => c.id)).toEqual(['1-1', '1-2', '2-1']));
  it('cycle 2: held out, added in; left to right, top to bottom, with the numbers of the app', () => { const c = cellsInCycle(cells, 2); expect(c.map((x) => x.id)).toEqual(['1-1', '2-1', '2-2']); expect(cropRows(c)).toEqual([1, 2]); expect(c.map((x) => x.cell_no)).toEqual([11, 21, 22]); });
  it('rows are only trusted when saved in mm', () => { expect(rowsKnown(cells)).toBe(true); expect(rowsKnown([cell(1, 1, { x_mm: null })])).toBe(false); expect(rowsKnown([])).toBe(false); });
  it('a typed row list', () => expect(parseRows('4 6-6, 4')).toEqual([4, 6, 6, 4]));
  it('a batch photo is the layout for the cycle after the last one that ended', () => {
    const cy = [{ cycle_no: 1, end_at: '2026-11-10T00:00:00Z' }, { cycle_no: 2, end_at: null }];
    expect(photoCycle({ taken_at: '2026-11-01T00:00:00Z' }, cy)).toBe(1); expect(photoCycle({ taken_at: '2026-11-12T00:00:00Z' }, cy)).toBe(2); expect(photoCycle({ cycle_no: 1, taken_at: '2026-12-12T00:00:00Z' }, cy)).toBe(1);
  });
});

describe('names and times', () => {
  const id = '0b8f2a52-6a52-4c4e-9d3a-0d0b8f2a5211';
  it('the name says batch, cycle and piece, fits the store, and the cycle is read back', () => {
    const n = cropName({ machine: 'PE08', run: 'PE08/NOV01-26', cycle: 3, n: 7 }); expect(n).toBe('B-PE08-NOV01-26-C3-07'); const path = `MASMA/2026/12/${n}_${id}.jpg`;
    expect(PHOTO_PATH.test(path)).toBe(true); expect(cropCycle(path)).toBe(3); expect(cropCycle(`MASMA/2026/12/B-PE08-NOV01-26-07_${id}.jpg`)).toBeNull(); expect(photoCaption({ kind: 'piece', cycle_no: cropCycle(path) })).toBe('Piece · Cycle 3');
  });
  it('a batch without a run name uses its number', () => expect(cropName({ machine: 'PE08', run: null, batchNo: 'P1080', cycle: 1, n: 12 })).toBe('B-P1080-C1-12'));
  it('a crop stays as old as its photo, and a second try on it is newer than the first', () => {
    const at = '2026-11-01T10:00:00.000Z', now = Date.parse('2026-12-24T10:00:00Z'); const a = Date.parse(cropTakenAt(at, now)), b = Date.parse(cropTakenAt(at, now + 60_000));
    expect(b).toBeGreaterThan(a); expect(a - Date.parse(at)).toBeLessThan(18 * 60_000);
  });
  it('the viewer shows one crop per cycle, the newest; other photos stay', () => {
    const p = (n: string) => ({ storage_path: `M/2026/12/${n}_${id}.jpg` }); const rows = [p('B-PE08-NOV01-C2-03'), { storage_path: `M/2026/12/${id}.jpg` }, p('B-PE08-NOV01-C1-03'), p('B-PE08-NOV01-C1-04')];
    expect(latestCrops(rows)).toEqual(rows.slice(0, 3));
  });
});

describe('the pictures', () => {
  it('a turned block comes out straight, its own size, with the cut corner white', () => {
    const p = plate([3, 4, 3], { deg: 9 }); const r = straighten(p.img, p.quads[4], [[0.4, 0.4], 0, 0, 0]); const px = (x: number, y: number) => r.data[(Math.round(y * r.height) * r.width + Math.round(x * r.width)) * 4];
    const side = Math.hypot(p.quads[4][1][0] - p.quads[4][0][0], p.quads[4][1][1] - p.quads[4][0][1]); expect(Math.abs(r.width - side * 1.08)).toBeLessThan(2);
    expect(px(0.1, 0.1)).toBe(255); expect(px(0.5, 0.5)).toBeLessThan(120); expect(px(0.9, 0.9)).toBeLessThan(190);
  });
  const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
  const fake = (webp: string | null, jpg = 'image/jpeg') => { const asked: string[] = []; return { asked, toBlob: (cb: (b: Blob | null) => void, t?: string) => { asked.push(t!); const type = t === 'image/webp' ? webp : jpg; cb(type ? new Blob([jpeg], { type }) : null); } }; };
  it('WebP where it works', async () => { const c = fake('image/webp'); expect((await encodeCrop(c)).type).toBe('image/webp'); expect(c.asked).toEqual(['image/webp']); });
  it('iPhone Safari answers WebP with a PNG: JPEG is saved, never the PNG', async () => { const c = fake('image/png'); expect((await encodeCrop(c)).type).toBe('image/jpeg'); expect(c.asked).toEqual(['image/webp', 'image/jpeg']); });
  it('only PNG or nothing: an error, not a huge file', async () => { await expect(encodeCrop(fake('image/png', 'image/png'))).rejects.toThrow('could not save'); await expect(encodeCrop(fake(null, ''))).rejects.toThrow(); });
  it('the size of a photo from its first bytes, upright', () => {
    const sof = [0xff, 0xc0, 0, 17, 8, 0x17, 0x70, 0x1f, 0x40, 3]; expect(sizeOf(new Uint8Array([0xff, 0xd8, ...sof, 0, 0, 0]))).toEqual({ w: 8000, h: 6000 });
    const exif = [0xff, 0xe1, 0, 34, ...[...'Exif'].map((c) => c.charCodeAt(0)), 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
    expect(sizeOf(new Uint8Array([0xff, 0xd8, ...exif, ...sof, 0, 0, 0]))).toEqual({ w: 6000, h: 8000 }); expect(sizeOf(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe('sending', () => {
  afterEach(() => { _setUploaderForTests(null); vi.restoreAllMocks(); });
  it('ten at a time; after a failed group only the missing ones are sent again', async () => {
    const crops = Array.from({ length: 23 }, (_, i) => ({ id: `c${i}`, path: `M/2026/12/${i}.jpg`, blob: new Blob(['x'], { type: 'image/webp' }), taken_at: 't' })); const sent: string[] = []; let bad = true;
    _setUploaderForTests(async (p) => { if (bad && p.id === 'c12') return false; sent.push(p.id); return true; });
    const said: number[] = []; expect(await uploadCrops(crops, (n) => said.push(n))).toBe(false); expect(said).toEqual([10, 13]);
    bad = false; sent.length = 0; expect(await uploadCrops(crops)).toBe(true); expect(sent.sort()).toEqual(Array.from({ length: 10 }, (_, i) => `c${i + 10}`).sort());
  });
});

describe('a photo too large for the finder (PR 5B)', () => {
  it('is made smaller before the work, evenly, and a small one is left as it is', () => {
    const img = { width: 4032, height: 3024, data: new Uint8ClampedArray(4032 * 3024 * 4).fill(200) } as unknown as Parameters<typeof shrink>[0];
    const s = shrink(img, MAX_INPUT);
    expect(Math.max(s.img.width, s.img.height)).toBe(MAX_INPUT); expect(s.k).toBeCloseTo(MAX_INPUT / 4032, 6);
    expect(s.img.data).toHaveLength(s.img.width * s.img.height * 4); expect([...s.img.data.slice(0, 3)]).toEqual([200, 200, 200]);
    const small = { ...img, width: 800, height: 600, data: new Uint8ClampedArray(800 * 600 * 4) };
    expect(shrink(small, MAX_INPUT)).toEqual({ img: small, k: 1 });
  });
});
