// What a laser / polish job or a hand-over physically holds → its heading (owner 23-12-2026: never lead with PJ/#### or LJ/####).
// Packet → its PK code · chocolate → CH · pieces of a batch → the batch · loose pieces → the first piece's own code and "+3 blocks".
import type { PeInfo } from './peCode';

export interface LotPiece { type: 'chocolate' | 'block' | 'seed'; no: string | null | undefined; machine?: string | null; run?: string | null; /** length, for a seed's size */ size?: number | string | null }
export interface LotBatch { no: string; machine?: string | null; run?: string | null; cycle?: number | null }
export type LotKind = 'packet' | LotPiece['type'] | 'batch'; type Kind = LotKind;
export interface Lot { /** the number that gives the heading its code */ no: string; hint: { kind?: 'batch'; machine?: string | null; run?: string | null; cycle?: number | null; size?: number | string | null };
  /** the pieces of the lot this heading names, and of the others in it (cards say each one's count, so they add up to the pieces) */ own: { kind: LotKind; n: number; words: string; /** pieces the packet holds when only some are here */ of: number | null }; rest: { kind: LotKind; groups: number; words: string }[];
  /** what else is in it: "+3 blocks" */ more: string | null; /** what a packet holds: "34 blocks", "5 of 34 blocks" */ holds: string | null;
  /** the packet numbers in it (PKT-51), and those its loose pieces were taken out of: the purple pills at polish (owner 26-12-2026) */ packets: string[]; from: string[] }

const word = (k: Kind, n: number) => `${n} ${k === 'batch' ? (n === 1 ? 'batch' : 'batches') : `${k}${n === 1 ? '' : 's'}`}`;
const count = (ks: Kind[]) => [...new Set(ks)].map((k) => word(k, ks.filter((x) => x === k).length));

/** `info`: what the server says about a number (usePeNames), null when not known yet. `batch`: the batch a polish job was issued from */
export function lotOf(all: LotPiece[], info: (no: string) => PeInfo | null, batch?: LotBatch | null): Lot | null {
  const ps = all.filter((p): p is LotPiece & { no: string } => !!p.no);
  if (!ps.length) return batch ? { no: batch.no, hint: { kind: 'batch', ...batch }, own: { kind: 'batch', n: 0, words: '', of: null }, rest: [], more: null, holds: null, packets: [], from: [] } : null;
  // still in its packet, or the whole packet left together (sent to polish); a piece taken out of a packet earlier is a loose piece
  const packetOf = (p: LotPiece & { no: string }) => { const k = p.type === 'chocolate' ? null : info(p.no)?.pk;
    return k && (k.in || ps.filter((q) => { const o = info(q.no)?.pk; return o?.no === k.no && !o.in; }).length >= k.n) ? k : null; };
  const groups = new Map<string, { kind: Kind; no: string; hint: Lot['hint']; ps: LotPiece[]; of?: number }>();
  for (const p of ps) {
    const i = info(p.no), k = packetOf(p), own = { machine: p.machine, run: p.run }; const inBatch = i?.status === 'in_batch' ? i.now ?? i : null;
    const g = k ? { kind: 'packet' as const, no: k.no, hint: own, of: k.in ? k.n : undefined }
      : p.type === 'chocolate' ? { kind: p.type, no: p.no, hint: own }
      : batch ? { kind: 'batch' as const, no: batch.no, hint: { kind: 'batch' as const, machine: batch.machine, run: batch.run, cycle: batch.cycle } }
      : inBatch?.batch_no ? { kind: 'batch' as const, no: inBatch.batch_no, hint: { kind: 'batch' as const, machine: inBatch.machine, run: inBatch.run } }
      : { kind: p.type, no: p.no, hint: { ...own, size: p.size } };
    const key = `${g.kind}|${g.no}`; const had = groups.get(key); if (had) had.ps.push(p); else groups.set(key, { ...g, ps: [p] });
  }
  const loose = (k: Kind) => k === 'block' || k === 'seed';
  const [first, ...rest] = [...groups.values()].sort((a, b) => Number(loose(a.kind)) - Number(loose(b.kind)));
  const n = first.ps.length; const what = (gs: { ps: LotPiece[] }[]) => count(gs.flatMap((g) => g.ps.map((p) => p.type))).join(' + ');
  const uniq = (x: string[]) => [...new Set(x)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })); const packets = uniq([...groups.values()].filter((g) => g.kind === 'packet').map((g) => g.no));
  const from = uniq([...groups.values()].filter((g) => loose(g.kind)).flatMap((g) => g.ps.flatMap((p) => { const k = info(p.no!)?.pk?.no; return k && !packets.includes(k) ? [k] : []; })));
  return { no: first.no, hint: first.hint, packets, from, own: { kind: first.kind, n, words: what([first]), of: first.of && first.of > n ? first.of : null },
    rest: [...new Set(rest.map((g) => g.kind))].map((kind) => { const gs = rest.filter((g) => g.kind === kind); return { kind, groups: gs.length, words: what(gs) }; }),
    more: rest.length ? `+${count(rest.map((g) => g.kind)).join(' +')}` : null,
    holds: first.kind !== 'packet' ? null : `${first.of && first.of > n ? `${n} of ` : ''}${first.of && first.of > n ? word(first.ps[0].type, first.of) : count(first.ps.map((p) => p.type)).join(' + ')}` };
}
/** the muted reference line of a job or hand-over: "Polish issue · PJ/0002" */
export const lotRef = (what: string, no?: string | null) => [what, no].filter(Boolean).join(' · ');
