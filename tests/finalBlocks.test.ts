import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { byBatch, packetError, packetStop, sumCarats, typedCarats, typedPcs, type FreeBlock, type PacketItem } from '../src/lib/finalBlocks';
import { STATION_ROUTES } from '../src/lib/desk';

const b = (id: string, batch: string | null, weight: string | null): FreeBlock => ({ block_id: id, block_no: id, code: null, weight, length: null, width: null, height: null, color: null, batch_id: batch, batch_no: batch, machine: null, run: null, cell_no: null });
const item = (flag: PacketItem['flag']): PacketItem => ({ ...b('x', 'P1', '1.0000'), now_weight: '1.0000', flag });

describe('Final Blocks carats', () => {
  it('adds exactly and rounds once, as the database does', () => {
    expect(sumCarats(['182.3515', '182.3515', '182.3515'])).toBe('547.055');   // each rounded first would give 547.056
    expect(sumCarats(Array(10).fill('0.1000'))).toBe('1.000');
    expect(sumCarats([])).toBe('0.000'); expect(sumCarats([null, '5'])).toBe('5.000'); expect(sumCarats(['0.0005'])).toBe('0.001');
  });
  it('typed carats: always 3 decimals; commas and a 4th decimal are refused, never guessed', () => {
    expect(typedCarats('547.055')).toEqual({ ok: '547.055' }); expect(typedCarats('547.5')).toEqual({ ok: '547.500' }); expect(typedCarats(' 12 ')).toEqual({ ok: '12.000' }); expect(typedCarats('.5')).toEqual({ ok: '0.500' });
    for (const x of ['547,055', '1,547.055', '1.2345', '0', '-3', 'abc', '.', '1e3']) expect('err' in typedCarats(x), x).toBe(true);
  });
  it('typed pieces: whole numbers only', () => {
    expect(typedPcs('75')).toEqual({ ok: 75 }); for (const x of ['0', '7.5', '-1', '1,000']) expect('err' in typedPcs(x), x).toBe(true);
  });
});
describe('Final Blocks packet', () => {
  it('groups by batch; blocks with no batch link come last', () => {
    expect(byBatch([b('1', null, '1'), b('2', 'P1', '2'), b('3', 'P1', '3')]).map((g) => [g.batch_no, g.rows.length, g.carats])).toEqual([['P1', 2, '5.000'], [null, 1, '1.000']]);
  });
  it('cannot be printed or closed when empty, without a weight, changed or no longer finished; a closed one is frozen', () => {
    expect(packetStop({ status: 'open', items: [] })).toBeTruthy(); expect(packetStop({ status: 'open', items: [item(null)] })).toBeNull();
    for (const f of ['gone', 'no_weight', 'changed'] as const) expect(packetStop({ status: 'open', items: [item(f)] })).toBeTruthy();
    expect(packetStop({ status: 'closed', items: [item(null)] })).toBeNull();
  });
  it('says which packet a block is already in', () => { expect(packetError('BLOCK_IN_PACKET P1/B2 (MP/0003)')).toBe('Already in a packet: P1/B2 (MP/0003)'); });
});
describe('Final Blocks stays private', () => {
  it('no laser / polish route, and the packet screens never write to the phone storage', () => {
    expect((STATION_ROUTES as readonly string[]).some((r) => r.startsWith('/final'))).toBe(false);
    for (const f of ['src/app/final-blocks/page.tsx', 'src/lib/finalBlocks.ts', 'src/components/finalblocks/PacketLabel.tsx']) expect(readFileSync(f, 'utf8')).not.toMatch(/from '@\/lib\/(answer|db)'|localStorage\.|sessionStorage\./);
  });
});
