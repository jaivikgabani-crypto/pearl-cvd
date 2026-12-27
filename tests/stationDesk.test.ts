import { describe, expect, it } from 'vitest';
import { DESK_PLACES, deskOf, STATION_ROUTES, stationAllows } from '../src/lib/desk';
import { DEPT_KINDS, ofKinds } from '../src/lib/handover';
import type { Boot, PersonSession } from '../src/lib/session';

const boot = (area: Boot['device']['area'] = null, owner = false): Boot => ({ device: { id: 'd', label: 'Lab phone', site_id: 's', mode: 'shared', area },
  site: { id: 's', code: 'PE', name: 'Pearl' }, server_time: '', people: [{ id: 'p', name: 'X', role: 'polish', owner, pin_hash: null, has_pin: true, locked_until: null }] });
const who = (role: PersonSession['role']): PersonSession => ({ id: 'ps', personId: 'p', name: 'X', role, expiresAt: '', offline: false });

describe('station desk (audit P1-8)', () => {
  it('a station role gets its own desk on any device area', () => {
    expect(deskOf(who('polish'), boot('lab'))).toBe('polish');
    expect(deskOf(who('laser'), boot('polish'))).toBe('laser');
    expect(deskOf(who('supervisor'), boot('laser'))).toBe('laser');   // everyone else still follows the device
    expect(deskOf(who('operator'), boot(null))).toBe('lab');
  });
  it('one route table for laser and polish; the board of the other station is refused by the server, so it is not theirs', () => {
    for (const st of ['laser', 'polish'] as const) {
      for (const p of ['/', `/${st}`, `/${st}?job=1`, '/sync', '/scan', '/help', '/receive', '/packet?id=1', '/maintenance', '/more', '/labels/packet'])
        expect(stationAllows(st, p), `${st} ${p}`).toBe(true);
      for (const p of [st === 'laser' ? '/polish' : '/laser', st === 'laser' ? '/polish?job=1' : '/laser?issue=1', '/boxes', '/machines', '/machine', '/stock', '/final', '/cylinders', '/batches', '/admin', '/laserx'])
        expect(stationAllows(st, p), `${st} ${p}`).toBe(false);
    }
    expect(STATION_ROUTES).not.toContain('/final');
  });
  it("the station desks' bottom bar has no place the table refuses", () => {
    for (const st of ['laser', 'polish'] as const) for (const h of DESK_PLACES[st]) expect(stationAllows(st, h)).toBe(true);
  });
});

describe('Incoming by department', () => {
  const l = (['laser', 'polish', 'transfer', 'laser_return', 'polish_return', 'vault', 'owner'] as const).map((kind) => ({ kind }));
  it('/laser shows laser hand-overs, /polish polish ones, no filter shows all', () => {
    expect(ofKinds(l, DEPT_KINDS.laser).map((x) => x.kind)).toEqual(['laser', 'laser_return', 'vault']);
    expect(ofKinds(l, DEPT_KINDS.polish).map((x) => x.kind)).toEqual(['polish', 'polish_return']);
    expect(ofKinds(l)).toHaveLength(7);
    // a lot the laser sent to polish is on both pages (0157)
    expect(ofKinds([{ kind: 'polish' as const, send: {} }], DEPT_KINDS.laser)).toHaveLength(1);
  });
});
