import { describe, expect, it } from 'vitest';
import { packetQr, qrPayload, slipQr } from '../src/lib/labels';
import { qrText } from '../src/lib/shortcode';
import type { Handover } from '../src/lib/handover';
import type { PeInfo } from '../src/lib/peCode';
import { findHandovers, findScan, OLD_HALF, readPe, readScan, type ScanPiece } from '../src/lib/scanResolve';

const U = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const choc = (n: number, machine: string | null, run: string | null, extra: Partial<ScanPiece> = {}): ScanPiece => ({ id: U(n), no: `CH_${n}`, type: 'chocolate', machine, run, ...extra });
const pieces: ScanPiece[] = [choc(1062, 'PE10', 'DEC03-26', { barcode: '2000001062' }), choc(1094, 'PE26', 'SEP01-26'), choc(1097, 'PE26', 'SEP01-26'), choc(1001, null, null),
  { id: U(1), no: 'B22095', type: 'block', barcode: '3000022095', code: 'B22095', machine: 'PE04', run: 'DEC01-26' }, { id: U(2), no: 'B22096', type: 'block', machine: 'PE04', run: 'DEC01-26' }, { id: U(3), no: 'S20140', type: 'seed', barcode: '1000020140', code: 'S20140' }];
const db: Record<string, PeInfo> = { CH_1062: { kind: 'chocolate', no: 'CH_1062', id: U(1062), machine: 'PE10', run: 'DEC03-26', cycle: 2 }, CH_1094: { kind: 'chocolate', no: 'CH_1094', id: U(1094), machine: 'PE26', run: 'SEP01-26', cycle: 3 }, CH_1097: { kind: 'chocolate', no: 'CH_1097', id: U(1097), machine: 'PE26', run: 'SEP01-26', cycle: 4 },
  B22095: { kind: 'block', no: 'B22095', id: U(1), machine: 'PE04', run: 'DEC01-26', cycle: 5, cell: 7 }, B22096: { kind: 'block', no: 'B22096', id: U(2), machine: 'PE04', run: 'DEC01-26', cycle: 5, cell: 8 } };
const info = (no: string) => db[no] ?? null;
const packets = [{ id: U(51), no: 'PKT-12', machine: 'PE04', run: 'DEC01-26', cycle: 5, split_seq: 0 }, { id: U(52), no: 'PKT-13', machine: 'PE23', run: 'MAY02-26', cycle: 2, split_seq: 1 }];
const batches = [{ id: U(80), no: 'P1080', machine: 'PE30', run: 'NOV01-26', cycle: 6, chocolate: 'CH_1200' }];
const find = (label: string, o: Partial<Parameters<typeof findScan>[1]> = {}) => findScan(readScan(label), { pieces, packets, batches, info, ...o });
const only = (n: string) => pieces.find((p) => p.no === n)!.id;

