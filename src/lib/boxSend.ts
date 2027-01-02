// A whole vault box to the laser or to polish (0214). The server works out what is in the box and what stops it; these are the shapes
// it answers with and the words the screens use.
export type Dest = 'laser' | 'polish';
export const DEST_NAME: Record<Dest, string> = { laser: 'Laser', polish: 'Polish' };
export type SendPiece = { type: 'chocolate' | 'block' | 'seed'; id: string; no: string; height: number | null };
export type BoxSend = { id: string; dest: Dest; job_no: string; sent_at: string; pcs: number; ct: number | null; box_no: string; by: string | null; to: string | null;
  status: 'issued' | 'partly_received' | 'received' | 'cancelled'; pieces: { type: SendPiece['type']; id: string; no: string }[] };
export type SendPlan = { box_no: string; pieces: SendPiece[]; count: number; chocolates: number; blocks: number; seeds: number; ct: number | null; about: boolean;
  blockers: { no: string; why: string }[]; running: string[]; on_batch: number; sends: BoxSend[] };

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** "4 pcs · 1 chocolate · 3 blocks" */
export const planText = (p: Pick<SendPlan, 'count' | 'chocolates' | 'blocks' | 'seeds'>) => [`${p.count} ${p.count === 1 ? 'pc' : 'pcs'}`,
  p.chocolates ? many(p.chocolates, 'chocolate') : null, p.blocks ? many(p.blocks, 'block') : null, p.seeds ? many(p.seeds, 'seed') : null].filter(Boolean).join(' · ');
/** still out: the box page says so on top. Received and cancelled ones stay in the history only */
export const openSends = (list: BoxSend[]) => list.filter((s) => s.status === 'issued' || s.status === 'partly_received');
export const STATUS_WORD: Record<BoxSend['status'], string> = { issued: 'Sent', partly_received: 'Partly back', received: 'Back', cancelled: 'Cancelled' };
