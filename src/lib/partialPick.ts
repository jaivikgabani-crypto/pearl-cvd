// Part of a packet goes on the holder (owner 27-12-2026, 0184): one scale reading of what stays makes that packet exact again; without it the packet is "about".
// The same rules as batch_load_measured() in SQL; the server decides, here the person sees it before the PIN.
import { type Ct, ctText, weigh, type Weighed } from './facts';
import type { PBox, PItem } from './packets';
import { peShown } from './peNames';
import { readWeight } from './startWeight';

export interface PartPick { no: string; name: string | null; took: PItem[]; rest: PItem[]; before: Ct; /** by calculation, before anything is weighed */ out: Ct; left: Ct }
/** a reading and the pieces it was made of: one piece more or less and it says nothing any more */
export type LeftRead = Record<string, { ct: string; of: string }>;

/** it lies in the packet: free, or held there; a piece on a machine or at the laser is somewhere else */
const lies = (i: PItem) => !i.status || i.status === 'available' || i.status === 'finished' || (i.status === 'in_batch' && !!i.hold);
/** the packets that keep some of their pieces when these go on the holder */
export function partPicks(board: PBox[] | null, on: ReadonlySet<string>): PartPick[] {
  return (board ?? []).filter((b) => b.purpose === 'packet').flatMap((b) => {
    const all = [...b.items, ...(b.seeds ?? [])]; const took = all.filter((i) => on.has(i.id)), rest = all.filter((i) => !on.has(i.id) && lies(i));
    return took.length && rest.length ? [{ no: b.box_no, name: b.name, took, rest, before: weigh([...took, ...rest]), out: weigh(took), left: weigh(rest) }] : []; });
}
export const restKey = (p: PartPick) => p.rest.map((i) => i.id).sort().join();
const exact = (c: Ct) => c.ct != null && !c.about && !c.missing;
/** what was typed for this packet, while the same pieces stay in it */
export const typedLeft = (p: PartPick, r: LeftRead) => (r[p.no]?.of === restKey(p) ? r[p.no].ct : '');
export const FAR_LEFT = 0.2;

/** the reading of one packet. `ct` null = nothing (usable) typed; `out` = what was taken, exact when the packet's own total was */
export function readLeft(p: PartPick, r: LeftRead): { ct: number | null; out: Ct; problem: string | null; warn: string | null; stale: boolean } {
  const t = typedLeft(p, r).trim(), ct = readWeight(t); const stale = !t && !!r[p.no]?.ct.trim();
  if (ct == null) return { ct: null, out: p.out, problem: t ? 'not a weight above 0' : null, warn: null, stale };
  if (exact(p.before) && ct >= p.before.ct!) return { ct: null, out: p.out, problem: `${ct.toFixed(2)} ct cannot stay: the whole packet was ${p.before.ct!.toFixed(2)} ct`, warn: null, stale };
  const far = p.left.ct != null && !p.left.missing && Math.abs(ct - p.left.ct) > p.left.ct * FAR_LEFT;
  return { ct, out: exact(p.before) ? { ct: Math.round((p.before.ct! - ct) * 1000) / 1000, about: false, missing: 0 } : p.out, problem: null, stale, warn: far ? `Far from the ${ctText(p.left)} expected for ${p.rest.length} pcs. Check the scale and count the pieces. You can still save.` : null };
}
/** the calculated ct of the holder: every piece's own ct or its share, and for a packet that was read what really left it */
export function holderCt(placed: (Weighed & { id: string })[], parts: PartPick[], r: LeftRead): Ct {
  const read = parts.map((p) => ({ p, x: readLeft(p, r) })).filter(({ x }) => x.ct != null); const gone = new Set(read.flatMap(({ p }) => p.took.map((i) => i.id)));
  const a = weigh(placed.filter((i) => !gone.has(i.id))); const all = [a, ...read.map(({ x }) => x.out)]; const some = all.filter((c) => c.ct != null);
  return { ct: some.length ? Math.round(some.reduce((n, c) => n + c.ct!, 0) * 1000) / 1000 : null, about: all.some((c) => c.about), missing: all.reduce((n, c) => n + c.missing, 0) };
}
/** the part of batch.load: every reading with the pieces it was made of */
export const packetsPayload = (parts: PartPick[], r: LeftRead) => { const l = parts.flatMap((p) => { const { ct } = readLeft(p, r); return ct == null ? [] : [{ box_no: p.no, left_ct: ct, left: p.rest.map((i) => i.id) }]; }); return l.length ? { packets: l } : {}; };

/** one packet of a saved batch (batches.sources) */
export interface Source { box_id: string; box_no: string; name?: string | null; took: number; took_ct?: number | null; took_about?: boolean; before_ct?: number | null; before_about?: boolean; left: number; left_ct?: number | null; left_about?: boolean; weighed?: boolean; not_used?: 'changed' | 'too_high' }
export const srcCt = (ct: number | null | undefined, about?: boolean) => ctText({ ct: ct == null ? null : Number(ct), about: !!about, missing: 0 });
/** what stays, in words: "7.70 ct (weighed)", "≈ 8.00 ct (about, not weighed)" */
export const leftWord = (s: Source) => `${srcCt(s.left_ct, s.left_about)}${s.weighed ? ' (weighed)' : s.left_about && s.left_ct != null ? ' (about, not weighed)' : ''}`;
/** on the green tick of Make a batch: what each opened packet has now */
export function leftNote(result: unknown): string | null {
  const l = ((result as { packets?: Source[] } | null)?.packets ?? []); if (!Array.isArray(l)) return null; const open = l.filter((s) => s.left > 0);
  return open.length ? open.map((s) => `${peShown(s.box_no).code}: ${s.left} pcs left, ${leftWord(s)}${s.not_used ? `. The reading was not used: ${s.not_used === 'changed' ? 'other pieces lie in it now' : 'more than the whole packet had'}. Weigh the packet again` : ''}`).join(' · ') : null;
}
