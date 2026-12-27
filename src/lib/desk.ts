// Working screen per person (owner 08-12-2026): the home screen and the bottom bar follow what the person does.
import type { Boot, PersonSession } from './session';

export type Desk = 'laser' | 'polish' | 'lab' | 'admin' | 'owner';
export const DESK_LABEL: Record<Desk, string> = { laser: 'Laser', polish: 'Polish', lab: 'Lab', admin: 'Admin', owner: 'Owner' };

/** device area first; otherwise: laser person → laser desk, polish person → polish desk, operator / supervisor / viewer → lab, admin → admin desk, the owner → owner desk */
/** the owner (an admin flagged as owner): watches the floor but does not do floor work (owner 15-12-2026: "owner does not add
 * readings, report defects or shut down the machine") */
/** may this role do a Laser / Polish page action (owner 19-12-2026)? The owner and lab operators only look; the laser role does
 *  only laser.* work, the polish role only polish.* work; admin and shift incharge (supervisor) do the lab side of both. */
export const mayAct = (role: string | undefined, owner: boolean, perm: string) =>
  !owner && (role === 'admin' || role === 'supervisor' || (role === 'laser' && perm.startsWith('laser.')) || (role === 'polish' && perm.startsWith('polish.')));
export const isOwner = (person: PersonSession | null, boot: Boot | null) => !!person && !!boot?.people.find((p) => p.id === person.personId)?.owner;

export function deskOf(person: PersonSession | null, boot: Boot | null): Desk {
  if (!person) return 'lab';
  // a laser / polish person always gets their station's desk, on any device (audit P1-8, 21-12-2026: a polish person on a Lab phone
  // landed on an empty greeting with no Polish place); they are locked to that station anyway (stationOf)
  const st = stationOf(person, boot); if (st) return st;
  // otherwise the device decides (owner 09-12-2026): a laser phone opens the laser desk for whoever signs in
  if (boot?.device.area) return boot.device.area;
  if (person.role === 'laser') return 'laser';
  if (person.role === 'polish') return 'polish';
  if (person.role === 'admin') return boot?.people.find((p) => p.id === person.personId)?.owner ? 'owner' : 'admin';
  return 'lab';
}

/** the places on the bottom bar, in order, for each desk (only those the person has the right for are shown; the rest stay under More) */
export const DESK_PLACES: Record<Desk, string[]> = {
  laser: ['/', '/laser'],   // laser only Laser (owner 19-12-2026, PR #3); locked to its workspace (owner 20-12-2026)
  polish: ['/', '/polish'],
  lab: ['/', '/machines', '/batches', '/laser', '/stock'],
  admin: ['/', '/machines', '/batches', '/laser', '/polish', '/stock'],   // owner 09-12-2026: the admin does every task; Admin is under More
  owner: ['/', '/machines', '/batches', '/laser', '/polish', '/stock'],
};

/** the laser and polish roles are locked to their own workspace (owner 20-12-2026): their station, or null for everyone else */
export const stationOf = (person: PersonSession | null, boot: Boot | null): 'laser' | 'polish' | null =>
  !person || isOwner(person, boot) ? null : person.role === 'laser' ? 'laser' : person.role === 'polish' ? 'polish' : null;
/** ONE route table for both station roles (audit P1-8 + F2–F5, 21-12-2026), the same for laser and polish: Today, both stations (their own
 *  to work, the other to look at — actions there are gated by mayAct), and the shared screens. The bottom bar and More list only these,
 *  so no tap ever bounces; a page outside it opened by URL goes to the station with a one-line notice (AppShell). */
export const STATION_ROUTES = ['/laser', '/polish', '/receive', '/packet', '/maintenance', '/sync', '/scan', '/help', '/more',
  // screens the station pages link to: challan, packet / piece labels, the piece page, device sign-in
  '/challan', '/pktlabel', '/labels', '/boxlabels', '/piece', '/setup', '/load'] as const;   // /load: waiting times and machine load (0173)
/** who opens /boxes (owner 27-12-2026): Admin, Owner and Shift Incharge. Everyone reads and prints a packet on /packet */
export const mayBoxes = (person: PersonSession | null, boot: Boot | null) => isOwner(person, boot) || person?.role === 'admin' || person?.role === 'supervisor';
/** an old link to a packet on /boxes still opens it, for everyone: /packet?… ; null = it is about the boxes themselves */
export const packetLink = (search: string) => { const q = new URLSearchParams(search); const no = q.get('no'); if (q.get('box')) { q.set('id', q.get('box')!); q.delete('box'); return `/packet?${q}`; } return no && /^PKT/i.test(no) ? `/packet?${q}` : null; };
/** the other station's own board: the server gives it only to its people (audit 25-12-2026: it stood on "Loading…"), so it opens their own */
const OTHER = { laser: '/polish', polish: '/laser' } as const;
const under = (path: string, p: string) => path === p || path.startsWith(`${p}/`) || path.startsWith(`${p}?`);
export const stationAllows = (station: 'laser' | 'polish', path: string) =>
  path === '/' || !under(path, OTHER[station]) && STATION_ROUTES.some((p) => under(path, p));
