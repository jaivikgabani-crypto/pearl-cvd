// Save confirmations (owner 05-12-2026): every save is acknowledged.
//  · 'small' — one value among many (a step signed, one height): a short toast at the bottom.
//  · 'big'   — a whole form submitted (cycle ended, reading, batch, purchase…): a full-screen tick card.
// Single typed fields get their own tiny tick on leaving the box (see SavedAck).
import type { MadeGroup } from './newNumbers';
import { FAILED, rateU } from './leakRules';
import { EVENTS, ISSUES } from './runInsight';
import { plansText } from './shiftHandover';
export type Ack = { level: 'small' | 'big' | 'fail'; title: string; sub?: string;
  /** 'confirmed': the server applied it; 'offline': kept on this phone, sends later (owner 16-12-2026: no tick that is not true) */
  state?: 'confirmed' | 'offline';
  /** fail: where to review it (the red toast opens /sync); without it the red card stays on the form until OK */
  href?: string;
  /** guided hand-off (owner 06-12-2026): the card asks what comes next and stays until answered */
  ask?: string; next?: { label: string; href: string }[];
  /** what was marked, restated (owner 14-12-2026: "5 pcs cracked", "plan: shut down in 2 h"); `head` names it ("Marked for PE01") */
  head?: string; lines?: AckLine[];
  /** the numbers this save made (0181), shown large with their Pearl Exim codes */
  made?: MadeGroup[];
  /** stays until tapped OK (something important was marked) */
  keep?: boolean };
export type AckLine = { text: string; tone?: 'red' | 'amber' | 'sky' };
export const ACK_KEY = 'pearl-ack';
export const announce = (a: Ack) => {
  if (typeof window === 'undefined') return;
  // offline, moving to the next screen can reload the page: keep the big card so it still shows after the reload
  if (a.level === 'big') try { sessionStorage.setItem(ACK_KEY, JSON.stringify({ ...a, at: Date.now() })); } catch { /* storage blocked */ }
  window.dispatchEvent(new CustomEvent<Ack>('pearl-saved', { detail: a }));
};

