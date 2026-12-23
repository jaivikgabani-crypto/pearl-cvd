// Final Blocks (owner 23-12-2026, migration 0156): the owner's private master packets and their 62 × 28.9 mm label.
// Private to is_owner: never put a packet in the phone storage (useAnswer / kv / localStorage), phones are shared.
export const DEFAULT_TITLE = 'FINAL BLOCKS';
export type PacketStatus = 'open' | 'closed' | 'sold';
export type PacketRow = { id: string; packet_no: string; title: string; status: PacketStatus; buyer: string | null; pcs: number; carats: string; batches: number; created_at: string; closed_at: string | null; sold_at: string | null };
export type FreeBlock = { block_id: string; block_no: string; code: string | null; status?: string; weight: string | null; length: number | null; width: number | null; height: number | null; color: string | null;
  batch_id: string | null; batch_no: string | null; machine: string | null; run: string | null; cell_no: number | null };
export type Flag = 'gone' | 'no_weight' | 'changed' | null;
export type PacketItem = FreeBlock & { now_weight: string | null; flag: Flag };
export type PacketEvent = { id: number; at: string; by: string | null; action: string; detail: { pcs?: number; carats?: string; reason?: string; blocks?: string[]; changes?: { block: string; from: string | null; to: string | null }[] } };
export type Packet = Omit<PacketRow, 'batches'> & { note: string | null; items: PacketItem[]; history: PacketEvent[] };

/** exact sum of weights ("182.3515") in whole 0.0001 ct, rounded once (half up, as Postgres) to 3 decimals; never adds decimals as floats */
export function sumCarats(weights: (string | null | undefined)[]): string {
  let t = 0; for (const w of weights) t += Math.round(Number(w ?? 0) * 10_000);
  return thousandths(Math.floor((t + 5) / 10));
}
const thousandths = (n: number) => `${Math.floor(n / 1000)}.${String(n % 1000).padStart(3, '0')}`;

/** typed carats → "547.055", or why not. A comma is refused, not guessed: "547,055" could mean two very different weights. */
export function typedCarats(s: string): { ok: string } | { err: string } {
  const v = s.trim(); if (!v) return { err: '' };
  if (v.includes(',')) return { err: 'Use a dot for decimals and no commas, e.g. 547.055' };
  const m = /^(\d{0,7})(?:\.(\d*))?$/.exec(v); if (!m || !(m[1] || m[2])) return { err: 'Type the carats as a number, e.g. 547.055' };
  if ((m[2] ?? '').length > 3) return { err: 'At most 3 decimals' };
  const ok = `${Number(m[1] || 0)}.${(m[2] ?? '').padEnd(3, '0')}`;
  return Number(ok) > 0 ? { ok } : { err: 'Carats must be more than 0' };
}
export function typedPcs(s: string): { ok: number } | { err: string } {
  const v = s.trim(); if (!v) return { err: '' };
  return /^\d{1,6}$/.test(v) && Number(v) > 0 ? { ok: Number(v) } : { err: 'Type the pieces as a whole number' };
}
export const labelLine = (pcs: number | string, carats: string) => [`${pcs} PCS`, `${carats} CARATS`] as const;

export type Group<T> = { key: string; batch_no: string | null; machine: string | null; run: string | null; rows: T[]; carats: string };
/** blocks by batch, in the order they came; blocks with no batch link last */
export function byBatch<T extends FreeBlock>(rows: T[]): Group<T>[] {
  const m = new Map<string, T[]>(); for (const r of rows) { const k = r.batch_id ?? ''; m.set(k, [...(m.get(k) ?? []), r]); }
  return [...m].sort(([a], [b]) => Number(a === '') - Number(b === '')).map(([key, rs]) => ({ key, batch_no: rs[0].batch_no, machine: rs[0].machine, run: rs[0].run, rows: rs, carats: sumCarats(rs.map((r) => r.weight)) }));
}
export const FLAG_TEXT: Record<Exclude<Flag, null>, string> = { gone: 'No longer a finished block', no_weight: 'No weight', changed: 'Weight changed' };
/** why an open packet cannot be closed or printed yet, or null */
export function packetStop(p: Pick<Packet, 'status' | 'items'>): string | null {
  if (!p.items.length) return 'Add blocks first.';
  if (p.status !== 'open') return null;
  const n = (f: Flag) => p.items.filter((i) => i.flag === f).length; const s = (k: number) => `${k} block${k === 1 ? '' : 's'}`;
  if (n('gone')) return `${s(n('gone'))} no longer finished: remove ${n('gone') === 1 ? 'it' : 'them'} first.`;
  if (n('no_weight')) return `${s(n('no_weight'))} without a weight: remove ${n('no_weight') === 1 ? 'it' : 'them'}, or add the weight in stock.`;
  if (n('changed')) return `The weight of ${s(n('changed'))} was corrected in stock: tap Update weights.`;
  return null;
}
/** the server's refusal in plain words */
export function packetError(msg: string): string {
  const inPacket = /BLOCK_IN_PACKET ?(.*)/.exec(msg);
  if (inPacket) return inPacket[1] ? `Already in a packet: ${inPacket[1]}` : 'One of these blocks was just added to another packet.';
  const map: [string, string][] = [['NOT_ALLOWED', 'Sign in again as the owner to continue.'], ['PACKET_NOT_FOUND', 'This packet was not found.'], ['PACKET_NOT_OPEN', 'This packet is closed. Reopen it to change it.'],
    ['BLOCK_NOT_FINISHED', 'One of the blocks is no longer a finished block.'], ['WEIGHT_MISSING', 'A block has no weight.'], ['WEIGHT_CHANGED', 'A weight was corrected in stock. Tap Update weights first.'],
    ['PACKET_EMPTY', 'Add blocks first.'], ['REASON_REQUIRED', 'Write a reason.'], ['BAD_PACKET_STEP', 'The packet was changed on another phone. Open it again.'], ['TEXT_TOO_LONG', 'That text is too long.'], ['TOO_MANY_BLOCKS', 'Add at most 2000 blocks at a time.']];
  return map.find(([k]) => msg.includes(k))?.[1] ?? (/fetch|network|timeout|abort/i.test(msg) ? 'No internet. Nothing was changed.' : 'It did not work. Please try again.');
}
