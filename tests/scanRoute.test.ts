import { describe, expect, it } from 'vitest';
import { scanRoute } from '../src/lib/scanRoute';

describe('scanRoute', () => {
  const piece = { type: 'chocolate' as const, id: 'c1', no: 'CH_1', laser_job_id: 'lj1' };
  it('a handover waiting for me opens the Accept card first', () => {
    expect(scanRoute({ ...piece, handover_id: 'h1' }, 'laser', false)).toBe('/receive?h=h1');
    expect(scanRoute({ ...piece, handover_id: 'h1' }, 'admin', true)).toBe('/receive?h=h1');
  });
  it('the role opens its own job', () => {
    expect(scanRoute(piece, 'laser', false)).toBe('/laser?job=lj1');
    expect(scanRoute({ ...piece, laser_job_id: undefined, polish_job_id: 'pj1' }, 'polish', false)).toBe('/polish?job=pj1');
    expect(scanRoute(piece, 'polish', false)).toBe('/piece?q=CH_1');
  });
  it('the owner only gets read-only views', () => {
    expect(scanRoute(piece, 'admin', true)).toBe('/piece?q=CH_1');
    expect(scanRoute({ type: 'batch', id: 'b1', no: 'P1', laser_job_id: 'lj1' }, 'admin', true)).toBe('/batch?id=b1');
  });
  it('machines and packets', () => {
    expect(scanRoute({ type: 'machine', id: 'm', no: 'PE01', code: 'PE01' }, 'operator', false)).toBe('/machine?code=PE01');
    expect(scanRoute({ type: 'packet', id: 'x', no: 'PKT-3' }, 'laser', false)).toBe('/boxes?box=x');
  });
});
