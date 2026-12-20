import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { duplicateTargets, expandFiles, fileNumber, type ImageTarget, matchImages, standardName } from '../src/lib/bulkImages';
import { PKT_COLS, PURCHASE_COLS, pktTemplate, purchaseTemplate } from '../src/lib/templates';
import { parseSheetDate, parseSizeGroup, readXlsxRows, rowsByHeader, sheetDate, templateXlsx, writeXlsx } from '../src/lib/xlsx';
import { crc32, makeZip, readZip } from '../src/lib/zip';

/** a zip with DEFLATE entries, like Windows / macOS / phones make */
function deflatedZip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const parts: Buffer[] = []; const central: Buffer[] = []; let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name); const comp = deflateRawSync(f.data); const crc = crc32(f.data);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(f.data.length, 22); h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(f.data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, name, comp); central.push(c, name); off += 30 + name.length + comp.length;
  }
  const cs = Buffer.concat(central); const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10);
  e.writeUInt32LE(cs.length, 12); e.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...parts, cs, e]));
}

describe('zip', () => {
  it('round-trips stored entries and reads deflated ones', async () => {
    const z = makeZip([{ name: 'a.txt', data: 'hello' }, { name: 'dir/b.bin', data: new Uint8Array([1, 2, 3]) }]);
    const r = await readZip(z);
    expect(r.map((x) => x.name)).toEqual(['a.txt', 'dir/b.bin']);
    expect(new TextDecoder().decode(r[0].data)).toBe('hello');
    const d = await readZip(deflatedZip([{ name: '1.jpg', data: new TextEncoder().encode('x'.repeat(500)) }]));
    expect(d[0].data.length).toBe(500);
  });
});

describe('xlsx templates', () => {
  it('purchase template: headers are exactly the importer columns, examples are skipped on import', async () => {
    const t = purchaseTemplate('seed', '2026-12-20');
    const rows = await readXlsxRows(templateXlsx(t));
    expect(rows[0].slice(0, PURCHASE_COLS.length)).toEqual(PURCHASE_COLS.map((c) => c.header));
    expect(rows[1]).toContain('20-Dec-2026'); expect(rows[1]).toContain('10x10'); expect(rows[2]).toContain('15x15');
    const { records, missing } = rowsByHeader(rows, PURCHASE_COLS);
    expect(missing).toEqual([]); expect(records).toEqual([]);
  });
  it('reads a filled sheet by header, any column order, with brackets / case ignored', async () => {
    const file = writeXlsx([{ name: 'Instructions', rows: [['x']] }, { name: 'Seeds', rows: [['lot no', 'HEIGHT', 'weight (ct)', 'Size group'], ['S10', '1.46', 1.33, '15x15'], [], ['S11', '', '0.9', '']] }]);
    const { records } = rowsByHeader(await readXlsxRows(file), PURCHASE_COLS);
    expect(records.map((r) => [r.lot, r.height, r.weight, r.group, r._row])).toEqual([['S10', '1.46', '1.33', '15x15', '2'], ['S11', '', '0.9', '', '4']]);
  });
  it('reports a missing required column', () => {
    expect(rowsByHeader([['Length (mm)', 'Lot no'], ['1', 'S1']], PURCHASE_COLS).missing).toEqual(['Weight (ct)']);
  });
  it('PKT template lists the real cells and imports by Cell', async () => {
    const rows = await readXlsxRows(templateXlsx(pktTemplate('CH_12', [{ cell_no: 1, piece_no: 'S1' }, { cell_no: 2, piece_no: 'B7' }])));
    expect(rows[0].slice(0, PKT_COLS.length)).toEqual(['Cell', 'Piece', 'Cts', 'L', 'W', 'H']);
    const filled = rows.map((r, i) => (i === 3 ? [r[0], r[1], '0.55', '6.1', '6.0', '1.2'] : r));
    const { records } = rowsByHeader(filled, PKT_COLS);
    expect(records.filter((r) => r.weight).map((r) => [r.cell, r.weight])).toEqual([['2', '0.55']]);
  });
  it('reads shared strings and CSV-style aliases', async () => {
    const xml = (s: string) => new TextEncoder().encode(s);
    const z = makeZip([
      { name: 'xl/workbook.xml', data: xml('<workbook><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>') },
      { name: 'xl/_rels/workbook.xml.rels', data: xml('<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>') },
      { name: 'xl/sharedStrings.xml', data: xml('<sst><si><t>cell</t></si><si><t>cts</t></si><si><r><t>A&amp;</t></r><r><t>B</t></r></si></sst>') },
      { name: 'xl/worksheets/sheet1.xml', data: xml('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2"><v>3</v></c><c r="B2" t="s"><v>2</v></c><c r="C2"><v>0.5</v></c></row></sheetData></worksheet>') }]);
    const rows = await readXlsxRows(z);
    expect(rows).toEqual([['cell', '', 'cts'], ['3', 'A&B', '0.5']]);
    expect(rowsByHeader(rows, PKT_COLS).records[0]).toMatchObject({ cell: '3', weight: '0.5' });
  });
  it('dates and size groups', () => {
    expect(parseSheetDate('20-Dec-2026')).toBe('2026-12-20'); expect(parseSheetDate('5-sept-2026')).toBe('2026-09-05');
    expect(parseSheetDate('20/12/2026')).toBe('2026-12-20'); expect(parseSheetDate('46376')).toBe('2026-12-20'); expect(parseSheetDate('x')).toBeNull();
    expect(sheetDate('2026-01-05')).toBe('05-Jan-2026');
    expect(parseSizeGroup('10x10')).toEqual([10, 10]); expect(parseSizeGroup('15/15')).toEqual([15, 15]); expect(parseSizeGroup('20 × 20')).toEqual([20, 20]);
    expect(parseSizeGroup('big')).toBeNull();
  });
});

