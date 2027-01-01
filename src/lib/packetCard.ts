// One packet as every card shows it (owner 27-12-2026, 0179 packet_brief / packet_card): number, blocks or seeds, pieces, ct, average height,
// the packet it was split from, and the way the pieces went: "32 → 15 + 17 → 7 + 8".
import { type PacketInfo, packetTitle, type PktLabel } from './packets';

export interface PacketBrief { id: string; no: string; name?: string | null; holds: 'blocks' | 'seeds'; parent?: string | null; pcs: number; ct?: number | null; /** the ct is a share of a lot weighed together */ about?: boolean; /** mm */ avg_h?: number | null; line?: LineStep[][] }
/** one level of a split: the packets of it, and what is still open */
export interface LineStep { no?: string | null; pcs: number; open?: boolean }

export const lineText = (line: LineStep[][] | null | undefined): string | null => (line && line.length > 1 ? line.map((l) => l.map((x) => x.pcs).join(' + ')).join(' → ') : null);
/** the numbers behind the text, for whoever reads it aloud or opens the card */
export const lineNames = (line: LineStep[][] | null | undefined): string[] => (line ?? []).slice(1).map((l) => l.map((x) => `${x.no ?? (x.open ? 'still open' : 'rest')} (${x.pcs})`).join(' + '));
export const pktCt = (p: Pick<PacketBrief, 'ct' | 'about'>) => (p.ct == null ? '— ct' : `${p.about ? '≈ ' : ''}${Number(p.ct).toFixed(2)} ct`);
export const pktHeight = (p: Pick<PacketBrief, 'avg_h'>) => (p.avg_h ? `avg ${Math.round(Number(p.avg_h) * 1000)} µm` : null);
export const pktPcs = (p: Pick<PacketBrief, 'pcs' | 'holds'>) => `${p.pcs} ${p.pcs === 1 ? p.holds.slice(0, -1) : p.holds}`;
/** its label (62 × 29 mm), printed again with today's figures */
export function briefLabel(p: PacketBrief, i: PacketInfo | null | undefined, job?: string | null): PktLabel {
  return { no: p.no, code: packetTitle(i, p.no), qr: p.no, pcs: p.pcs, ct: p.ct ?? null, about: p.about, avgH: p.avg_h ?? null, kind: p.holds, run: i?.run ?? null, machine: i?.machine ?? null, tag: p.parent ? `Part of ${p.parent}` : '', ...(job ? { job } : {}) };
}