describe('every label format finds the same piece', () => {
  it('a chocolate: old slip, new slip, number, barcode, link on any host, piece label', () => {
    for (const l of ['CH · PE10-DEC03', 'CH · PE10-DEC03-26 · C2', 'ch pe10-dec3', 'CH_1062', 'C1062', '2000001062', 'https://pearllgd.com/scan?c=CH_1062', 'https://another.host/scan?c=CH%20%C2%B7%20PE10-DEC03-26%20%C2%B7%20C2'])
      expect(find(l), l).toMatchObject({ hits: [{ t: 'piece', id: only('CH_1062') }], sure: true });
  });
  it('a block by its code, cell, number and barcode; a seed by all of its forms', () => {
    for (const l of ['B · PE04-DEC01-26 · C5 · 7', 'B22095', '3000022095']) expect(find(l), l).toMatchObject({ hits: [{ t: 'piece', id: only('B22095') }], sure: true });
    for (const l of ['S20140', '1000020140', 'SR10-20140', 'S10-20140', 'SR10 · 20140', 'SR10 · S20140']) expect(find(l), l).toMatchObject({ hits: [{ t: 'piece', id: only('S20140') }], sure: true });
  });
  it('a packet by its label, number and code; a batch by its number', () => {
    for (const l of [`PEARLBOX|${U(51)}|PKT-12`, 'PKT-12', 'PK · PE04-DEC01 · C5']) expect(find(l), l).toMatchObject({ hits: [{ t: 'packet', id: U(51) }], sure: true });
    for (const l of ['P1080', 'CH · PE30-NOV01', 'CH · PE30-NOV01-26 · C6', 'CH_1200']) expect(find(l), l).toMatchObject({ hits: [{ t: 'batch', id: U(80) }], sure: true });
  });
  it('the new slip comes from the lot itself', () => {
    expect(slipQr('PE10', 'DEC03-26', 'CH_1062')).toBe('CH_1062'); expect(slipQr('PE10', null, 'CH_1001')).toBe('CH_1001');
    for (const l of [slipQr('PE10', 'DEC03-26', 'CH_1062'), 'CH PE10-DEC03-26 C2 CH-1062']) expect(find(l), l).toMatchObject({ hits: [{ id: only('CH_1062') }], sure: true });
    for (const l of [slipQr('PE30', 'NOV01-26', 'P1080'), 'PK PE30-NOV01-26 C6 P1080']) expect(find(l), l).toMatchObject({ hits: [{ t: 'batch', id: U(80) }], sure: true });   // a lot of separate pieces
    expect(readPe(slipQr('PE10', 'DEC03-26'))).toMatchObject({ kind: 'CH', machine: 'PE10', key: 'DEC03' }); expect(readPe('CH PE10-DEC03-26 C12')).toMatchObject({ kind: 'CH', machine: 'PE10', key: 'DEC03', yy: '26', cycle: 12 });
  });
});

describe('what a USB scanner makes of the "·" (owner 25-12-2026, Issue to laser refused "CH Â· PE09-NOV01-26 Â· C3")', () => {
  const as = (label: string, dot: string) => label.replace(/·/g, dot);
  it.each([['Â·', 'Windows, UTF-8 read as Latin'], ['À', 'code page 850'], ['ú', 'code page 437'], ['┬╖', 'UTF-8 on code page 437'], ['?', 'no such key'], ['\uFFFD', 'unreadable'], ['-', 'typed by hand'], ['•', 'another dot'], ['', 'left out']])('%s (%s) reads the same label', (dot) => {
    expect(find(as('CH · PE10-DEC03-26 · C2', dot))).toMatchObject({ hits: [{ t: 'piece', id: only('CH_1062') }], sure: true });
    expect(find(as('CH · PE30-NOV01-26 · C6', dot))).toMatchObject({ hits: [{ t: 'batch', id: U(80) }], sure: true });
    expect(find(as('B · PE04-DEC01-26 · C5 · 7', dot))).toMatchObject({ hits: [{ t: 'piece', id: only('B22095') }], sure: true });
    expect(find(as('PK · PE04-DEC01 · C5', dot))).toMatchObject({ hits: [{ t: 'packet', id: U(51) }], sure: true });
  });
  it('the job label of an issued half too', () => { const s = readScan(`PEARLJOB|laser|${U(9)}|PK Â· PE04-DEC01 Â· C5-A`); expect(s.job).toMatchObject({ kind: 'laser', id: U(9) }); expect(s.pe).toMatchObject({ kind: 'PK', machine: 'PE04', key: 'DEC01', cycle: 5, split: 'A' }); });
  it('every QR we print is plain ASCII and reads back', () => {
    const lab = [slipQr('PE25', 'PE26/OCT01-26', 'CH_1111'), slipQr('PE13', 'NOV01-26', 'P1120'), slipQr(null, null, 'CH_1'), packetQr('PE10', 'DEC03-26'), qrPayload({ no: 'B22095', barcode: '3000022095', weight: 1.2, height: 0.5 }), qrText('PEARLJOB|laser|x|PK · PE04-MAY01 · C1-A')];
    for (const q of lab) expect(q).toMatch(/^[\x20-\x7E]+$/);
    expect(lab[0]).toBe('CH_1111'); expect(readScan('CH PE25-OCT01-26 C5 CH-1111')).toMatchObject({ keys: ['CH_1111'], pe: { kind: 'CH', machine: 'PE25', key: 'OCT01', cycle: 5 } }); expect(readPe('PK PE04-MAY01 C1-A')).toMatchObject({ kind: 'PK', cycle: 1, split: 'A' });
  });
});

