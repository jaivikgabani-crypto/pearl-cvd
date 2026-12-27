import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { qrPath } from '../src/components/Qr';
import { boxTitle, byRole, rememberBoxes, roleOf } from '../src/lib/boxRole';
import { startsLabel } from '../src/lib/gun';
import { packetGroup, packetNo } from '../src/lib/pickPieces';

// PR #153 (0180): the vault, the packet scan, the gun, the QR
describe('vault boxes go by role, not by number', () => {
  it('name first; the role names a box without one', () => {
    expect([boxTitle({ box_no: 'BOX-9', name: null, role: 'loading' }), boxTitle({ box_no: 'BOX-2', name: 'Front tray', role: 'laser' }), boxTitle({ box_no: 'BOX-7' })]).toEqual(['Loading Box', 'Front tray', 'BOX-7']);
    rememberBoxes([{ box_no: 'BOX-5', name: null, role: 'loading' }, { box_no: 'PKT-1', role: null, purpose: 'packet' }]); expect([roleOf('BOX-5'), roleOf('BOX-99'), roleOf(null)]).toEqual(['loading', null, null]);
    expect([{ box_no: 'BOX-5', role: 'loading' as const }, { box_no: 'BOX-2', role: 'laser' as const }, { box_no: 'BOX-1', role: 'hold_laser' as const }].sort(byRole).map((b) => b.box_no)).toEqual(['BOX-1', 'BOX-2', 'BOX-5']);
  });
});
describe('make a batch', () => {
  it('reads a packet number typed or scanned, short or the old long code', () => {
    for (const q of ['PKT-43', 'pkt 43', 'PKT43', 'PEARLBOX|7b0c5e10-66aa-4c1e-9b0d-1a5e00000099|PKT-43', 'https://pearllgd.com/scan?c=PEARLBOX%7C7b0c5e10-66aa-4c1e-9b0d-1a5e00000099%7CPKT-43']) expect(packetNo(q), q).toBe('PKT-43');
    for (const q of ['CH_1060', 'PE20-MAY03', 'B3462', '']) expect(packetNo(q), q).toBeNull();
    expect(typeof packetGroup).toBe('function');
  });
  it('the gun: the first letter of a label starts a scan, a shortcut does not', () => {
    const k = (key: string, o = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, ...o }) as KeyboardEvent;
    expect([startsLabel(k('P')), startsLabel(k('3')), startsLabel(k('Enter')), startsLabel(k('p', { ctrlKey: true }))]).toEqual([true, true, false, false]);
  });
});
describe('label QR (Brother 62 × 28.9 mm)', () => {
  it('one jet black vector path, crisp, exact colour', () => {
    const src = readFileSync('src/components/Qr.tsx', 'utf8'); for (const t of ['#000000', 'crispEdges', 'exact']) expect(src).toContain(t); expect(src).not.toMatch(/<canvas|<img|toDataURL/);
    const short = qrPath('PKT-43', 0), long = qrPath('PEARLBOX|7b0c5e10-66aa-4c1e-9b0d-1a5e00000099|PKT-43', 0); expect(short.size).toBe(21); expect(long.size).toBeGreaterThan(30);   // fewer, larger modules
  });
  it('no label draws its own QR', () => { for (const f of ['src/app/labels/page.tsx', 'src/app/labels/start/page.tsx', 'src/app/labels/packet/page.tsx', 'src/app/boxlabels/page.tsx', 'src/components/labels/LotLabel.tsx']) expect(readFileSync(f, 'utf8'), f).not.toMatch(/from 'qrcode'/); });
});
