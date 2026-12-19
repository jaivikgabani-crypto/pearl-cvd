import { describe, expect, it } from 'vitest';
import { mayAct } from '../src/lib/desk';

// owner 19-12-2026: who may use the /laser and /polish action buttons (the /machine floor screen is not gated by this)
describe('Laser / Polish page actions', () => {
  it('admin and Shift Incharge (supervisor) do the lab side of both', () => {
    for (const role of ['admin', 'supervisor']) for (const k of ['laser.issue', 'laser.receive', 'polish.work', 'transfer.dept']) expect(mayAct(role, false, k)).toBe(true);
  });
  it('the owner only looks, whatever the role', () => {
    for (const k of ['laser.issue', 'laser.receive', 'polish.work']) expect(mayAct('admin', true, k)).toBe(false);
  });
  it('a CVD operator only looks on /laser and /polish', () => {
    for (const k of ['laser.issue', 'laser.receive', 'polish.work']) expect(mayAct('operator', false, k)).toBe(false);
  });
  it('laser does only laser work, polish only polish work', () => {
    expect(mayAct('laser', false, 'laser.receive')).toBe(true); expect(mayAct('laser', false, 'polish.work')).toBe(false);
    expect(mayAct('polish', false, 'polish.work')).toBe(true); expect(mayAct('polish', false, 'laser.issue')).toBe(false);
  });
});
