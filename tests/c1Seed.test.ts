import { describe, expect, it } from 'vitest';
import { c1FromRunning, c1FromStory, c1Text } from '../src/lib/c1Seed';
import type { Cell } from '../src/lib/floor';

const cell = (n: number, o: Partial<Cell> = {}): Cell => ({ cell_no: n, row: 1, col: n, piece_type: 'seed', piece_no: `S${n}`, start_weight: null, start_width: 10, start_height: 0.3, ...o });

describe('C1 seed height for the Result form', () => {
  it('cycle 1: the seeds on the holder, as they started (a corrected start height wins)', () => {
    expect(c1Text(c1FromRunning([cell(1), cell(2)], null)!)).toBe('0.30 mm · 300 µm');
    expect(c1Text(c1FromRunning([cell(1), cell(2)], { 1: 0.25, 2: 0.35 })!)).toBe('0.30 mm · 300 µm (0.25–0.35)');
  });
  it('cycle 1: nothing for a block grown before, nor without a height', () => {
    expect(c1FromRunning([cell(1), cell(2, { piece_type: 'block' })], null)).toBeNull();
    expect(c1FromRunning([cell(1, { start_height: null })], null)).toBeNull();
    expect(c1FromRunning([], null)).toBeNull();
  });
  it('later cycles: cycle 1 of the history, the earliest one with a height', () => {
    const r = c1FromStory([{ no: 2, start: '2026-02-01T00:00:00Z', h_in: 1.4 }, { no: 1, start: '2026-03-01T00:00:00Z', h_in: 2 }, { no: 1, start: '2026-01-01T00:00:00Z', h_in: 0.3 }])!;
    expect(c1Text(r.h)).toBe('0.30 mm · 300 µm'); expect(r.start).toBe('2026-01-01T00:00:00Z');
  });
  it('later cycles: missing stays missing, never 0', () => {
    for (const h_in of [null, 0]) expect(c1FromStory([{ no: 1, start: '2026-01-01T00:00:00Z', h_in }])).toBeNull();
    expect(c1FromStory([{ no: 3, start: '2026-01-01T00:00:00Z', h_in: 1 }])).toBeNull();
    expect(c1FromStory([])).toBeNull();
  });
});
