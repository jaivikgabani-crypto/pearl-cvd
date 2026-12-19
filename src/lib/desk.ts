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
  // the device decides (owner 09-12-2026): a laser phone opens the laser desk for whoever signs in
  if (boot?.device.area) return boot.device.area;
  if (person.role === 'laser') return 'laser';
  if (person.role === 'polish') return 'polish';
  if (person.role === 'admin') return boot?.people.find((p) => p.id === person.personId)?.owner ? 'owner' : 'admin';
  return 'lab';
}

/** the places on the bottom bar, in order, for each desk (only those the person has the right for are shown; the rest stay under More) */
export const DESK_PLACES: Record<Desk, string[]> = {
  laser: ['/', '/laser', '/stock'],   // laser only Laser (owner 19-12-2026, PR #3: the polish board is locked to it)
  polish: ['/', '/polish', '/stock'],
  lab: ['/', '/machines', '/batches', '/laser', '/stock'],
  admin: ['/', '/machines', '/batches', '/laser', '/polish', '/stock'],   // owner 09-12-2026: the admin does every task; Admin is under More
  owner: ['/', '/machines', '/batches', '/laser', '/polish', '/stock'],
};
