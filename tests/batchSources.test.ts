import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { backWhole, colours, comingSoon, oddOnes, type PolishReturn, returnGroups, spread, spreadText } from '../src/lib/batchSources';
import type { PieceRow, Pieces } from '../src/lib/floor';
import type { Card } from '../src/lib/flow';

const row = (id: string, h: number | null, ct: number | null = 1, l = 10, colour: string | null = 'D'): PieceRow => [id, id, null, ct, l, l, h, null, 'PE08', 'JUN05', colour];
const pieces: Pieces = { seeds: [row('s1', 0.3)], blocks: [row('b1', 1.5), row('b2', 1.2, null), row('b3', 1.9, 2, 7, 'E')] };
const ret = (over: Partial<PolishReturn>): PolishReturn => ({ job_id: 'j', job_no: 'PJ/0018', at: '2026-12-20T10:00:00Z', batch_no: 'P1080', machine: 'PE08', run: 'JUN05-26', after_cycle: 1, box: null, pieces: [], ...over });

describe('polish returns', () => {
  it('takes the pieces this phone knows, lowest first, with their numbers', () => {
    const [g] = returnGroups([ret({ pieces: [{ t: 'block', id: 'b3' }, { t: 'block', id: 'b1' }, { t: 'block', id: 'b2' }, { t: 'block', id: 'gone' }] })], pieces, new Set(), 10);
    expect(g.list.map((x) => x.row[0])).toEqual(['b2', 'b1', 'b3']); expect(g.ct).toBe(3); expect(g.unweighed).toBe(1);
    expect(g.heights).toEqual({ min: 1.2, max: 1.9, gap: 0.7, wide: true }); expect(g.otherSize).toBe(1);
  });
  it('a packet whose pieces are all on the holder is gone', () => expect(returnGroups([ret({ pieces: [{ t: 'block', id: 'b1' }] })], pieces, new Set(['b1']), 10)).toEqual([]));
});
describe('heights', () => {
  it('normal, wide and unknown', () => {
    expect(spread([1.2, 1.4, null])).toMatchObject({ gap: 0.2, wide: false }); expect(spread([0.3, 1.2])!.wide).toBe(true); expect(spread([null, 0])).toBeNull();
    expect(spreadText(spread([1.2, 1.2]))).toBe('H 1.20 mm'); expect(spreadText(spread([1.2, 1.45]))).toBe('H 1.20–1.45 mm');
  });
  it('names the odd pieces, never the good ones', () => {
    const c = [1.2, 1.25, 1.3, 1.22, 2.1].map((start_height, i) => ({ start_height, i })); expect(oddOnes(c).map((x) => x.i)).toEqual([4]); expect(oddOnes(c.slice(0, 2))).toEqual([]);
  });
});
it('colours, most first', () => expect(colours(pieces)).toEqual([['D', 3], ['E', 1]]));
describe('coming soon', () => {
  const now = Date.parse('2026-12-24T10:00:00Z'); const card = (id: string, stage: Card['stage'], since: string) => ({ id, stage, since, batch: {} }) as unknown as Card;
  const cards = [card('a', 'ended', '2026-12-23T10:00:00Z'), card('b', 'laser', '2026-12-22T10:00:00Z'), card('c', 'polish', '2026-12-23T10:00:00Z'), card('d', 'polish', '2026-12-21T10:00:00Z'), card('old', 'polish', '2026-10-01T10:00:00Z'), card('p', 'polished', '2026-12-24T01:00:00Z'), card('g', 'growing', '2026-12-24T01:00:00Z')];
  it('polish first, longest wait first, nothing idle for a month', () => expect(comingSoon(cards, now).map((x) => [x.k, x.list.map((c) => c.id)])).toEqual([['polish', ['d', 'c']], ['laser', ['b']], ['hold', ['a']]]));
  it('whole batches back', () => expect(backWhole(cards, now).map((c) => c.id)).toEqual(['p']));
});
describe('hold, add and swap live on the batch (owner 24-12-2026)', () => {
  const src = (f: string) => readFileSync(`src/components/floor/${f}`, 'utf8');
  it('Start cycle has no hold', () => { expect(src('StartCycle.tsx')).not.toMatch(/HoldPick|holdText|\bhold:/); });
  it('the batch page sends them with the layout version it was opened with', () => expect(src('BatchPieces.tsx')).toMatch(/act\('batch\.pieces', \{[^\n]*layout_version: layoutVer\(b\)/));
});
