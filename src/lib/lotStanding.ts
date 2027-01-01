// One status per lot, and the one box it belongs in (owner 30-12-2026). A lot's verdict (OK / REJECT, 0164) and the box its pieces are
// recorded in are two facts: a REJECT lot still recorded in Hold for Laser showed both as badges, side by side. The verdict wins: the box
// named on a row is the one that may hold the lot, and where it is recorded now is only a muted "now in …". Pure.
import { type BoxRole, mayHold } from './boxRole';
import type { HoldTag } from './hold';
import { originMachine } from './peCode';
import type { Ran } from './holdCustody';

export interface Status { kind: 'ok' | 'reject' | 'mixed' | 'undecided'; label: string; tone: 'green' | 'red' | 'amber' }
/** the verdicts of a lot's pieces (null = not held, or held and not decided: `undecided` says the latter) → ONE status; a mixed lot says its split */
export function holdStatus(verdicts: (HoldTag | string | null | undefined)[], undecided = false): Status | null {
  if (undecided) return { kind: 'undecided', label: 'OK or REJECT?', tone: 'amber' };
  const ok = verdicts.filter((v) => v === 'OK').length, reject = verdicts.filter((v) => v === 'REJECT').length;
  if (!ok && !reject) return null;
  const rest = verdicts.length - ok - reject;
  if (ok && !reject && !rest) return { kind: 'ok', label: 'OK', tone: 'green' };
  if (reject && !ok && !rest) return { kind: 'reject', label: 'REJECT', tone: 'red' };
  return { kind: 'mixed', label: [ok && `${ok} OK`, reject && `${reject} REJECT`, rest && `${rest} not held`].filter(Boolean).join(' · '), tone: 'amber' };
}

export interface StandBox { id: string; box_no: string; role?: BoxRole | null }
export interface Standing<B extends StandBox> { status: Status | null; /** the box to name on the row, and to put it in; null = no one box may hold it */ box: B | null;
  /** where it is recorded now, when that is a box that may not hold it */ wrong: B | null }
/** `hold`: box_waiting's OK / REJECT / '?' of the whole lot; `verdicts`: its pieces', when the screen has them (a mixed packet has hold = null) */
export function lotStanding<B extends StandBox>(lot: { hold: HoldTag | '?' | null; to_box: string | null; kind: string }, boxes: B[], verdicts?: (HoldTag | string | null | undefined)[]): Standing<B> {
  const status = holdStatus(lot.hold && lot.hold !== '?' ? [lot.hold] : verdicts ?? [], lot.hold === '?');
  const now = boxes.find((b) => b.box_no === lot.to_box) ?? null;
  if (!status || lot.kind === 'chocolate') return { status, box: now, wrong: null };
  if (status.kind === 'undecided') return { status, box: null, wrong: null };
  const states: ('ok' | 'reject' | null)[] = status.kind === 'mixed' ? (verdicts ?? []).map((v) => (v === 'REJECT' ? 'reject' : v === 'OK' ? 'ok' : null)) : [status.kind === 'reject' ? 'reject' : 'ok'];
  const takes = (b: B) => mayHold(b, { states });
  // a rejected lot goes to the Rejection Box and nowhere else; an OK one may stay in the OK Box or the Loading Box
  if (now && takes(now)) return { status, box: now, wrong: null };
  const box = status.kind === 'mixed' ? null : boxes.find((b) => b.role === (status.kind === 'reject' ? 'reject' : 'ok')) ?? null;
  return { status, box, wrong: now };
}

/** what a number stands for (piece_codes) as a run + cycle: lib/holdCustody lotRun() then says "PE12 · JUN 02 · C5" or "Mixed · max C3" */
export function ranOf(i: { machine?: string | null; now_machine?: string | null; run?: string | null; cycle?: number | null; trial?: boolean } | null | undefined, cycle?: number | null): Ran | null {
  if (!i || !(i.machine || i.run)) return null;
  return { machine: i.now_machine ?? i.machine ?? null, first_machine: originMachine(i.machine, i.run), run: i.run ?? null, cycle: i.cycle ?? cycle ?? null, trial: i.trial };
}
