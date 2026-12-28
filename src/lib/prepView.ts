// Prep before a cycle and the steps after Shut down, on top of the machine page and on the board (owner 25-12-2026): which batch, what is done, what
// is next. The rules of the steps are prepFlow's (prepOf / postOf); here they are only told step by step, for ONE batch.
import { type Batch, type Floor, type Machine, nextCycleNo } from './floor';
import { postOf, prepOf, type PrepProgress, type Signed } from './prepFlow';
import { FAILED, leakFailure } from './leakRules';
import { after, cleaningProgress, lastOf, sopDuplicate } from './sop';

export interface PrepStep { name: string; state: 'done' | 'part' | 'fail' | 'todo'; note?: string }
export interface PrepView {
  kind: 'prep' | 'shutdown'; batch: Batch | null; /** the cycle it goes into / was shut down */ cycle: number | null; title: string; /** on the board: "Cleaning 2/5", "Prep 4/5" */ short: string;
  steps: PrepStep[]; next: string; last: Signed | null; /** the screen the work goes on in */ view: 'checklist' | 'start' | 'end'; button: 'Continue prep' | 'Continue shutdown';
}
type M = Pick<Machine, 'state' | 'batch' | 'cycle' | 'prep' | 'checklist_done' | 'checklist_signed'>;
const step = (name: string, done: boolean, o: Partial<PrepStep> = {}): PrepStep => ({ name, state: done ? 'done' : 'todo', ...o });
const said = (steps: PrepStep[]) => steps.filter((s) => s.state === 'done').length;

/** null: nothing is begun (needs cleaning), it grows, or it is in maintenance */
export function prepView(m: M, floor?: Pick<Floor, 'batches' | 'checklist_steps'> | null): PrepView | null {
  if (m.state === 'operational') return m.cycle?.shutdown_at ? afterShut(m, m.cycle) : null;
  if (m.state !== 'cleaning' && m.state !== 'available' && m.state !== 'loaded') return null;
  const list = floor?.checklist_steps, title = (n: number) => list?.find((x) => x.step_no === n)?.title;
  const wiped = (m.checklist_signed ?? []).find((x) => { const t = title(x.step_no); return !t || !sopDuplicate(t); });
  const cleaned: Signed | null = wiped ? { by: wiped.by, at: wiped.at, what: title(wiped.step_no) ?? 'Machine cleaning' } : null;
  const base = { kind: 'prep' as const, button: 'Continue prep' as const };
  if (m.state === 'cleaning') {
    const c = cleaningProgress(list, m.checklist_done); const left = (list ?? []).find((x) => !sopDuplicate(x.title) && !m.checklist_done.includes(x.step_no));
    return { ...base, batch: m.batch, cycle: m.batch ? nextCycleNo(m.batch) : null, title: `Cleaning · ${c.done} of ${c.total} done`, short: `Cleaning ${c.done}/${c.total}`, next: left?.title ?? 'Finish the cleaning', last: cleaned, view: 'checklist',
      steps: [step('Machine cleaning', false, { state: c.done ? 'part' : 'todo', note: `${c.done} of ${c.total}` }), ...['Chamber load', 'Condition check', 'Leak test', 'O₂ plasma'].map((n) => step(n, false))] };
  }
  // prep is signed before the batch is on the machine: the newest signed step names it, the same batch Start cycle opens with
  const rows = [...(m.prep?.stages ?? []), ...(m.prep?.leak_tests ?? [])]; const id = m.batch?.id ?? lastOf(rows.filter((r) => !!r.batch_id))?.batch_id ?? null;
  const batch = m.batch ?? floor?.batches?.find((b) => b.id === id) ?? null; const mine = (r: { batch_id?: string | null }) => !id || !r.batch_id || r.batch_id === id;
  const st = (m.prep?.stages ?? []).filter(mine), lt = (m.prep?.leak_tests ?? []).filter(mine); const p = prepOf(st, lt);
  const check = lastOf(st.filter((s) => s.stage === 'condition_check')); const failed = !!leakFailure(after(lt, check?.at), 'pre');
  const steps = [step('Machine cleaning', true), step('Chamber load', st.some((s) => s.stage === 'chamber_load')), step('Condition check', check?.result === 'pass', check?.result === 'fail' ? { state: 'fail', note: 'failed' } : {}),
    step('Leak test', p.rail > 2, failed ? { state: 'fail', note: FAILED } : {}), step('O₂ plasma', p.rail > 3, p.rail === 3 && p.done ? { state: 'part', note: `${p.done} of ${p.total}` } : {})];
  const free = !batch && !rows.length;   // cleaned, nobody has picked a batch yet
  return { ...base, batch, cycle: batch ? nextCycleNo(batch) : null, title: p.rail === 4 ? 'Prep done · ready to start' : free ? 'Cleaned · no batch picked yet' : `Prep · ${said(steps)} of ${steps.length} steps done`,
    short: free ? 'Cleaned' : p.rail === 4 ? p.label : `Prep ${said(steps)}/${steps.length}`, steps, next: free ? 'Pick a batch' : p.next, last: p.last ?? cleaned, view: 'start' };
}
function afterShut(m: M, c: NonNullable<Machine['cycle']>): PrepView {
  const p: PrepProgress = postOf(c); const has = (s: string) => (c.stages ?? []).some((x) => x.stage === s); const leak = lastOf((c.leak_tests ?? []).filter((t) => t.phase === 'post')); const preFail = leakFailure(c.leak_tests, 'pre');
  const steps = [step('Shut down', true), step('Post-leak test', !!leak, leak?.result === 'fail' ? { note: FAILED } : preFail ? { note: 'pre-leak failed' } : {}), step('Chamber open photo', has('chamber_open')), step('Back-side cleaning', has('backside_clean')), step('Result', false)];
  return { kind: 'shutdown', batch: m.batch, cycle: c.cycle_no, title: p.done === p.total ? 'Shut down · ready for the result' : `Shut down · ${p.done} of ${p.total} steps done`, short: p.label, steps, next: p.next, last: p.last, view: 'end', button: 'Continue shutdown' };
}
