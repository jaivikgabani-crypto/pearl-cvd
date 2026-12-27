import { describe, expect, it } from 'vitest';
import { fixesOf } from '../src/components/laser/Resend';
import type { OutboxItem } from '../src/lib/db';
import { type Batch, refusedText } from '../src/lib/floor';
import { type Laser, type LaserInput, looseResults, piecesText, projectLaser } from '../src/lib/laser';
import { heightText } from '../src/lib/laserSend';

const inp = (o: Partial<LaserInput> = {}): LaserInput => ({ id: 'i', piece_type: 'block', piece_id: 'p', piece_no: 'B1', code: 'B1', status: 'pending', weight: 10, length: 10, width: 10, height: 4, has_seed: false, seed: null, batch_no: null, cells: null, ...o });

describe('what the others see', () => {
  it('a chocolate says what is inside', () => {
    expect(piecesText([{ piece_type: 'chocolate', cells: Array(32) }])).toBe('1 choc (32 pcs)'); expect(piecesText([{ type: 'chocolate', inside: 1 }, { type: 'block' }])).toBe('1 choc (1 pc) + 1 pc');
    expect(piecesText([{ type: 'block' }, { type: 'seed' }])).toBe('2 pcs'); expect(piecesText([])).toBe('0 pcs');
  });
  it('height line: before → after, average for several', () => {
    expect(heightText([{ before: 3.1, after: 2.5 }])).toBe('3.10 → 2.50 mm'); expect(heightText([{ before: 3, after: 2.4 }, { before: 3.2, after: 2.6 }])).toBe('avg 3.10 → 2.50 mm');
    expect(heightText([{ after: 2 }])).toBe('2.00 mm'); expect(heightText([])).toBeNull();
  });
  it('a correction sends only what changed', () => {
    const items = [{ id: 'a', no: '1', type: 'block' as const, role: 'cell_piece', weight: 3, before: 3.1, after: 2.5 }, { id: 'b', no: '2', type: 'block' as const, role: 'cell_piece', before: 3, after: 2 }];
    expect(fixesOf(items, { a: { height: '2.45', before: '3.1' }, b: {} })).toEqual([{ output_id: 'a', height: 2.45 }]);
  });
  it('refusals are plain words', () => { expect(refusedText('FACED_ONLY (an unfaced piece cannot be polished: send it to the Lab Office Vault)')).toBe('An unfaced piece cannot be polished: send it to the Lab Office Vault.'); });
  it('a sent lot leaves the laser list at once', () => {
    const l = { pending: [{ id: 'j', inputs: [inp({ id: 'a' }), inp({ id: 'b' })] }], chocolates: [], operators: [], parties: [] } as unknown as Laser;
    const it1 = { kind: 'laser.send', payload: { job_id: 'j', work: [{ input_id: 'a' }] } } as unknown as OutboxItem; const it2 = { kind: 'laser.send', payload: { job_id: 'j', work: [{ input_id: 'b' }] } } as unknown as OutboxItem;
    expect(projectLaser(l, [it1]).pending[0].inputs.map((x) => x.status)).toEqual(['received', 'pending']); expect(projectLaser(l, [it1, it2]).pending).toHaveLength(0);
  });
  it('a lot sent in parts (0179): a part leaves the pieces that went, the whole takes the chocolate off', () => {
    const l = { pending: [{ id: 'j', inputs: [inp({ id: 'c', piece_type: 'chocolate' })] }], chocolates: [], operators: [], parties: [] } as unknown as Laser;
    const sent = (part: boolean) => [{ kind: 'laser.send', payload: { job_id: 'j', work: [{ kind: 'lot', input_id: 'c', part: part || undefined, rows: [{ cell_no: 1 }] }] } } as unknown as OutboxItem];
    expect(projectLaser(l, sent(true)).pending).toHaveLength(1); expect(projectLaser(l, sent(false)).pending).toHaveLength(0);
  });
  it('loose results: ended lately in pieces, not yet at the laser', () => {
    const b = (o: object) => ({ id: 'b', cycles_done: 1, cells: [{ piece_type: 'block', piece_id: 'x' }], last_cycle: { output: 'pieces', end_at: '2026-12-20T00:00:00Z', is_final: false }, route: { at: 'lab', steps: [] }, ...o }) as unknown as Batch;
    const now = Date.parse('2026-12-23T00:00:00Z'); expect(looseResults([b({}), b({ route: { at: 'lab', steps: [{ dept: 'laser' }] } }), b({ last_cycle: { output: 'chocolate', end_at: '2026-12-20T00:00:00Z' } })], now)).toHaveLength(1);
  });
});
