import { describe, expect, it } from 'vitest';
import { lotOf, type LotPiece } from '../src/lib/lot';
import { ageTone, cardKind, facedBatch, lotChips, looseKind, pieceKind, sideChips, statCells } from '../src/lib/lotCard';
import { handStats, polishStats } from '../src/lib/lotFacts';
import type { PeInfo } from '../src/lib/peCode';
import type { PolishJob } from '../src/lib/polish';

const db: Record<string, Partial<PeInfo>> = { A1: { pk: { no: 'PKT-5', in: true, n: 2 } }, A2: { pk: { no: 'PKT-5', in: true, n: 2 } }, C1: { pk: { no: 'PKT-6', in: true, n: 4 } }, C2: { pk: { no: 'PKT-6', in: true, n: 4 } },
  B1: { status: 'in_batch', batch_no: 'P1080' }, B2: { status: 'in_batch', batch_no: 'P1080' }, D1: { status: 'in_batch', batch_no: 'P1090' } };
const info = (no: string) => (db[no] ? ({ kind: 'block', no, ...db[no] } as PeInfo) : null);
const b = (...nos: string[]): LotPiece[] => nos.map((no) => ({ type: 'block', no })); const s = (...nos: string[]): LotPiece[] => nos.map((no) => ({ type: 'seed', no }));
const chips = (ps: LotPiece[]) => lotChips(lotOf(ps, info));

describe('lot card', () => {
  it('the breakdown always adds up to the pieces', () => {
    expect(chips(b('A1', 'A2'))).toEqual(['2 blocks']);
    expect(chips(b('C1', 'C2'))).toEqual(['2 of 4 blocks']);
    expect(chips(b('A1', 'A2', 'B1', 'B2'))).toEqual(['This packet: 2 blocks', '+1 batch: 2 blocks']);        // was "2 blocks +1 batch" over "4 pcs"
    expect(chips(b('C1', 'B1', 'B2', 'D1'))).toEqual(['This packet: 1 of 4 blocks', '+2 batches: 3 blocks']);
    expect(chips(b('B1', 'B2'))).toEqual([]); expect(chips(b('B1', 'B2', 'D1'))).toEqual(['This batch: 2 blocks', '+1 batch: 1 block']);
    expect(chips(b('X1', 'X2', 'X3'))).toEqual(['+2 blocks']); expect(lotChips(null)).toEqual([]);
  });
  it('type: chocolate, packet, separated blocks or seeds; a packet is a packet at polish too', () => {
    const kind = (ps: LotPiece[]) => cardKind(lotOf(ps, info), ps);
    expect(kind([{ type: 'chocolate', no: 'CH_1' }])).toBe('chocolate'); expect(kind(b('A1', 'A2'))).toBe('packet');
    expect(kind(b('B1'))).toBe('blocks'); expect(kind(s('S1', 'S2'))).toBe('seeds'); expect(looseKind(['seed', 'block'])).toBe('blocks');
  });
  it('at polish: what is polished leads, the packet beside it (owner 26-12-2026)', () => {
    const t = (ps: LotPiece[]) => pieceKind(ps.map((p) => p.type)); expect([t(b('A1')), t(s('S1')), t([...b('A1'), ...s('S1')]), t([{ type: 'chocolate', no: 'CH_1' }])]).toEqual(['blocks', 'seeds', 'mixed', 'chocolate']);
    const l = (ps: LotPiece[]) => { const x = lotOf(ps, info)!; return [x.packets, x.from]; };
    expect(l(b('A1', 'A2'))).toEqual([['PKT-5'], []]); expect(l(b('C1', 'A1', 'A2'))).toEqual([['PKT-5', 'PKT-6'], []]); expect(l(b('B1'))).toEqual([[], []]);
    expect(lotOf(b('Z'), () => ({ kind: 'block', no: 'Z', pk: { no: 'PKT-9', n: 4 } }))!.from).toEqual(['PKT-9']);   // one block taken out of a packet
    expect(lotChips(lotOf(b('A1', 'A2'), info), 'blocks')).toEqual([]); expect(lotChips(lotOf(b('C1'), info), 'blocks')).toEqual(['1 of 4 blocks']);
  });
  it('three numbers in the order of the type, "—" when not known', () => {
    const line = (k: Parameters<typeof statCells>[0], x: Parameters<typeof statCells>[1]) => statCells(k, x).map((c) => `${c.label} ${c.value}`);
    expect(line('chocolate', { pcs: 32, h: 4.519, ct: 131.1 })).toEqual(['Pcs 32', 'Avg height 4.52', 'Weight 131.10']);
    expect(line('packet', { pcs: 9, h: 1.5, ct: null })).toEqual(['Pcs 9', 'Total wt —', 'Avg height 1.50']);
    expect(line('blocks', { pcs: null, h: 0, ct: 2 })).toEqual(['Pcs —', 'Total wt 2.00', 'Avg height —']);
  });
  it('late: amber after the limit, red after twice the limit', () => {
    expect([24, 25, 48, 49].map((h) => ageTone(h, 24))).toEqual(['calm', 'amber', 'amber', 'red']); expect(ageTone(500)).toBe('calm'); expect(ageTone(null, 24)).toBe('calm');
  });
  it('sides and faced', () => {
    expect(sideChips('9 × growth side, 1 × both sides')).toEqual(['9 × growth side', '1 × both sides']); expect(sideChips('Growth side')).toEqual(['Growth side']); expect(sideChips('Back from laser')).toEqual([]);
    const step = (what: string, back_at: string | null) => ({ last_cycle: null, route: { after_cycle: 1, at: 'lab' as const, polish_job: null, steps: [{ dept: 'laser' as const, what, out_at: '', back_at }] } });
    expect(facedBatch(step('Separate, Same Ht Facing · 9 pcs', 'x'))).toBe(true); expect(facedBatch(step('Same Ht Facing', null))).toBe(false); expect(facedBatch(step('Separate', 'x'))).toBe(false);
  });
  it('numbers of a hand-over and a polish job', () => {
    expect(handStats({ count: 1, total_ct: 44.4 }, [{ no: 'CH_1', type: 'chocolate', inside: 32, height: 4 }])).toEqual({ pcs: 32, h: 4, ct: 44.4 });
    expect(handStats({ count: 1, total_ct: null }, [{ no: 'CH_1', type: 'chocolate' }]).pcs).toBeNull(); expect(handStats({ count: 5, total_ct: 1 }, []).pcs).toBe(5);
    const p = (held: boolean, after: number | null) => ({ cell_no: 1, type: 'block' as const, piece_id: null, no: 'B1', code: null, side: 'growth' as const, before: 2, after, held, reason: null });
    expect(polishStats({ pieces: [p(false, 1.8), p(true, null)], weight_out: 3 } as PolishJob)).toEqual({ pcs: 1, h: 1.8, ct: 3 });
  });
});
