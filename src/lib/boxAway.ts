// A piece issued to the laser or to polish, or on a machine, is not in its box (01-01-2027; a held piece, and one whose batch waits between cycles, lies in its packet). It keeps its box_id while it is out: that is its packet, and it comes back
// into it. So the box screens take it off here, and say where it is instead. Pure rules.
import { type Box, inPkt, isPkt, type Item } from './boxView';
import { ctText, weigh } from './facts';
import type { Laser } from './laser';
import type { PolishBoard } from './polish';

/** the open job a piece is on. `ct`: what was weighed when the whole job went out (`of` = its pieces) */
export type Dept = 'laser' | 'polish' | 'batch';
export type Away = { dept: 'laser' | 'polish'; to: string | null; job_no: string | null; ct: number | null; of: string[] };
export type AwayMap = ReadonlyMap<string, Away>;
const NONE: AwayMap = new Map();

export function awayMap(laser: Pick<Laser, 'pending'> | null | undefined, polish?: Pick<PolishBoard, 'open'> | null): AwayMap {
  const m = new Map<string, Away>();
  for (const j of laser?.pending ?? []) {
    const out = j.inputs.filter((i) => i.status === 'pending'); const of = out.map((i) => i.piece_id);
    // a job that came back in part has no weight of what is still there
    const a: Away = { dept: 'laser', to: j.to, job_no: j.job_no, ct: out.length === j.inputs.length ? j.input_weight : null, of };
    for (const id of of) m.set(id, a);
  }
  for (const j of polish?.open ?? []) {
    const of = j.pieces.filter((p) => !p.held && p.piece_id).map((p) => p.piece_id!);
    const a: Away = { dept: 'polish', to: j.to, job_no: j.job_no, ct: of.length === j.pieces.length ? j.weight_in ?? null : null, of };
    for (const id of of) m.set(id, a);
  }
  return m;
}

/** by the open jobs, else by the piece's own status (a phone that has no board of that department) */
export const isAway = (i: Pick<Item, 'id' | 'status' | 'hold' | 'between'>, m: AwayMap = NONE) => m.has(i.id) || i.status === 'at_laser' || i.status === 'at_polish' || (i.status === 'in_batch' && !i.hold && !i.between);
/** where a piece that is out is: "at the laser" · "at polish" · "in a batch" */
export const deptText = (d: Dept) => (d === 'laser' ? 'at the laser' : d === 'polish' ? 'at polish' : 'in a batch');

/** the boxes as they stand on the shelf: pieces that are out are gone; a packet with nothing left in it (all out, or emptied) is in no box */
export function inVault(boxes: Box[], m: AwayMap = NONE): Box[] {
  const here = (l: Item[]) => l.filter((i) => !isAway(i, m));
  return boxes.map((b) => {
    const items = here(b.items), seeds = b.seeds && here(b.seeds); const empty = isPkt(b) && !items.length && !seeds?.length;
    if (!empty && items.length === b.items.length && seeds?.length === b.seeds?.length) return b;
    return { ...b, items, seeds, ...(empty ? { in_box_id: null, in_box_no: null } : {}) };
  });
}

export interface Out { gone: Item[]; /** pieces of it still in the packet */ rest: number; dept: Dept; to: string | null; job_no: string | null; /** weighed at issue, when the job is exactly these pieces */ sentCt: number | null }
/** what of a packet is out now; null: nothing */
export function outOf(packet: Box, m: AwayMap = NONE): Out | null {
  const all = inPkt(packet); const gone = all.filter((i) => isAway(i, m)); if (!gone.length) return null;
  const jobs = [...new Set(gone.map((i) => m.get(i.id)))]; const one = jobs.length === 1 ? jobs[0] : undefined; const first = jobs.find(Boolean);
  const ids = new Set(gone.map((i) => i.id));
  return { gone, rest: all.length - gone.length, dept: first?.dept ?? (gone[0].status === 'at_polish' ? 'polish' : gone[0].status === 'in_batch' ? 'batch' : 'laser'), to: one?.to ?? null, job_no: one?.job_no ?? null,
    sentCt: one && Number(one.ct) > 0 && one.of.length === ids.size && one.of.every((id) => ids.has(id)) ? Number(one.ct) : null };
}

/** "6 pcs at the laser · Paresh Laser · LJ/0072 · 126.73 ct sent (on record 128.58 ct)" */
export function outText(o: Out): string {
  const record = weigh(o.gone); const sent = o.sentCt;
  const ct = sent == null ? ctText(record) : `${sent.toFixed(2)} ct sent${record.ct != null && Math.abs(record.ct - sent) >= 0.005 ? ` (on record ${ctText(record)})` : ''}`;
  return [`${o.gone.length} ${o.gone.length === 1 ? 'pc' : 'pcs'} ${deptText(o.dept)}`, o.to, o.job_no, ct].filter(Boolean).join(' · ');
}

/** the parts a packet was split into (PKT-53 → PKT-53-A, PKT-53-B) */
export const partsOf = (boxes: Box[], b: Box) => boxes.filter((x) => isPkt(x) && x.box_no.startsWith(`${b.box_no}-`)).sort((a, z) => a.box_no.localeCompare(z.box_no));

const runKey = (s: string) => s.toUpperCase().replace(/^\s*PK\s*[·:]\s*/, '').replace(/\(\s*\d+\s*PCS?\s*\)/, '').trim();
const bare = (s: string) => s.replace(/-\d\d\s*$/, '').replace(/[^A-Z0-9]/g, '');
/** a packet's typed name says only the run its headline already leads with: "PK · PE01-JUN02" under PK · PE01-JUN02-26 · C1 */
export function repeatsTitle(name: string | null | undefined, title: string): boolean {
  if (!name) return false; const n = runKey(name); if (!n || n.includes('·')) return false;
  return bare(n) === bare(runKey(title).split('·')[0].trim());
}
