import { describe, expect, it } from 'vitest';
import type { OutboxItem } from '../src/lib/db';
import { bandFor, type Laser, lossText, parsePasted, photoNumber, projectLaser } from '../src/lib/laser';

const bands = [
  { id: 'a', label: '10/10/0.01-1.20', length: 10, width: 10, min: 0.01, max: 1.2 },
  { id: 'b', label: '10/10/1.21-2.00', length: 10, width: 10, min: 1.21, max: 2.0 },
  { id: 'c', label: '20/20/1.21-2.00', length: 20, width: 20, min: 1.21, max: 2.0 },
  { id: 'd', label: '10/10/4.01-5.00', length: 10, width: 10, min: 4.01, max: 5.0 },
];
describe('laser helpers', () => {
  it('photo names B (3).jpg, b3.jpeg, S(1) are matched to rows', () => {
    expect(photoNumber('B (3).jpg', 'B')).toBe(3);
    expect(photoNumber('IMG b12.jpeg', 'B')).toBe(12);
    expect(photoNumber('S(1).JPG', 'S')).toBe(1);
    expect(photoNumber('S (1).jpg', 'B')).toBeNull();
    expect(photoNumber('photo.jpg', 'B')).toBeNull();
  });
  it('Excel paste: tab or semicolon, comma decimals, header skipped', () => {
    expect(parsePasted('Cts\tL\tW\tH\n5,77\t9.9\t9.7\t4.43\n6.10;9.8;9.6;4.50')).toEqual([
      { weight: '5.77', length: '9.9', width: '9.7', height: '4.43' }, { weight: '6.10', length: '9.8', width: '9.6', height: '4.50' }]);
  });
  it('size band from height prefers 10/10 (1.46 → 10/10/1.21-2.00; 4.43 → 10/10/4.01-5.00)', () => {
    expect(bandFor(1.46, bands)?.label).toBe('10/10/1.21-2.00');
    expect(bandFor(4.43, bands)?.label).toBe('10/10/4.01-5.00');
    expect(bandFor(9, bands)).toBeUndefined();
  });
  it('loss text', () => { expect(lossText(140.145, 107.32)).toBe('32.825 ct (23.42 %)'); });
});

describe('offline laser projection', () => {
  const base: Laser = { server_time: '', pending: [], operators: [{ id: 'op', name: 'Ravi' }], parties: [], locations: [], alert_hours: 24, bands, colors: [], stress: [],
    chocolates: [['ch1', 'CH_140', '5000000139', 159.71, 72, 72, 4.6, true, 'PE20/P00072', 'C140']] };
  const item = (kind: string, payload: Record<string, unknown>, t = 0): OutboxItem => ({ client_id: `${kind}${t}`, kind, payload, device_time: new Date(t).toISOString(),
    person_session_id: 'ps', status: 'pending', attempts: 0, created_at: t });
  it('an issued chocolate leaves the available list and appears as a pending job; receiving clears it', () => {
    const issue = item('laser.issue', { job_id: 'j1', operation: 'pkt', person_id: 'op', pieces: [{ input_id: 'i1', piece_type: 'chocolate', piece_id: 'ch1', piece_no: 'CH_140', code: 'C140', weight: 159.71 }] }, 1);
    let l = projectLaser(base, [issue]);
    expect(l.chocolates).toHaveLength(0);
    expect(l.pending[0]).toMatchObject({ id: 'j1', job_no: null, to: 'Ravi', input_weight: 159.71 });
    expect(l.pending[0].inputs[0].id).toBe('i1');
    l = projectLaser(base, [issue, item('laser.receive_pkt_chocolate', { job_id: 'j1', input_id: 'i1', rows: [] }, 2)]);
    expect(l.pending).toHaveLength(0);
  });
});
