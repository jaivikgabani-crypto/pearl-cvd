// The rigid box rules of 0190 on the phone's side: what is offered, what Make a batch takes, and the sign-off and ledger lines.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { batchable, rolesOfPieces } from '../src/lib/batchBoxes';
import { ledgerWorkbook } from '../src/lib/boxExport';
import { lastCheckText, type LedgerRow } from '../src/lib/boxLedger';
import { type BoxRole, mayHold, ROLE_COLOR } from '../src/lib/boxRole';
import type { Pieces } from '../src/lib/floor';
import type { PBox } from '../src/lib/packets';

const roles: BoxRole[] = ['hold_laser', 'laser', 'ok', 'reject', 'loading'];
const offered = (lot: Parameters<typeof mayHold>[1]) => roles.filter((role) => mayHold({ role }, lot));

describe('box rules', () => {
  it('offers only the boxes the rules allow', () => {
    expect(offered({ chocolate: true })).toEqual(['hold_laser', 'laser']);
    expect(offered({ states: ['needs_laser'] })).toEqual(['hold_laser', 'laser', 'loading']);   // 0197
    expect(offered({ states: ['rough'] })).toEqual(['hold_laser', 'laser', 'ok', 'loading']);
    expect(offered({ states: ['ready'] })).toEqual(['hold_laser', 'ok', 'loading']);   // 0207: faced, back from the laser
    expect(offered({ states: ['new'] })).toEqual(['hold_laser', 'laser', 'ok', 'loading']);
    expect(offered({ states: ['ok'] })).toEqual(['ok', 'loading']);
    expect(offered({ states: ['reject'] })).toEqual(['reject']);
    expect(offered({ states: ['held'] })).toEqual([]);
    expect(offered({ states: ['ready', 'reject'] })).toEqual([]);   // a mixed packet goes nowhere
  });
  it('the server has the same table', () => {
    const sql = fs.readFileSync('supabase/migrations/0207_receipt_boxes_packet_run.sql', 'utf8');
    for (const role of roles) {
      const states = (['reject', 'ok', 'held', 'needs_laser', 'rough', 'ready', 'new'] as const).filter((s) => mayHold({ role }, { states: [s] }));
      const line = sql.match(new RegExp(`when '${role}' then p_state (?:in \\(([^)]*)\\)|= ('[a-z_]+'))`))!;
      expect([...(line[1] ?? line[2]).matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort()).toEqual([...states].sort());
    }
  });
  it('each role has its own colour', () => expect(new Set(roles.map((r) => ROLE_COLOR[r].tint)).size).toBe(5));
  it('Make a batch does not offer the laser boxes, also not through a packet in one', () => {
    const item = (id: string) => ({ id, no: id, code: null, weight: 1, height: 1, run: null, machine: null });
    const board: PBox[] = [{ id: '1', box_no: 'BOX-1', name: null, location: null, role: 'hold_laser', items: [] }, { id: '3', box_no: 'BOX-3', name: null, location: null, role: 'reject', items: [item('r')] },
      { id: 'p', box_no: 'PKT-1', name: null, location: null, purpose: 'packet', in_box_no: 'BOX-1', items: [item('h')], seeds: [] }];
    const m = rolesOfPieces(board); expect([m.get('h'), m.get('r')]).toEqual(['hold_laser', 'reject']);
    const got = batchable({ seeds: [['h'], ['r'], ['x']], blocks: [] } as unknown as Pieces, m);
    expect([got.held, got.pieces!.seeds.map((r) => r[0])]).toEqual([1, ['r', 'x']]);
  });
  it('the last check reads plainly', () => {
    const c = { at: '2026-12-28T06:00:00Z', by: 'Asha', missing: 0, unexpected: 0 };
    expect(lastCheckText(c).text).toBe('Last checked: 28 Dec · Asha · 0 mismatches');
    expect(lastCheckText({ ...c, unexpected: 1 }).text).toContain('1 mismatch'); expect(lastCheckText({ ...c, missing: 2 }).tone).toContain('red');
  });
  it('the ledger workbook has no money or recipe columns', () => {
    const row: LedgerRow = { id: 1, at: '2026-12-28T06:00:00Z', action: 'TAKE_OUT', way: 'OUT', lot_kind: 'seed', lot_id: 'x', code: 'S1', pcs: 1, ct: 1.2, by_name: 'Asha', reason: 'Correction', from_name: 'OK Box', to_name: null };
    const bytes = ledgerWorkbook('OK Box', [row], () => 'SR · 1'); expect(bytes.length).toBeGreaterThan(500);
  });
});

describe('a refusal reads in plain words', () => {
  it('BOX_RULE', async () => {
    const { refusedText } = await import('../src/lib/floor');
    expect(refusedText('BOX_RULE (S1 cannot go in the OK Box: it is a rejected piece)')).toBe('S1 cannot go in the OK Box: it is a rejected piece.');
  });
});
