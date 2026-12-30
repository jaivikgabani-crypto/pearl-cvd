// A polish card that the laser filled in waves (0203, PR #184): what each wave brought, the card's totals, and what a typed total was weighed with.
export interface Wave { no: number; pcs: number; /** ct it arrived with; absent = not weighed */ ct?: number; at: string; /** the laser person, and who released it */ by?: string; ok_by?: string;
  /** pieces of it still on the card */ here: number; /** taken off again */ off?: boolean; /** its pieces, sent only when the card has 2 or more waves */ ids?: string[] }
/** the lot an open card is filled from: its pieces, how many reached polish (`earlier` of them on a card before this one) and where the others are.
 *  waiting = released, not accepted yet; approval = not released yet; other = went elsewhere (the Lab Office) */
export interface LotSource { total: number; received: number; earlier?: number; at_laser?: number; held?: number; waiting?: number; approval?: number; other?: number }

/** the waves that count, their pieces and ct (null = one of them was not weighed), and how many of them already went back */
export function waveTotals(waves: Wave[] = []) {
  const live = waves.filter((w) => !w.off);
  return { live, pcs: live.reduce((n, w) => n + w.pcs, 0), ct: live.length && live.every((w) => w.ct != null) ? live.reduce((n, w) => n + Number(w.ct), 0) : null, gone: live.reduce((n, w) => n + w.pcs - w.here, 0) };
}
/** "20 of 30 received (9 + 11) · 10 at Laser". null: one wave and all of it here, nothing to say */
export function progressText(src: LotSource | undefined, waves: Wave[] = []) {
  if (!src) return null;
  const { live } = waveTotals(waves);
  if (src.received >= src.total && live.length < 2 && !src.earlier) return null;
  const parts = [...(src.earlier ? [`${src.earlier} earlier`] : []), ...live.map((w) => String(w.pcs))];
  const adds = live.reduce((n, w) => n + w.pcs, 0) + (src.earlier ?? 0) === src.received;
  const rest = ([['waiting', 'waiting to join'], ['approval', 'waiting for approval'], ['at_laser', 'at Laser'], ['held', 'held at Laser'], ['other', 'not sent to polish']] as const)
    .flatMap(([k, label]) => (src[k] ? [`${src[k]} ${label}`] : []));
  return [`${src.received} of ${src.total} received${adds && parts.length > 1 ? ` (${parts.join(' + ')})` : ''}`, ...rest].join(' · ');
}
/** shown beside the send button while more of the lot is still to come. Never stops the send. `some` = only some pieces of the card go now */
export function stillComing(src: LotSource | undefined, some: boolean) {
  const laser = src?.at_laser ?? 0, waiting = src?.waiting ?? 0, approval = src?.approval ?? 0;
  if (!laser && !waiting && !approval) return null;
  const where = [laser && `${laser} pcs still at Laser`, approval && `${approval} pcs waiting for approval`, waiting && `${waiting} pcs waiting to join`].filter(Boolean).join(', ');
  if (some) return `${where}: this sends a partial packet and this card stays open.`;
  return `${where}: this sends a partial packet. ${waiting ? 'Accept the waiting pieces first to send them together. ' : ''}Sent now, the rest comes on a new card linked to this one.`;
}
/** piece id → the wave it came in, when the card has 2 or more waves */
export function waveOf(waves: Wave[] = []) {
  const m = new Map<string, number>();
  for (const w of waveTotals(waves).live) for (const id of w.ids ?? []) m.set(id, w.no);
  return m;
}
/** a later wave can be taken off while every piece of it is still on the card */
export const mayTakeOff = (w: Wave) => !w.off && w.no > 1 && w.here === w.pcs;

/** which pieces a total ct and group photo are of */
export const pieceKey = (pieces: { cell_no: number }[]) => pieces.map((x) => x.cell_no).sort((a, b) => a - b).join();
/** they were typed for other pieces than the ones here now: they say nothing */
export const staleWeigh = (w: { for?: string; total: string; photos: unknown[] }, key: string) => !!w.for && w.for !== key && !!(w.total || w.photos.length);