describe('bulk images', () => {
  const t = (no: number, code: string, name: string): ImageTarget => ({ key: String(no), no, code, name });
  const targets = [t(1, 'S3684', 'S10-0001'), t(2, 'S3685', 'S10-0002'), t(3, 'B22408', 'S10-0003'), t(12, 'S3700', 'S10-0012')];
  const f = (name: string) => new File([new Uint8Array([1])], name, { type: 'image/jpeg' });
  it('reads the piece number from simple names', () => {
    expect(fileNumber('1.jpg')).toBe(1); expect(fileNumber('03.jpeg')).toBe(3); expect(fileNumber('1 (1).jpg')).toBe(1);
    expect(fileNumber('12(2).png')).toBe(12); expect(fileNumber('B (3).png')).toBe(3); expect(fileNumber(' piece 12 .webp')).toBe(12); expect(fileNumber('photo.heic')).toBeNull();
  });
  it('matches by code first, then number; flags duplicates and unmatched', () => {
    const m = matchImages([f('1.jpg'), f('S3685.jpg'), f('s10-0012.JPG'), f('b22408.heic'), f('01 (1).jpg'), f('99.jpg')], targets);
    expect(m.map((x) => [x.target, x.how])).toEqual([['1', 'number'], ['2', 'code'], ['12', 'code'], ['3', 'code'], ['1', 'number'], [null, 'none']]);
    expect([...duplicateTargets(m)]).toEqual(['1']);
  });
  it('standard names', () => {
    expect(standardName('s10', '0001')).toBe('S10-0001');
    expect(standardName('B', 'PE04', 'MAY01-26', '01')).toBe('B-PE04-MAY01-26-01');
    expect(standardName('B', null, 'PE04/MAY 01', '1')).toBe('B-PE04-MAY-01-1');
  });
  it('opens a zip folder and skips non-images', async () => {
    const z = deflatedZip([{ name: 'lot/1.jpg', data: new Uint8Array([1, 2]) }, { name: 'lot/readme.txt', data: new Uint8Array([1]) }, { name: '__MACOSX/lot/._1.jpg', data: new Uint8Array([0]) }]);
    const { images, skipped } = await expandFiles([new File([z as BlobPart], 'lot.zip', { type: 'application/zip' }), f('2.png'), new File(['x'], 'notes.pdf')]);
    expect(images.map((i) => [i.name, i.type])).toEqual([['1.jpg', 'image/jpeg'], ['2.png', 'image/jpeg']]);
    expect(skipped).toEqual(['readme.txt', 'notes.pdf']);
  });
});

describe('photo store path', async () => {
  const { PHOTO_PATH } = await import('../src/lib/s3');
  it('accepts old paths and standard-named ones, nothing else', () => {
    const id = '0b6f2c1e-6a7d-4c1b-9a51-6b1f9a0d2e11';
    expect(PHOTO_PATH.test(`SURAT/2026/12/${id}.jpg`)).toBe(true);
    expect(PHOTO_PATH.test(`SURAT/2026/12/S10-0001_${id}.jpg`)).toBe(true);
    expect(PHOTO_PATH.test(`SURAT/2026/12/S10-0001.jpg`)).toBe(false);
    expect(PHOTO_PATH.test(`SURAT/2026/12/../x_${id}.jpg`)).toBe(false);
    expect(PHOTO_PATH.test(`SURAT/2026/12/s10_${id}.jpg`)).toBe(false);
  });
});
