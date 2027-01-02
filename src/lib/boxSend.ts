// A whole vault box to the laser or to polish (0214). The server works out what is in the box and what stops it; these are the shapes
// it answers with and the words the screens use.
export type Dest = 'laser' | 'polish';
export const DEST_NAME: Record<Dest, string> = { laser: 'Laser', polish: 'Polish' };
export type SendPiece = { type: 'chocolate' | 'block' | 'seed'; id: string; no: string; height: number | null };
export type BoxSend = { id: string; dest: Dest; job_no: string; sent_at: string; pcs: number; ct: number | null; box_no: string; by: string | null; to: string | null;
  status: 'issued' | 'partly_received' | 'received' | 'cancelled'; pieces: { type: SendPiece['type']; id: string; no: string }[];
  /** 0215: the jobs of one send share it; one job per batch */ group_id?: string; batch_no?: string | null; skipped?: number };
/** 0215: one job of the send = the pieces of one batch (or those from stock), with its own weight */
export type SendLot = { key: string; batch_id: string | null; batch_no: string | null; pcs: number; ct: number | null; about: boolean };
export type SendPlan = { box_no: string; pieces: SendPiece[]; count: number; chocolates: number; blocks: number; seeds: number; ct: number | null; about: boolean;
  blockers: { no: string; why: string }[]; running: string[]; on_batch: number; sends: BoxSend[];
  lots?: SendLot[]; /** pieces of the box that stay, and why */ skipped?: { no: string; why: string }[] };

/** the history as the person made it: one entry per send, with its jobs */
export type SendGroup = { id: string; jobs: BoxSend[]; dest: Dest; box_no: string; job_nos: string; sent_at: string; by: string | null; to: string | null; pcs: number; ct: number | null; skipped: number; open: boolean };
export function sendGroups(list: BoxSend[]): SendGroup[] {
  const m = new Map<string, BoxSend[]>(); for (const s of list) { const k = s.group_id ?? s.id; m.set(k, [...(m.get(k) ?? []), s]); }
  return [...m].map(([id, jobs]) => { const [a] = jobs;
    return { id, jobs, dest: a.dest, box_no: a.box_no, job_nos: jobs.map((j) => j.job_no).join(', '), sent_at: a.sent_at, by: a.by, to: a.to,
      pcs: jobs.reduce((t, j) => t + j.pcs, 0), ct: jobs.some((j) => j.ct == null) ? null : jobs.reduce((t, j) => t + Number(j.ct), 0), skipped: a.skipped ?? 0, open: openSends(jobs).length > 0 }; });
}
/** skipped pieces by reason: "12 out at the laser or polish already" */
export const skippedText = (list: { why: string }[]) => [...list.reduce((m, x) => m.set(x.why, (m.get(x.why) ?? 0) + 1), new Map<string, number>())].map(([why, n]) => `${n} ${why}`);

const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** "4 pcs · 1 chocolate · 3 blocks" */
export const planText = (p: Pick<SendPlan, 'count' | 'chocolates' | 'blocks' | 'seeds'>) => [`${p.count} ${p.count === 1 ? 'pc' : 'pcs'}`,
  p.chocolates ? many(p.chocolates, 'chocolate') : null, p.blocks ? many(p.blocks, 'block') : null, p.seeds ? many(p.seeds, 'seed') : null].filter(Boolean).join(' · ');
/** still out: the box page says so on top. Received and cancelled ones stay in the history only */
export const openSends = (list: BoxSend[]) => list.filter((s) => s.status === 'issued' || s.status === 'partly_received');
export const STATUS_WORD: Record<BoxSend['status'], string> = { issued: 'Sent', partly_received: 'Partly back', received: 'Back', cancelled: 'Cancelled' };
