// What waits between Lab, laser and polish and how long, and how full each machine is (owner 24-12-2026, 0173). Rules only; the page is /load.
import type { Card } from './flow';
import type { Handover } from './handover';
import type { Laser } from './laser';
import type { PolishBoard } from './polish';

/** one lot that waits: `no` + `hint` name it, `h` = hours */
export interface Lot { key: string; no: string | null; hint?: { machine?: string | null; run?: string | null; kind?: 'batch' }; h: number | null; what: string; href: string; pcs: number | null; ct: number | null }
export interface Stage { k: string; label: string; who: 'laser' | 'polish' | 'lab'; lots: Lot[] }
const hrs = (iso: string | null | undefined, now: number) => (iso ? Math.max(0, (now - Date.parse(iso)) / 3_600_000) : null);
const oldest = (l: Lot[]) => [...l].sort((a, b) => (b.h ?? 0) - (a.h ?? 0));

/** the lots of each step, the oldest first. `pending` = every hand-over of the site; `cards` = the batch board (left out for the stations) */
export function stagesOf(x: { laser: Laser | null; polish: PolishBoard | null; pending: Handover[]; cards: Card[]; pcs?: (id: string) => number | null }, now: number): Stage[] {
  const hand = (h: Handover): Lot => { const p = h.pieces?.[0]; return { key: h.id, no: p?.no ?? h.ref_no, hint: { machine: p?.machine, run: p?.run }, h: hrs(h.sent_at, now), what: `to ${h.kind === 'laser' ? 'the laser' : h.to ?? 'the receiver'}${h.status === 'rejected' ? ' · turned back' : ''}`, href: `/receive?h=${h.id}`, pcs: h.count ?? h.pieces?.length ?? null, ct: h.total_ct }; };
  const asked = new Set(x.pending.map((h) => h.id)); const of = (kinds: Handover['kind'][]) => oldest(x.pending.filter((h) => kinds.includes(h.kind)).map(hand));
  const laser = (x.laser?.pending ?? []).filter((j) => !asked.has(j.id)).map((j): Lot => { const left = j.inputs.filter((i) => i.status === 'pending'); const i = left[0];
    return { key: j.id, no: i?.piece_no ?? j.job_no, hint: { machine: i?.machine, run: i?.run }, h: hrs(j.issued_at, now), what: [(j.processes ?? []).join(' + ') || null, x.laser?.job_machines?.[j.id]?.map((m) => m.code).join(' + ') || (j.outside ? j.to : 'no machine yet')].filter(Boolean).join(' · '), href: `/laser?job=${j.id}`,
      pcs: left.reduce((a, y) => a + (y.piece_type === 'chocolate' ? y.cells?.length || x.pcs?.(y.piece_id) || 0 : 1), 0) || null, ct: left.reduce((a, y) => a + Number(y.weight ?? 0), 0) || null }; });
  const polish = (x.polish?.open ?? []).filter((j) => !asked.has(j.id)).map((j): Lot => ({ key: j.id, no: j.batch_no ?? j.pieces[0]?.no ?? j.job_no, h: hrs(j.issued_at, now), what: [j.sides_text, x.polish?.extra?.[j.id]?.ghanti ?? 'no ghanti yet', j.to].filter(Boolean).join(' · '), href: `/polish?job=${j.id}`, pcs: j.pieces.length, ct: j.weight_in ?? null }));
  const back = new Set(x.pending.map((h) => h.polish_send?.job_id));   // the Lab has not accepted it yet: it waits there first
  const acid = (x.polish?.acid_pending ?? []).filter((j) => !back.has(j.id)).map((j): Lot => { const k = x.polish?.recent.find((r) => r.id === j.id); return { key: j.id, no: k?.batch_no ?? k?.pieces[0]?.no ?? j.job_no, h: hrs(j.received_at, now), what: 'polished, not boiled yet', href: '/polish', pcs: j.pieces, ct: k?.weight_out ?? null }; });
  const lab = (stage: Card['stage']): Lot[] => oldest(x.cards.filter((c) => c.stage === stage && !c.running && !c.batch.route?.acid).map((c) => ({ key: c.id, no: c.batch.batch_no, hint: { kind: 'batch' as const, machine: c.batch.ident_machine, run: c.batch.ident_run }, h: hrs(c.since, now), what: (c.action?.label ?? '').replace(/\s*→$/, ''), href: `/batch?id=${c.batch.id}`, pcs: (c.batch.cells ?? []).length || c.batch.total_pieces, ct: c.batch.weight_now ?? null })));
  return [
    { k: 'ended', label: 'In the Lab: to the laser', who: 'lab' as const, lots: lab('ended') }, { k: 'to_laser', label: 'Laser to accept', who: 'laser' as const, lots: of(['laser']) }, { k: 'laser', label: 'At the laser', who: 'laser' as const, lots: oldest(laser) },
    { k: 'lasered', label: 'In the Lab: to polish', who: 'lab' as const, lots: lab('lasered') }, { k: 'to_polish', label: 'Polish to accept', who: 'polish' as const, lots: of(['polish']) }, { k: 'polish', label: 'At polish', who: 'polish' as const, lots: oldest(polish) },
    { k: 'back', label: 'Lab to accept', who: 'lab' as const, lots: of(['laser_return', 'polish_return', 'vault']) }, { k: 'acid', label: 'Acid boiling', who: 'polish' as const, lots: oldest(acid) }, { k: 'polished', label: 'In the Lab: next cycle', who: 'lab' as const, lots: lab('polished') }];
}

export interface Unit { code: string; name: string; lots: Lot[]; pcs: number; ct: number; oldest: number | null; /** usual hours of a lot, and of how many */ usual: number | null; n: number }
/** L01–L14 or G01–G07 with the lots on them now; a lot on two laser machines counts on both */
export function unitsOf(roster: { code: string; name: string }[], lots: Lot[], on: (key: string) => string[], usual: Record<string, { n: number; h: number | null }> = {}): Unit[] {
  return roster.map((r) => { const l = lots.filter((x) => on(x.key).includes(r.code)); return { code: r.code, name: r.name, lots: l, pcs: l.reduce((a, x) => a + (x.pcs ?? 0), 0), ct: l.reduce((a, x) => a + Number(x.ct ?? 0), 0), oldest: l.length ? Math.max(...l.map((x) => x.h ?? 0)) : null, usual: usual[r.code]?.h ?? null, n: usual[r.code]?.n ?? 0 }; });
}
