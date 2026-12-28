// Drafts on the server, packets with letters, the approval and the history (0179)
import { describe, expect, it } from 'vitest';
import { approveProblem } from '../src/components/laser/Approve';
import { aimOf, aimSaved, badAim } from '../src/components/SrTarget';
import { refusedText } from '../src/lib/floor';
import { type Handover, ofKinds, type SendItem } from '../src/lib/handover';
import { DIRS, historyFilters, historySide, type HistoryRow, KIND_TAG, serverDir, sideKeeps, rowDone, rowRoute, rowSaid } from '../src/lib/issueHistory';
import { briefLabel, lineText, pktCt, pktHeight, pktPcs } from '../src/lib/packetCard';
import { handRoute, routeText } from '../src/lib/route';
import { readScan } from '../src/lib/scanResolve';
import { ackFor } from '../src/lib/saved';
import { aimText } from '../src/lib/seedHeight';
import { openWith } from '../src/lib/serverDraft';

describe('two phones, one draft', () => {
  const srv = (version: number, data: object | null) => ({ version, data, by: 'A', mine: false, at: null }); const loc = (base: number, v: object) => ({ pid: 'p', base, at: 0, v });
  it('never overwrites: asks when both changed', () => {
    expect(openWith(srv(3, { a: 1 }), null)).toBe('server'); expect(openWith(srv(3, { a: 1 }), loc(3, { a: 2 }))).toBe('local'); expect(openWith(srv(4, { a: 1 }), loc(3, { a: 2 }))).toBe('ask');
    expect(openWith(srv(4, { a: 2 }), loc(3, { a: 2 }))).toBe('server'); expect(openWith(srv(4, null), loc(3, { a: 2 }))).toBe('local');
  });
});
describe('the packet card', () => {
  const p = { id: 'x', no: 'PKT-41-C', holds: 'blocks' as const, parent: 'PKT-41-A', pcs: 7, ct: 12.345, avg_h: 3.2414, line: [[{ no: 'PKT-41', pcs: 32 }], [{ no: 'PKT-41-A', pcs: 15 }, { no: 'PKT-41-B', pcs: 17 }], [{ no: 'PKT-41-C', pcs: 7 }, { pcs: 8, open: true }]] };
  it('says pieces, ct, height and the way it was split', () => {
    expect(lineText(p.line)).toBe('32 → 15 + 17 → 7 + 8'); expect(lineText([[{ pcs: 3 }]])).toBeNull(); expect(pktPcs(p)).toBe('7 blocks'); expect(pktPcs({ pcs: 1, holds: 'seeds' })).toBe('1 seed'); expect(pktCt(p)).toBe('12.35 ct'); expect(pktCt({ ct: 3, about: true })).toBe('≈ 3.00 ct'); expect(pktHeight(p)).toBe('avg 3241 µm');
  });
  it('its label carries the number as plain text', () => { const l = briefLabel(p, null); expect(l.qr).toBe('PKT-41-C'); expect(l.qr).toMatch(/^[\x20-\x7e]+$/); });
  it('a lettered number is read by scan and typing', () => expect(readScan('PKT-41-C')).toBeTruthy());
});
describe('approval', () => {
  const it1 = (o: Partial<SendItem> = {}): SendItem => ({ id: 'a', piece_id: 'pa', no: 'B1', type: 'block', role: 'cell_piece', cell_no: 4, ...o }); const hold = { tag: 'REJECT' as const, why: 'crack', ct: '' };
  it('needs the side, who takes it, and the ct of a held piece that has none', () => {
    const two = [it1(), it1({ id: 'b', cell_no: 5 })]; expect(approveProblem(null, 'p', two, {})).toMatch(/side/); expect(approveProblem('growth', '', two, {})).toMatch(/who takes it/); expect(approveProblem('growth', 'p', two, {})).toBeNull();
    expect(approveProblem('growth', 'p', two, { a: hold })).toMatch(/Piece 4: weigh it/); expect(approveProblem('growth', 'p', two, { a: { ...hold, ct: '2.1' } })).toBeNull(); expect(approveProblem('growth', 'p', [it1({ weight: 2 }), two[1]], { a: hold })).toBeNull();
    expect(approveProblem('growth', 'p', two, { a: { ...hold, why: '' } })).toMatch(/why/); expect(approveProblem('both', 'p', [two[0]], { a: { ...hold, ct: '1' } })).toMatch(/turn the lot back/);
  });
  it('the card says the way and is on Polish and Laser', () => {
    const h = { kind: 'laser_return', gate: 'polish', from: 'Jayesh', to: 'Deenanath', what: 'To polish: approve' } as Handover; expect(routeText(handRoute(h))).toBe('From: Laser (Jayesh) → To: Polish · For: Approval by Deenanath'); expect(ofKinds([h], ['polish'])).toHaveLength(1); expect(ofKinds([{ ...h, gate: null }], ['polish'])).toHaveLength(0);
  });
  it('saves and refusals are plain words', () => {
    expect(ackFor('handover.confirm', { release: true, count: 14, to_name: 'Satyaban' })).toMatchObject({ title: 'Approved · sent to Polish', sub: '14 pieces · Satyaban accepts it there' }); expect(refusedText('NOT_YOUR_OWN (you sent this lot: somebody else approves it)')).toBe('You sent this lot: somebody else approves it.');
  });
});
describe('target of a laser issue', () => {
  it('height and slices, by process', () => {
    const t = (face: string, n = '', seed = '') => ({ face, n, seed }); expect(aimOf(['Slice'], t('0.7', '4'))).toEqual({ face: 700, seed: null, slices: 4 }); expect(aimOf(['Side DLC'], t('700', '4', '500'))).toEqual({ face: null, seed: null, slices: null }); expect(aimOf(['Same Ht Facing', 'Seed Remove'], t('7500', '', '0.5'))).toEqual({ face: 7500, seed: 500, slices: null });
    expect(badAim(['Slice'], t('7500'))).toMatch(/post-facing height/); expect(badAim(['Slice'], t('', '2.5'))).toMatch(/whole number/); expect(badAim(['Slice'], t(''))).toBeNull(); expect(badAim(['Seed Remove'], t('', '', '9000'))).toMatch(/seed height/);
    // as the server keeps them: one target, or the block's and the seed's
    expect(aimSaved(['Same Ht Facing', 'Seed Remove'], { face: 4500, seed: 500, slices: null })).toEqual({ target_um: 4500, sr_target_um: 500, slices_per: null }); expect(aimSaved(['Seed Remove'], { face: null, seed: 500, slices: null })).toEqual({ target_um: 500, sr_target_um: 500, slices_per: null }); expect(aimSaved(['Same Ht Facing', 'Seed Remove'], { face: null, seed: 500, slices: null })).toMatchObject({ target_um: null, sr_target_um: 500 });
    expect(aimText(['Slice'], 700, 4)).toBe('4 slices of 700 µm'); expect(aimText(['Seed Remove'], 500)).toBe('SR 500 µm'); expect(aimText(['Same Ht Facing'], 4500)).toBe('To 4500 µm'); expect(aimText(['Separate'], null)).toBeNull();
  });
});
describe('history', () => {
  const row = (o: Partial<HistoryRow>): HistoryRow => ({ id: '1', kind: 'laser', at: '2026-12-27T00:00:00Z', ...o });
  it('each reader has the filters they may use', () => { expect(historyFilters('laser', false, 'out').map((x) => x[0])).toEqual(['all', 'laser', 'transfer']); expect(historyFilters('supervisor', false, 'out').map((x) => x[0])).toEqual(['all', 'laser', 'polish', 'transfer']); expect(historyFilters('admin', true, 'out').map((x) => x[1])).toEqual(['All', 'Laser', 'Polish', 'Dept transfers', 'Issued to owner', 'Old Kodllin']);
    expect(historyFilters('admin', true, 'in').map((x) => x[1])).toEqual(['All', 'Laser', 'Polish']); expect(historyFilters('polish', false, 'in').map((x) => x[0])).toEqual(['all', 'polish']); expect(DIRS.map((x) => x[1])).toEqual(['Issues', 'Receives']); });
  it('Issues and Receives are each department\'s own', () => {
    expect([historySide('admin'), historySide('supervisor'), historySide('laser'), historySide('polish'), historySide('admin', 'polish')]).toEqual(['lab', 'lab', 'laser', 'polish', 'polish']);
    // the Lab asks the server for what it says; a station's Issues are what came back to the Lab, its Receives what the Lab issued
    expect([serverDir('lab', 'out'), serverDir('lab', 'in'), serverDir('polish', 'out'), serverDir('polish', 'in'), serverDir('laser', 'out')]).toEqual(['out', 'in', 'in', 'out', 'in']);
    const tag = (o: Partial<HistoryRow>, side: 'lab' | 'laser' | 'polish') => KIND_TAG(row(o), side)[0];
    expect(tag({ kind: 'polish', status: 'accepted' }, 'polish')).toBe('Received from Lab Office'); expect(tag({ kind: 'polish', laser_by: 'Jayesh' }, 'polish')).toBe('Received from Laser');
    expect(tag({ kind: 'polish', status: 'pending_receipt' }, 'polish')).toBe('Coming from Lab Office'); expect(tag({ kind: 'polish', status: 'rejected' }, 'polish')).toBe('Sent by Lab Office');
    expect(tag({ kind: 'polish_return' }, 'polish')).toBe('Sent to Lab Office Vault'); expect(tag({ kind: 'laser' }, 'laser')).toBe('Received from Lab Office');
    expect(tag({ kind: 'laser_return', gate: 'polish' }, 'laser')).toBe('Sent to Polish'); expect(tag({ kind: 'vault' }, 'laser')).toBe('Sent to Lab Office Vault');
    expect(tag({ kind: 'polish' }, 'lab')).toBe('Issued to polish'); expect(tag({ kind: 'polish_return' }, 'lab')).toBe('Back from polish');
    expect([sideKeeps('laser', row({ outside: true })), sideKeeps('lab', row({ outside: true }))]).toEqual([false, true]); });
  it('says what, from, to and who signed', () => {
    const g = row({ kind: 'laser_return', gate: 'polish', from: 'Jayesh', to: 'Deenanath', status: 'accepted', done_by: 'Ravi', pcs: 15, ct: 20 }); expect(KIND_TAG(g)[0]).toBe('Laser → Polish'); expect(rowDone(g)!.text).toBe('Approved by Ravi for Deenanath'); expect(rowSaid(g)).toBe('15 pcs · 20.00 ct');
    expect(rowSaid(row({ kind: 'polish_return', pcs: 7, ct_in: 10, ct: 9.5, held: 1 }))).toBe('7 pcs · 10.00 → 9.50 ct · 1 held'); expect(rowDone(row({ status: 'rejected', done_by: 'Ravi', reason: 'ct' }))).toEqual({ text: 'Turned back by Ravi: ct', bad: true }); expect(rowDone(row({ status: 'pending_receipt' }))).toMatchObject({ wait: true });
    expect(rowRoute(row({ from: 'Lab', to: 'Jayesh', what: 'Slice', target_um: 700 }))).toMatchObject({ purpose: 'Slice · Slices of 700 µm' });
  });
});