describe('a batch that moved is found by both machines (owner 25-12-2026)', () => {
  const moved: Record<string, PeInfo> = { ...db, CH_1062: { ...db.CH_1062, now_machine: 'PE20' }, B22095: { ...db.B22095, now_machine: 'PE20' } }; const inf = (no: string) => moved[no] ?? null;
  it('chocolate: the machine it is on, and the one on its old slip', () => { for (const l of ['CH · PE20-DEC03 · C2', 'CH · PE10-DEC03-26 · C2', 'CH · PE20/PE10-DEC03 · C2']) expect(find(l, { info: inf }), l).toMatchObject({ hits: [{ id: only('CH_1062') }], sure: true }); });
  it('packet and batch too', () => {
    const p = [{ ...packets[0], now_machine: 'PE20' }], b = [{ ...batches[0], now_machine: 'PE20' }];
    for (const l of ['PK · PE20-DEC01 · C5', 'PK · PE04-DEC01 · C5']) expect(find(l, { packets: p }), l).toMatchObject({ hits: [{ id: U(51) }], sure: true });
    for (const l of ['CH · PE20-NOV01 · C6', 'CH · PE30-NOV01 · C6', 'PE20 · NOV 01', 'PE30 · NOV 01', 'PE20/PE30 · NOV 01', 'PE20/PE30-NOV01', 'PE20-NOV01', 'PE30-NOV01']) expect(find(l, { batches: b }), l).toMatchObject({ hits: [{ id: U(80) }], sure: true });
  });
  it('two batches with one name now: the person chooses, the number on a new slip decides', () => {
    const b = [{ ...batches[0], now_machine: 'PE20' }, { id: U(81), no: 'P1090', machine: 'PE20', run: 'NOV01-26', cycle: 6, chocolate: 'CH_1201' }];
    expect(find('CH · PE20-NOV01-26 · C6', { batches: b })).toMatchObject({ hits: [{ id: U(80) }, { id: U(81) }], sure: false });
    expect(find('CH PE20-NOV01-26 C6 CH-1201', { batches: b })).toMatchObject({ hits: [{ id: U(81) }], sure: true });
  });
  it('a block keeps its first machine: the batch that is on that machine now does not take its label', () => {
    const p: ScanPiece[] = [{ id: U(5), no: 'B1', type: 'block', machine: 'PE20', run: 'DEC01-26' }, { id: U(6), no: 'B2', type: 'block', machine: 'PE04', run: 'DEC01-26' }];
    const i = (no: string): PeInfo | null => (no === 'B1' ? { kind: 'block', no, id: 'x', machine: 'PE20', run: 'DEC01-26', cell: 7 } : { kind: 'block', no, id: 'y', machine: 'PE04', now_machine: 'PE20', run: 'DEC01-26', cell: 7 });
    expect(find('B · PE20-DEC01 · 07', { pieces: p, info: i })).toMatchObject({ hits: [{ id: U(5) }], sure: true });
  });
});

