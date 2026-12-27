import { describe, expect, it } from 'vitest';
import { dimsText, LASER_PLAN, mayPlanLaser, molyLine, packetQr, qrPayload, slipDate, startQr, startWhen } from '../src/lib/labels';
import { normalizeScan } from '../src/lib/shortcode';

describe('label QR (50 × 30 mm)', () => {
  const it1 = { no: '221126/10/10/1.21-2.00/SC01/PS274_24', barcode: '1000003678', weight: 3.11, length: 9.8, width: 9.6, height: 1.46 };
  it('holds the short code, else the barcode: fewer, larger modules (owner 27-12-2026)', () => {
    expect(qrPayload(it1)).toBe('1000003678'); expect(qrPayload({ ...it1, code: 'S3678' })).toBe('S3678'); expect(qrPayload({ no: 'CH_1060', barcode: '2000001060', code: 'C1060' })).toBe('CH_1060');
    expect(dimsText(it1)).toBe('9.80 × 9.60 × 1.46');
  });
  it('a scanned QR opens the piece by its barcode; plain codes stay as they are', () => {
    expect(normalizeScan(qrPayload(it1))).toBe('1000003678'); expect(normalizeScan('PEARL|1000003678|221126/10/10/1.21-2.00/SC01/PS274_24|3.11ct|9.80x9.60x1.46mm')).toBe('1000003678');
    expect(normalizeScan(' B3462 ')).toBe('B3462');
    // guns on other keyboard layouts type | as ~ (owner's office PC)
    expect(normalizeScan('PEARL~1000003679~221126/10/10/2.01-3.00/SC01/PS274_25~3.03ct~9.40x9.34x2.02mm')).toBe('1000003679');
    expect(normalizeScan('pearl\\1000003679\\x')).toBe('1000003679');
  });
});

describe('packet slip (owner 21-12-2026)', () => {
  it('the short name is plain letters: CH PE##-MMMNN, by the machine it is on', () => {
    expect(packetQr('PE10', 'PE10/DEC03-26')).toBe('CH PE10-DEC03');
    expect(packetQr('PE04', 'MAY01-26')).toBe('CH PE04-MAY01');
    expect(packetQr('PE01', 'PE03/NOV02-26')).toBe('CH PE01-NOV02');
  });
  it('SD date is DD/MM/YY in factory time', () => { expect(slipDate('2026-12-20T20:48:00Z')).toBe('21/12/26'); expect(slipDate(null)).toBe('—'); });
  it('laser plan: operator, shift incharge, admin; never the owner', () => {
    expect(['operator', 'supervisor', 'admin'].every((r) => mayPlanLaser(r))).toBe(true);
    expect(mayPlanLaser('admin', true)).toBe(false); expect(mayPlanLaser('laser')).toBe(false); expect(mayPlanLaser('polish')).toBe(false);
    expect(LASER_PLAN).toEqual(['Separate', 'Side DLC', 'Same Ht Facing', 'Seed Remove']);
  });
});

describe('cycle start label (owner 21-12-2026)', () => {
  it('start time reads DD/MM/YY · HH:MM AM', () => { expect(startWhen('2026-12-20T20:00:00Z')).toBe('21/12/26 · 01:30 AM'); });
  it('moly line is compact', () => {
    expect(molyLine([{ kind: 'flat', diameter: 80, thickness: 4 }])).toBe('4MM Flat 80Ø');
    expect(molyLine([], '80*4(F)')).toBe('80*4(F)'); expect(molyLine(null, null)).toBeNull();
  });
  it('QR names the machine and its batch, short; it opens the machine', () => { expect(startQr('PE23')).toBe('PE23'); expect(startQr('PE23', 'P1120')).toBe('PE23 P1120'); expect(normalizeScan('PE23 P1120')).toBe('PE23'); expect(normalizeScan('https://pearllgd.com/scan?c=PE23&batch=P1120')).toBe('PE23'); });
});
