import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { jobFor, jobStand } from '../src/lib/laser';
import type { Boot } from '../src/lib/session';
import { onlyOne, pickedOr, staffFor, staffName, staffOf } from '../src/lib/staff';

const who = (id: string, name: string, role: string, owner = false) => ({ id, name, role, owner, shift: null });
const staff = [who('o', 'Owner', 'admin', true), who('a', 'Admin', 'admin'), who('l1', 'Laser Day', 'laser'), who('l2', 'Laser Night', 'laser'), who('p', 'Polish One', 'polish'), who('op', 'Lab Op', 'operator')];
const device = (area: string, roles: string[]) => ({ device: { id: 'd', label: area, site_id: 's', area }, people: staff.filter((x) => roles.includes(x.role)).map((x) => ({ ...x, has_pin: true })), staff } as unknown as Boot);
const devices = [device('lab', ['operator', 'admin']), device('admin', ['admin']), device('laser', ['laser', 'admin'])];

describe('site staff in pickers (0149)', () => {
  it('a Lab, Admin or Laser device still sees the polish operators, and pre-selects the only one', () => {
    for (const b of devices) { const l = staffFor(b, ['polish']); expect(l.map((p) => p.id), b.device.label).toEqual(['p']); expect(onlyOne(l)).toBe('p'); expect(pickedOr(l, 'gone')).toBe('p'); }
  });
  it('Transfer and Final list every department', () => { for (const b of devices) expect(new Set(staffOf(b).map((p) => p.role))).toEqual(new Set(['admin', 'laser', 'polish', 'operator'])); expect(staffName(devices[0], 'l2')).toBe('Laser Night'); });
  it('two people: nobody is chosen for you; the owner is never a worker', () => { const l = staffFor(devices[0], ['laser']); expect(l).toHaveLength(2); expect(onlyOne(l)).toBe(''); expect(staffFor(devices[0], ['admin']).map((p) => p.id)).toEqual(['a']); });
  it('a phone from before 0149 falls back to its own people', () => { expect(staffOf({ ...devices[1], staff: undefined }).map((p) => p.id)).toEqual(['o', 'a']); });
  it('the screens with a cross-department picker use the site list, not boot.people', () => {
    for (const f of ['laser/Send', 'laser/Resend', 'polish/Issue', 'laser/Transfer']) { const t = readFileSync(`src/components/${f}.tsx`, 'utf8'); expect(t, f).toMatch(/staff(Of|For)\(boot/); }
    expect(readFileSync('src/app/final/page.tsx', 'utf8')).toMatch(/staffOf\(boot\)/);
    const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
    // a list or name built on boot.people (map / filter) belongs only to sign-in, signing and the "no PIN yet" check
    expect(walk('src').filter((f) => /boot\??\.people(\s*\?\?\s*\[\])?\)?\s*\.(map|filter)\(/.test(readFileSync(f, 'utf8'))).map((f) => f.split('/').pop()).sort()).toEqual(['AdminDesk.tsx', 'SignOff.tsx']);
  });
});

describe('laser job status (0149)', () => {
  const job = { outside: false } as never; const out = { outside: true } as never;
  it('waits for the laser, then says who accepted', () => {
    expect(jobStand(job, { status: 'pending_receipt', to: 'Laser Day' }, undefined)?.text).toBe('Waiting for Laser approval');
    expect(jobStand(job, null, { by: 'Laser Night' })?.text).toBe('Accepted · Laser Night');
    expect(jobFor({ outside: false, to: 'Laser Night' }, { by: 'Laser Night' })).toBeNull(); expect(jobFor({ outside: false, to: 'Laser Day' }, { by: 'Laser Night' })).toBe('Laser Day'); expect(jobFor({ outside: false, to: 'Laser Day' }, undefined)).toBe('Laser Day');
    expect(jobStand(job, { status: 'rejected' }, undefined)?.tone).toBe('no'); expect(jobStand(out, null, undefined)).toBeNull();
  });
});