describe('never picked by itself when it is not certain', () => {
  it('two chocolates of one run: an old slip asks, the cycle on a new one tells them apart', () => {
    expect(find('CH · PE26-SEP01')).toMatchObject({ hits: [{ id: only('CH_1094') }, { id: only('CH_1097') }], sure: false });
    expect(find('CH · PE26-SEP01-26 · C4')).toMatchObject({ hits: [{ id: only('CH_1097') }], sure: true });
    expect(find('CH · PE26-SEP01-26 · C4', { info: () => null })).toMatchObject({ sure: false, ask: true });   // this phone does not know the cycles
    expect(find('CH · PE26-SEP01-26 · C9').hits).toEqual([]);
  });
  it('another year is another run', () => { expect(find('CH · PE10-DEC03-25 · C2').hits).toEqual([]); });
  it('a cell this phone does not know is asked, not guessed', () => { expect(find('B · PE04-DEC01-26 · C5 · 7', { info: () => null })).toMatchObject({ sure: false, ask: true }); });
  it('the old label of an issued half picks nothing, though its box is the half that stayed', () => {
    expect(find(`PEARLPKT|${U(51)}|PK · PE04-DEC01 · C5-A`)).toEqual({ hits: [], sure: false, note: OLD_HALF });
    expect(find(`https://pearllgd.com/scan?c=${encodeURIComponent(`PEARLPKT|${U(51)}|PK · PE04-DEC01 · C5-A`)}`).hits).toEqual([]);
  });
  it('a half by its code: B is the packet that stayed, A is only offered', () => {
    expect(find('PK · PE23-MAY02 · C2-B')).toMatchObject({ hits: [{ id: U(52) }], sure: true });
    const a = find('PK · PE23-MAY02 · C2-A'); expect(a.sure).toBe(false); expect(a.note).toMatch(/split/);
    expect(find('PK · PE23-MAY02 · C2').sure).toBe(false);   // printed before the split
    expect(find('PK · PE04-DEC01 · C5', { packets: [{ ...packets[0], split_seq: undefined }] }).sure).toBe(false);   // the halves are not known yet on this phone
  });
  it('a storage box, a challan and an unknown code say so', () => {
    expect(find('BOX-1').note).toMatch(/storage box/); expect(find(`PEARLJOB|laser|${U(9)}|LJ/00012`).note).toMatch(/already issued/); expect(find('hello').hits).toEqual([]);
  });
});

const hand = (id: string, nos: ScanPiece[], o: Partial<Handover> = {}) => ({ id, kind: 'laser', ref_no: null, sent_at: '', from: 'A', to: 'B', to_id: 'b', mine: true, what: null, count: nos.length, total_ct: null, pieces: nos.map((p) => ({ no: p.no, type: p.type, machine: p.machine, run: p.run })), ...o }) as Handover;
describe('Incoming finds the waiting lot', () => {
  const blocks = ['B22095', 'B22096'].map((n) => pieces.find((p) => p.no === n)!);
  const list = [hand('h1', [pieces[0]], { ref_no: 'LJ/00012' }), hand('h2', blocks, { kind: 'laser_return', send: { job_id: U(9) } as Handover['send'] }), hand('h3', [pieces[1]]), hand('h4', [pieces[2]])];
  const at = (l: string) => findHandovers(readScan(l), list, info);
  it('by slip, number, challan and job', () => {
    expect(at('CH · PE10-DEC03')).toMatchObject({ ids: ['h1'], sure: true }); expect(at('CH_1062').ids).toEqual(['h1']); expect(at('LJ/00012').ids).toEqual(['h1']);
    expect(at(`PEARLJOB|laser|${U(9)}|PK · PE04-DEC01 · C5-A`)).toMatchObject({ ids: ['h2'], sure: true });
  });
  it('after Separate the slip of the chocolate still finds its pieces', () => { expect(at('CH · PE04-DEC01-26 · C5')).toMatchObject({ ids: ['h2'], sure: true }); });
  it('two lots of one run are offered; the cycle decides', () => { expect(at('CH · PE26-SEP01')).toMatchObject({ ids: ['h3', 'h4'], sure: false }); expect(at('CH · PE26-SEP01-26 · C4')).toMatchObject({ ids: ['h4'], sure: true }); });
  it('an old issued-half label only offers, with a warning', () => { const f = at(`PEARLPKT|${U(51)}|PK · PE04-DEC01 · C5-A`); expect(f).toMatchObject({ ids: ['h2'], sure: false }); expect(f.note).toMatch(/check the pieces/); });
  it('a slip of today: by its number, and after Separate by its name', () => { expect(at('CH PE10-DEC03-26 C2 CH-1062')).toMatchObject({ ids: ['h1'], sure: true }); expect(at('CH PE04-DEC01-26 C5 CH-1300')).toMatchObject({ ids: ['h2'], sure: true }); });
  it('nothing waiting', () => { expect(at('CH · PE99-JAN01').ids).toEqual([]); });
});
