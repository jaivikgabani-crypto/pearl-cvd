// "From → To · For" (owner 23-12-2026): every move of pieces says it the same way, on the scan answer, the Issue screens, Incoming, the Register,
// the challan and the history. The real box is known only live, at Issue; a record made earlier says "Lab Office". No screen code here.
import type { Handover } from './handover';

export interface Route { from: string; to: string; purpose?: string | null }
export const LAB = 'Lab Office';
export const place = (where: string, who?: string | null) => (who ? `${where} (${who})` : where);
/** the box a lot is taken from; in no box = the Lab Office itself */
export const boxPlace = (box?: string | null) => (box === 'BOX-1' ? 'BOX-1 (Hold for laser)' : box === 'BOX-2' ? 'BOX-2 (Laser box)' : box || LAB);
/** where a picked list comes from: "BOX-1 (Hold for laser) + Lab Office" */
export const boxPlaces = (boxes: (string | null | undefined)[]) => [...new Set(boxes.map(boxPlace))].join(' + ') || LAB;
export const routeText = (r: Route) => `From: ${r.from} → To: ${r.to}${r.purpose ? ` · For: ${r.purpose}` : ''}`;

export const VAULT = 'Lab Office Vault';
/** a hand-over: which way it goes, who gives, who takes, what for */
export function handRoute(h: Pick<Handover, 'kind' | 'from' | 'to' | 'what' | 'send' | 'gate'>): Route {
  const laser = place(h.send?.outside ? 'Outside laser' : 'Laser', h.from), done = h.send?.processes?.length ? h.send.processes.join(' + ') : null;
  if (h.gate === 'polish') return { from: laser, to: 'Polish', purpose: `Approval by ${h.to ?? 'a Shift Incharge or an Admin'}` };
  switch (h.kind) {
    case 'laser': return { from: place(LAB, h.from), to: place('Laser', h.to), purpose: h.what?.split(', ').join(' + ') || 'Laser work' };
    case 'polish': return { from: h.send ? laser : place(LAB, h.from), to: place('Polish', h.to), purpose: ['Polish', h.what && !/^back from/i.test(h.what) ? h.what.toLowerCase() : null].filter(Boolean).join(', ') };
    case 'transfer': return { from: h.from ?? '—', to: place(h.what?.replace(/^To /, '') || 'Department', h.to), purpose: 'Department transfer' };
    case 'owner': return { from: place('Final', h.from), to: place('Owner', h.to), purpose: h.what?.replace(/^For /, 'Final issue, ') || 'Final issue' };
    case 'laser_return': return { from: laser, to: place(LAB, h.to), purpose: ['Back in stock', done ? `${done} done` : null].filter(Boolean).join(', ') };
    case 'polish_return': return { from: place('Polish', h.from), to: place(VAULT, h.to), purpose: 'Check and store after polish' };
    default: return { from: place('Laser', h.from), to: place(VAULT, h.to), purpose: 'Keep unused stock for the laser' };
  }
}
const AT: Record<string, string> = { at_laser: 'Laser', at_polish: 'Polish', issued: 'Owner' };
/** a line of a piece's history, when it moved between stations; null when it did not */
export function eventRoute(e: { event_type?: string | null; from_status?: string | null; to_status?: string | null; ref_table?: string | null }): Route | null {
  const ref = /laser/.test(e.ref_table ?? '') ? 'Laser' : /polish/.test(e.ref_table ?? '') ? 'Polish' : null, t = e.event_type;
  const to = AT[e.to_status ?? ''] ?? (t === 'sent_to_polish' ? 'Polish' : t === 'issued_to_owner' ? 'Owner' : t === 'issued' ? ref : null);
  const from = AT[e.from_status ?? ''] ?? (t === 'polished' ? 'Polish' : t === 'received' || t === 'faced' || t === 'laser_cancelled' ? (ref ?? (t === 'received' ? null : 'Laser')) : t === 'polish_cancelled' ? 'Polish' : null);
  if (to && to !== from) return { from: from ?? (to === 'Owner' ? 'Final' : LAB), to, purpose: to === 'Laser' ? 'Laser work' : to === 'Polish' ? 'Polish' : 'Final issue' };
  return from && from !== 'Owner' ? { from, to: LAB, purpose: t?.endsWith('_cancelled') ? 'Issue cancelled' : 'Back in stock' } : null;
}