/** the defect lines of a reading or a defect report: "5 pcs dots", "1 pc crack" (red when serious), machine events, which pieces */
export function defectLines(p: Record<string, unknown>): AckLine[] {
  const d = (p.defects ?? {}) as Record<string, number>; const out: AckLine[] = [];
  const dc = (p.defect_cells && typeof p.defect_cells === 'object' ? p.defect_cells : {}) as Record<string, number[]>;
  for (const i of ISSUES) { const k = Number(d[i.key] ?? 0); const at = Array.isArray(dc[i.key]) && dc[i.key].length ? ` · pieces ${dc[i.key].join(', ')}` : '';
    if (k > 0) out.push({ text: `${k} pc${k === 1 ? '' : 's'} ${i.word}${at}`, tone: i.serious ? 'red' : 'amber' }); }
  for (const e of EVENTS) if (Array.isArray(p.events) && p.events.includes(e.key)) out.push({ text: e.label, tone: 'amber' });
  if (!Object.keys(dc).length && Array.isArray(p.cells) && (p.cells ?? []).length) out.push({ text: `Pieces on the holder: ${(p.cells as number[]).join(', ')}` });
  if (p.note) out.push({ text: `“${String(p.note)}”` });
  return out;
}
const planLine = (p: Record<string, unknown>, at?: unknown): AckLine[] => {
  const t = plansText(p, typeof at === 'string' ? at : new Date().toISOString());
  return t ? [{ text: `Plan: ${t}`, tone: 'sky' }] : [];
};
/** the reading card (owner 14-12-2026): not just a tick; the machine, what changed, and everything important marked with it */
export function readingAck(o: { code: string; reading: Record<string, unknown>; changed: number; defect?: Record<string, unknown> | null }): Ack {
  const r = o.reading; const ph = n(r.photos);
  const time = new Date(String(r.taken_at ?? Date.now())).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
  const lines: AckLine[] = [...(o.defect ? defectLines(o.defect) : []), ...planLine(r, r.taken_at)];
  if (r.observation) lines.push({ text: `Observed: “${String(r.observation)}”` });
  lines.push({ text: ph ? `${ph} photo${ph === 1 ? '' : 's'}` : 'No photo', tone: ph >= 3 ? undefined : 'amber' });
  const marked = !!o.defect || (!!r.plan && r.plan !== 'continue');
  return { level: 'big', title: `Reading saved · ${o.code}`, sub: `${time} · ${o.changed ? `${o.changed} value${o.changed === 1 ? '' : 's'} changed` : 'same values as last time'}`,
    head: `Marked for ${o.code}`, lines, keep: marked };
}
const n = (v: unknown) => (Array.isArray(v) ? v.length : 0);
const pcs = (k: number) => `${k} piece${k === 1 ? '' : 's'}`;
/** What to show after a floor action is queued. null = nothing (a hidden helper step). */
export function ackFor(kind: string, p: Record<string, unknown>): Ack | null {
  const rows = (Array.isArray(p.rows) ? p.rows : []) as { hold?: boolean }[]; const sides = Number(p.sides ?? 1);
  switch (kind) {
    case 'checklist.start': return null;
    case 'checklist.step': return { level: 'small', title: `Step ${p.step_no} signed` };
    case 'batch.load': return { level: 'big', title: 'Batch saved', sub: `${pcs(n(p.cells))} in the layout` };
    case 'batch.next': return { level: 'big', title: 'Next cycle saved', sub: [`${pcs(n(p.heights))} go in`, n(p.hold) ? `${n(p.hold)} held` : null, n(p.add) ? `${n(p.add)} added` : null].filter(Boolean).join(' · ') };
    case 'history.sheet': return { level: 'big', title: 'Cycles from the sheet saved', sub: `${n(p.cycles)} typed in${n(p.remove) ? `, ${n(p.remove)} removed` : ''}` };
    case 'history.archive': return { level: 'small', title: p.on === false ? `${n(p.batch_ids)} taken back` : `${n(p.batch_ids)} archived` };
    case 'history.link': return { level: 'small', title: (p.add as unknown[] | undefined)?.length ? 'Earlier cycles linked' : 'Link taken off' };
    case 'admin.fix': return { level: 'big', title: ({ pieces: 'Pieces corrected', moly: 'Molies corrected', batch_name: 'Batch name corrected', batch_moly: 'Molies corrected', cycle_shift: 'Cycle numbers corrected', cancel_start: 'Start cancelled', cancel_batch: 'Batch cancelled' } as Record<string, string>)[String(p.op)] ?? 'Corrected', sub: 'Kept in the log for the owner' };
    case 'batch.pieces': return { level: 'big', title: { hold: 'Piece on hold', unhold: 'Piece back in the batch', add: 'Piece added', swap: 'Piece swapped' }[String(p.op)] ?? 'Batch changed',
      sub: p.op === 'hold' ? `${String(p.reason ?? '')} · in the hold box` : p.op === 'swap' && p.reason ? 'The piece taken out is in the hold box' : p.op === 'swap' ? 'The piece taken out is back in stock' : undefined };
    case 'cycle.start': return { level: 'big', title: 'Cycle started', sub: 'Plotting photo and settings saved' };
    case 'cycle.shutdown': return { level: 'big', title: 'Shut down', sub: 'Waiting for the result: open the chamber, take the lot out, then enter the heights' };
    case 'cycle.end': return { level: 'big', title: 'Cycle ended', sub: `${n(p.heights)} heights saved · ${p.result === 'pieces' ? 'separate pieces' : 'chocolate'}${p.is_final ? (p.final_approved_by ? ' · Final, approved by Admin' : ' · Final waits for the Admin') : ''}` };
    case 'backlog.laser': return { level: 'big', title: 'Recorded as done at laser', sub: p.outcome === 'sliced' ? `Sliced into ${String(p.seeds)} seeds · free stock` : p.destination === 'batch' ? 'The pieces stay with their batch' : p.destination === 'final' ? 'The pieces are in Final stock' : 'The pieces are in free stock' };
    case 'result.edit': return { level: 'big', title: 'Result corrected', sub: `Logged for the owner · ${String(p.reason ?? '')}` };
    case 'final.approve': return { level: 'big', title: 'Final approved', sub: 'The batch is finished' };
    case 'final.keep': return { level: 'big', title: 'Kept for the next cycle', sub: 'It can be started now' };
    case 'reading.add': return { level: 'big', title: 'Reading saved' };
    case 'defect.report': return { level: 'big', title: 'Defect reported', sub: 'The owner and supervisor see it on the run page', head: 'Marked', lines: [...defectLines(p), ...planLine(p)], keep: true };
    case 'handover.seen': return { level: 'small', title: 'Got it · recorded' };
    case 'plan.add': return { level: 'small', title: 'Plan saved' };
    case 'plan.close': return { level: 'small', title: p.how === 'cancelled' ? 'Plan cancelled' : 'Plan done' };
    case 'defect.clear': return { level: 'big', title: 'Taken off the map', sub: 'The report stays in the piece\'s history' };
    case 'layout.correct': return { level: 'big', title: 'Rows saved', sub: `${pcs(n(p.cells))} · heights and defects stay with their pieces` };
    case 'machine.down': return { level: 'big', title: 'Machine marked down', sub: String(p.reason ?? '') };
    case 'machine.up': return { level: 'big', title: 'Machine back up' };
    case 'maintenance.start': return { level: 'big', title: 'Machine in maintenance', sub: String(p.down_text ?? '') };
    case 'maintenance.end': return { level: 'big', title: 'Back from maintenance', sub: 'Next: the prep checklist' };
    case 'recipe.change': return { level: 'big', title: 'Recipe changed', sub: String(p.recipe_name ?? '') };
    case 'cycle.stage': return { level: 'small', title: 'Step saved', sub: String(p.stage ?? '').replace(/_/g, ' ') };
    case 'leak.test': { const phase = p.phase === 'post' ? 'Post' : 'Pre'; const rate = typeof p.rate_mtorr === 'number' ? rateU(p.rate_mtorr) : null;
      return p.result === 'fail' ? { level: 'big', title: FAILED, sub: [`${phase}-leak`, rate, p.reason ? String(p.reason) : null].filter(Boolean).join(' · '), head: 'Alert', lines: [{ text: 'Admin and Owner are alerted. You can carry on.', tone: 'red' }], keep: true }
        : { level: 'big', title: `${phase}-leak PASS`, sub: rate ?? `${(p.laps as unknown[] | undefined)?.length ?? 0} of 3 laps` }; }
    case 'cycle.stop': return { level: 'big', title: 'Stopped', sub: 'Deposition hours paused until Resume' };
    case 'cycle.resume': return { level: 'big', title: 'Methane resumed', sub: 'Deposition hours count again' };
    case 'heat.round': return { level: 'big', title: p.result === 'pass' ? 'Stress removed ✓' : 'Stress remaining', sub: p.result === 'pass' ? 'Submit to the vault next' : 'Run another heat treatment round' };
    case 'admin.override': return { level: 'big', title: 'Admin override saved', sub: 'Logged for the owner' };
    case 'cycle.start_time': return { level: 'big', title: 'Start time changed', sub: String(p.start_text ?? '') };
    case 'maintenance.log': return { level: 'small', title: 'Work log saved', sub: String(p.work ?? p.machine ?? '') };
    case 'maintenance.part': return { level: 'small', title: p.kind === 'change' ? 'Change noted' : 'Part change saved', sub: String(p.part_name ?? '') };
    case 'repair.send': return { level: 'big', title: 'Sent for repair', sub: String(p.party_name ?? '') };
    case 'vault.send': return { level: 'big', title: `${String(p.box_no)} sent to ${p.dest === 'polish' ? 'Polish' : 'Laser'}`, sub: [`${pcs(Number(p.count))}${Number(p.skipped_count) ? ' moved' : ''}`, Number(p.skipped_count) ? `${Number(p.skipped_count)} not sent` : null, `${Number(p.total_ct).toFixed(2)} ct`].filter(Boolean).join(' · ') };
    case 'box.create': return { level: 'big', title: p.purpose === 'packet' ? 'Packet made' : 'Box created', sub: String(p.name ?? '') };
    case 'box.confirm': return { level: 'big', title: 'In the box', sub: `${n(p.lots)} lot${n(p.lots) === 1 ? '' : 's'}` };
    case 'box.put': return p.block_ids || p.seed_ids ? { level: 'big', title: 'Pieces put in', sub: [n(p.block_ids) && `${n(p.block_ids)} block(s)`, n(p.seed_ids) && `${n(p.seed_ids)} seed(s)`].filter(Boolean).join(' + ') }
      : { level: 'big', title: 'Put in box', sub: `${(p.chocolate_ids as unknown[] | undefined)?.length ?? 0} chocolate(s)` };
    case 'box.edit': return { level: 'small', title: 'Box rules saved', sub: '' };
    case 'box.check': return { level: 'small', title: 'Check signed off', sub: '' };
    case 'box.take': return { level: 'small', title: 'Taken out of box', sub: '' };
    case 'stock.old_chocolate': return { level: 'big', title: 'Old chocolate added', sub: `${String(p.machine_code ?? '')} · ${String(p.weight ?? '')} ct · waiting for laser` };
    case 'repair.back': return { level: 'big', title: 'Repair received back', sub: String(p.repair_no ?? '') };
    case 'machine.photos': return { level: 'big', title: 'Photos saved', sub: `${n(p.photos)} photo${n(p.photos) === 1 ? '' : 's'}` };
    case 'job.edit': return { level: 'small', title: p.dept === 'polish' ? 'Polish job corrected' : 'Laser job corrected', sub: 'Before and after are in the override log' };
    case 'laser.issue': return { level: 'big', title: 'Issued to laser', sub: pcs(n(p.pieces)) };
    case 'laser.machines': return { level: 'small', title: 'Machines saved', sub: String(p.job_no ?? '') };
    case 'laser.cancel': return { level: 'big', title: 'Laser job cancelled' };
    case 'transfer.dept': return { level: 'big', title: 'Transferred', sub: pcs(n(p.pieces)) };
    case 'handover.confirm': if (p.release) return { level: 'big', title: 'Approved · sent to Polish', sub: `${pcs(Number(p.count ?? 0))}${p.to_name ? ` · ${String(p.to_name)} accepts it there` : ''}` };
      return { level: 'big', title: 'Received', sub: `${String(p.ref_no ?? '')} · now with you`.replace(/^ · /, '') };
    case 'handover.reject': return { level: 'big', title: 'Marked not received', sub: 'The stock goes back to the sender' };
    case 'polish.issue': // straight from the laser, else a normal issue to polish (next line)
      if (p.notes === 'Straight from the laser') return { level: 'big', title: 'Received from laser · sent to polish', sub: `${pcs(Number(p.count ?? 0))} · ${String(p.summary ?? '')} · to ${String((p.view as { to?: string } | undefined)?.to ?? '')} · seeds become new blocks` };
    return { level: 'big', title: 'Sent to polish', sub: p.summary ? `${pcs(Number(p.count ?? 0))} · ${String(p.summary)}` : `${n(p.cells) ? pcs(n(p.cells)) : 'All pieces'} · ${sides} side${sides > 1 ? 's' : ''}` };
    case 'polish.cancel': return { level: 'big', title: 'Polish job cancelled', sub: `${String(p.job_no ?? '')} · pieces back`.replace(/^ · /, '') };
    case 'polish.receive': return { level: 'big', title: 'Received from polish', sub: `${rows.filter((r) => !r.hold).length} heights saved${rows.some((r) => r.hold) ? ' · some on hold' : ''}` };
    case 'polish.ghanti': return { level: 'small', title: p.code ? `On ${String(p.code)}` : 'Taken off the ghanti' };
    case 'polish.send': if (n(p.cells)) return { level: 'big', title: `${pcs(n(p.cells))} sent to Lab Office Vault`, sub: `${Number(p.total_weight ?? 0).toFixed(2)} ct · ${pcs(Number(p.left ?? 0))} still at polish` };
      return { level: 'big', title: 'Sent to Lab Office Vault', sub: `${pcs(Number(p.count ?? 0))} · ${Number(p.total_weight ?? 0).toFixed(2)} ct${p.override_reason ? '' : ' · waits for their PIN'}` };
    case 'polish.resend': return { level: 'big', title: 'Sent again to Lab Office Vault', sub: `${String(p.ref_no ?? '')}${p.override_reason ? '' : ' · waits for their PIN'}` };
    case 'laser.send': return { level: 'big', title: `Sent to ${String(p.to_name ?? (p.dest === 'polish' ? 'Polish' : 'Lab Office Vault'))}`, sub: `${pcs(Number(p.count ?? 0))} · ${Number(p.total ?? 0).toFixed(2)} ct · ${p.dest === 'polish' ? 'waits for approval' : 'waits for their PIN'}` };
    case 'laser.resend': return { level: 'big', title: `Sent again to ${String(p.to_name ?? 'the receiver')}`, sub: `${String(p.ref_no ?? '')} · waits for their PIN` };
    case 'laser.receive_separate': return { level: 'big', title: 'Received · separate pieces', sub: `${pcs(rows.filter((r) => !r.hold).length)} · ${p.total_weight} ct · seeds become new blocks${p.packet ? ' · kept in a new packet' : ''}` };
    case 'final.details': return { level: 'big', title: 'Final details saved', sub: `${n(p.rows)} piece${n(p.rows) === 1 ? '' : 's'}` };
    case 'owner.issue': return { level: 'big', title: 'Issued to owner', sub: `${n(p.pieces)} pcs${p.weight ? ` · ${Number(p.weight).toFixed(2)} ct` : ''}${p.owner ? ` · ${String(p.owner)}` : ''}` };
    case 'owner.cancel': return { level: 'big', title: 'Issue cancelled', sub: `${String(p.issue_no ?? '')} · pieces ready to issue again` };
    case 'batch.finish': if (p.final_pending) return { level: 'big', title: 'Sent to the Admin', sub: 'Final waits for their PIN; nothing is locked yet' };
    return { level: 'big', title: 'Batch finished', sub: 'Final details, then to the owner (or the laser)' };
    case 'hold.handover': { const t = (Array.isArray(p.pieces) ? p.pieces : []) as { tag?: string }[]; const ok = t.filter((x) => x.tag === 'OK').length;
      return { level: 'big', title: 'Handed to Deenanath', sub: `${pcs(t.length)} · proposed ${ok} OK · ${t.length - ok} REJECT · ${Number(p.ct ?? 0).toFixed(2)} ct` }; }
    case 'hold.audit': return { level: 'big', title: 'Verified · packets in the Vault', sub: pcs(n(p.pieces)) };
    case 'hold.handover_cancel': return { level: 'big', title: 'Handover taken back', sub: String(p.reason ?? '') };
    case 'hold.release': return { level: 'big', title: p.to === 'scrap' ? 'Piece scrapped' : p.to === 'batch' ? 'Back into its batch' : 'Back to stock', sub: p.to === 'stock' ? 'It can be used in another batch' : p.to === 'scrap' ? String(p.reason ?? '') : undefined };
    case 'hold.decide': { const n = Array.isArray(p.cell_ids) ? p.cell_ids.length : 1; return { level: 'big', title: `${n} held piece${n === 1 ? '' : 's'}: ${String(p.decision ?? '')}` }; }
    case 'utility.add': return { level: 'big', title: 'Utility reading saved' };
    case 'cylinder.issue': return { level: 'big', title: 'Cylinders sent for refilling', sub: `${(Array.isArray(p.lines) ? p.lines : []).reduce((a: number, l: { qty?: number }) => a + (Number(l.qty) || 0), 0)} cylinders${p.party_name ? ` · ${String(p.party_name)}` : ''}` };
    case 'cylinder.receive': return { level: 'big', title: 'Cylinders received back', sub: String(p.refill_no ?? '') || undefined };
    default: return kind.startsWith('laser.receive') ? { level: 'big', title: 'Received from laser', sub: n(p.rows) ? pcs(n(p.rows)) : undefined } : { level: 'big', title: 'Saved' };
  }
}
