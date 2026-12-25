// Final guardrail (0149, 22-12-2026; P1120 was marked Final after cycle 1 at 0.52 mm and vanished from the Cycle 2 list).
// A Final batch cannot run another cycle, so a thin or first-cycle Final asks twice, and it is locked only by an Admin's PIN.
import { batchTag } from './batchName';
import { batchCode, fromMachine } from './peCode';
export const FINAL_MIN_MM = 3;
/** the amber warning beside the Final tick; null = nothing unusual. Cycle 1 always asks, whatever the height */
export function finalWarning(avgMm: number | null | undefined, cycleNo: number): string | null {
  const thin = avgMm != null && avgMm > 0 && avgMm < FINAL_MIN_MM;
  if (!thin && cycleNo > 1) return null;
  return `${thin ? `Average final height is only ${avgMm.toFixed(2)} mm (Cycle ${cycleNo}).` : `This is only Cycle ${cycleNo}.`} Final batches cannot run another cycle. Are you sure?`;
}
/** what a Final tick becomes when it is saved: locked at once (an Admin signed) or a request the Admin answers later */
export const finalState = (ticked: boolean, adminSigned: boolean): 'none' | 'final' | 'pending' => (!ticked ? 'none' : adminSigned ? 'final' : 'pending');
export type FinalRequest = { cycle_id: string; batch_id: string; batch_no: string | null; machine: string; ident_machine: string | null; ident_run: string | null; cycle_no: number;
  avg_final: number | null; output: 'chocolate' | 'pieces'; weight: number | null; chocolate_no: string | null; at: string; by: string | null };
/** "PE07 · DEC 01 · C1 (P1120) · 0.52 mm · marked Final by Ramesh" */
export const finalRequestLine = (r: FinalRequest) => { const run = batchTag(r, r.machine)?.run ?? null; const from = fromMachine(r.machine, run); const small = [from && `from ${from}`, r.batch_no].filter(Boolean).join(', ');
  return [`${batchCode(r.machine, run, { cycle: r.cycle_no })}${small ? ` (${small})` : ''}`, r.avg_final != null ? `${Number(r.avg_final).toFixed(2)} mm` : null, `marked Final by ${r.by ?? 'unknown'}`].filter(Boolean).join(' · '); };
