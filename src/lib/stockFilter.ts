// The filters of /stock the server does not know (02-01-2027, no new SQL): which vault box, which machine, no weight, and the order. They work on
// the whole list, read in parts as "Loose" is.
import { type Box, inPkt, isPkt } from '@/lib/boxView';

export type Sort = '' | 'weight' | 'height' | 'run';
export const SORTS: [Sort, string][] = [['', 'Newest'], ['weight', 'Weight'], ['height', 'Height'], ['run', 'Run']];
export const MACHINES = Array.from({ length: 30 }, (_, i) => `PE${String(i + 1).padStart(2, '0')}`);
export const NO_BOX = 'none';

interface Line { id: string; weight?: number | null; height?: number | null; machine?: string | null; run?: string | null }

/** piece → the vault box it lies in, loose or in a packet (pass boxes with what is out taken away) */
export function boxOfPieces(boxes: Box[]): Map<string, string> {
  const no = new Map(boxes.filter((b) => !isPkt(b)).map((b) => [b.id, b.box_no] as const)); const out = new Map<string, string>();
  for (const b of boxes) { const at = isPkt(b) ? (b.in_box_id ? no.get(b.in_box_id) : undefined) : b.box_no; if (at) for (const i of b.items) out.set(i.id, at); }
  return out;
}

/** true when a pick needs the whole list and not a page of it */
export const onPhone = (f: Record<string, string>) => !!(f.box || f.machine || f.noweight || f.sort);

export function filterLines<T extends Line>(rows: T[], f: Record<string, string>, boxOf: Map<string, string>): T[] {
  const kept = rows.filter((r) => (!f.box || (f.box === NO_BOX ? !boxOf.has(r.id) : boxOf.get(r.id) === f.box)) && (!f.machine || r.machine === f.machine) && (!f.noweight || !(Number(r.weight) > 0)));
  if (f.sort === 'weight' || f.sort === 'height') { const k = f.sort; return [...kept].sort((a, b) => (Number(b[k]) || 0) - (Number(a[k]) || 0)); }   // largest first
  if (f.sort === 'run') { const key = (r: T) => `${r.machine ?? '~'}|${r.run ?? '~'}`; return [...kept].sort((a, b) => key(a).localeCompare(key(b), 'en', { numeric: true })); }
  return kept;
}

/** the packets of a box / machine */
export function filterPackets(packets: Box[], boxes: Box[], f: Record<string, string>): Box[] {
  if (!f.box && !f.machine) return packets;
  const no = new Map(boxes.filter((b) => !isPkt(b)).map((b) => [b.id, b.box_no] as const));
  return packets.filter((p) => { const at = p.in_box_id ? no.get(p.in_box_id) : undefined;
    return (!f.box || (f.box === NO_BOX ? !at : at === f.box)) && (!f.machine || inPkt(p).some((i) => i.machine === f.machine)); });
}
