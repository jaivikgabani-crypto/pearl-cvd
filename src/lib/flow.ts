// Flow board (owner 05-12-2026): every batch sits in one stage of the company's loop, with how long it has waited there
// and the one next step. Layout → Ready → Growing → Ended → Laser → Polish → Next cycle (back to Ready), and Final after the last cycle.
// Every step stays optional (many exceptions): the next step is a suggestion; the batch page keeps all choices.
import { chocolateCode } from './peCode';
import { type Batch, type Floor, lastCycleNo, type Machine, nextCycleNo } from './floor';
import { batchTag } from './batchName';
import { avgOf } from './facts';

export type Stage = 'layout' | 'ready' | 'growing' | 'ended' | 'laser' | 'lasered' | 'polish' | 'polished' | 'final';
export const STAGES: { k: Stage; label: string; /** on the narrow state bar */ short: string; hint: string; lateH: number }[] = [
  { k: 'layout', label: 'Layout', short: 'Layout', hint: 'made, waiting for a machine', lateH: 48 },
  { k: 'ready', label: 'Ready to start', short: 'Ready', hint: 'on a machine: cleaning, checklist', lateH: 24 },
  { k: 'growing', label: 'Growing', short: 'Growing', hint: 'cycle running', lateH: Infinity },
  { k: 'ended', label: 'Cycle ended', short: 'Ended', hint: 'result in the lab', lateH: 24 },
  { k: 'laser', label: 'At laser', short: 'At laser', hint: 'separate, DLC, facing', lateH: 24 },
  { k: 'lasered', label: 'Lasered', short: 'Lasered', hint: 'back from laser: send to polish', lateH: 24 },
  { k: 'polish', label: 'At polish', short: 'At polish', hint: 'growth / both sides', lateH: 24 },
  { k: 'polished', label: 'Polished', short: 'Polished', hint: 'in the lab: next cycle (keep, hold, add)', lateH: 48 },
  { k: 'final', label: 'Final', short: 'Final', hint: 'final laser, details, issue', lateH: 72 },
];

export interface Card { id: string; stage: Stage; batch: Batch; machine: Machine | null; title: string; sub: string;
  since: string | null; done: string[]; action: { label: string; href: string } | null; alt?: { label: string; href: string }; running?: boolean }

const pcs = (n: number) => `${n} pc${n === 1 ? '' : 's'}`;
const lastBack = (b: Batch) => [...(b.route?.steps ?? [])].filter((s) => s.back_at).sort((x, y) => String(x.back_at).localeCompare(String(y.back_at))).pop();
const lastOut = (b: Batch, dept: 'laser' | 'polish') => [...(b.route?.steps ?? [])].filter((s) => s.dept === dept && !s.back_at).sort((x, y) => x.out_at.localeCompare(y.out_at)).pop();

/** steps finished since the last cycle ended, for the ✓ chips on a card */
export const doneSteps = (b: Batch) => {
  const back = (b.route?.steps ?? []).filter((x) => x.back_at);
  return [...(back.some((x) => x.dept === 'laser') ? ['Lasered'] : []), ...(back.some((x) => x.dept === 'polish') ? ['Polished'] : [])];
};

/** stage of a batch that is not running on a machine */
export function stageOf(b: Batch): Stage {
  if (!b.cycles_done) return 'layout';
  const choc = b.last_cycle?.output !== 'pieces' ? b.last_cycle?.chocolate : null;
  if (b.route?.at === 'polish') return 'polish';
  if (b.route?.at === 'laser' || choc?.status === 'at_laser') return 'laser';
  if (b.last_cycle?.is_final) return 'final';
  const back = lastBack(b);
  return !back ? 'ended' : back.dept === 'polish' ? 'polished' : 'lasered';
}

/** its last chocolate by its Pearl Exim code (CH · PE04-DEC01 · C2), or its number when the batch has no name */
const chocName = (b: Batch) => { const lc = b.last_cycle; const t = batchTag(b, lc?.machine) ?? { machine: lc?.machine, run: lc?.run_no }; return t.run ? chocolateCode(t.machine, t.run, { cycle: lc?.cycle_no }) : lc?.chocolate?.chocolate_no ?? 'chocolate'; };
export function flowCards(floor: Floor): Card[] {
  const out: Card[] = [];
  for (const m of floor.machines) {
    if (!m.batch) continue;
    const b = m.batch; const no = b.batch_no ?? 'New batch';
    if (m.state === 'operational' && m.cycle) {
      out.push({ id: `m-${m.id}`, stage: 'growing', batch: b, machine: m, title: no, running: true, done: [],
        sub: `${m.code} · cycle ${m.cycle.cycle_no} · ${pcs(b.total_pieces)}${b.recipe ? ` · ${b.recipe}` : ''}`, since: m.cycle.start_at,
        action: { label: 'Open machine', href: `/machine?code=${m.code}` } });
    } else if (m.state !== 'operational') {
      const step = m.state === 'loaded' || m.checklist_complete ? 'Start cycle' : m.state === 'cleaning' ? `Checklist ${m.checklist_done.length}/8` : 'Clean & checklist';
      out.push({ id: `m-${m.id}`, stage: 'ready', batch: b, machine: m, title: no, done: doneSteps(b),
        sub: `${m.code} · cycle ${nextCycleNo(b)} next · ${pcs(b.total_pieces)}`, since: m.since,
        action: { label: `${step} →`, href: `/machine?code=${m.code}&do=${m.state === 'loaded' || m.checklist_complete ? 'start' : 'checklist'}` } });
    }
  }
  const onMachine = new Set(out.map((c) => c.batch.id));
  for (const b of floor.batches ?? []) {
    if (onMachine.has(b.id)) continue;
    const s = stageOf(b); const no = b.batch_no ?? 'New batch (no. on sync)'; const lc = b.last_cycle;
    const choc = lc?.output !== 'pieces' ? lc?.chocolate : null;
    const base = { id: `b-${b.id}`, stage: s, batch: b, machine: null, title: no, done: doneSteps(b) };
    if (s === 'layout') out.push({ ...base, sub: `${pcs(b.total_pieces)}${Number(b.total_weight) ? ` · ${Number(b.total_weight).toFixed(2)} ct` : ''}${b.recipe ? ` · ${b.recipe}` : ''}`, since: b.loaded_at ?? null,
      action: { label: 'Start on a machine →', href: `/batch?id=${b.id}` } });
    else if (s === 'ended' || s === 'final') {
      const what = choc ? `${chocName(b)}${choc.chocolate_no && choc.chocolate_no !== chocName(b) ? ` (${choc.chocolate_no})` : ''} · ${Number(choc.weight ?? 0).toFixed(2)} ct` : `${pcs((b.cells ?? []).length)} loose`;
      const action = choc?.status === 'available' && choc.id ? { label: `Send ${chocName(b)} to laser →`, href: `/laser?issue=${choc.id}` }
        : s === 'final' ? { label: 'Final details · issue →', href: '/final' } : !choc ? { label: `Start cycle ${nextCycleNo(b)} →`, href: `/batch?id=${b.id}` } : { label: 'Next step →', href: `/batch?id=${b.id}` };
      // short cycle (loose pieces): usually straight back in; the laser is optional (owner 06-12-2026)
      const alt = !choc && s === 'ended' ? { label: 'or send pieces to laser', href: `/laser?pieces=${b.id}` } : undefined;
      out.push({ ...base, sub: `After cycle ${nextCycleNo(b) - 1}${lc?.machine ? ` on ${lc.machine}` : ''} · ${what}`, since: lc?.end_at ?? null, action, alt });
    } else if (s === 'laser') {
      const st = lastOut(b, 'laser');
      out.push({ ...base, sub: `${st?.what ?? 'At laser'}${st?.job_no ? ` · ${st.job_no}` : ''}`, since: st?.out_at ?? lc?.end_at ?? null, action: { label: 'Receive from laser →', href: '/laser' } });
    } else if (s === 'polish') {
      const pj = b.route?.polish_job;
      out.push({ ...base, sub: `${pcs(pj?.cells?.length || (b.cells ?? []).length)}${pj?.to ? ` · with ${pj.to}` : ''}`, since: pj?.issued_at ?? lastOut(b, 'polish')?.out_at ?? null,
        action: { label: 'At polish: open →', href: `/polish?job=${pj?.id ?? ''}` } });
    } else {
      if (b.route?.acid) { out.push({ ...base, sub: `${pcs((b.cells ?? []).length)} · polished, not boiled in acid yet`, since: lastBack(b)?.back_at ?? null, action: { label: 'Acid boiling →', href: '/polish' } }); continue; }
      const st = lastBack(b); const start = { label: `Start cycle ${nextCycleNo(b)} →`, href: `/batch?id=${b.id}` };
      // back from the laser, not polished yet: polish is the usual next step (growth side / both sides); starting the cycle stays possible
      // only separate pieces go to polish (server: SEPARATE_FIRST); a chocolate back whole (side DLC, facing) goes to the laser to separate first
      const toPolish = st?.dept === 'laser' && lc?.output === 'pieces';
      const toSeparate = st?.dept === 'laser' && !toPolish && choc?.status === 'available' && choc.id
        ? { label: `Separate ${chocName(b)} at laser (before polish) →`, href: `/laser?issue=${choc.id}` } : null;
      out.push({ ...base, sub: `${st?.what ? `${st.what} · ` : ''}${choc ? `${chocName(b)} (not separated)` : pcs((b.cells ?? []).length)} · cycle ${nextCycleNo(b)} next`, since: st?.back_at ?? null,
        action: toPolish ? { label: 'Send to polish →', href: `/polish?batch=${b.id}` } : toSeparate ?? start,
        alt: toPolish || toSeparate ? { label: `or start cycle ${nextCycleNo(b)}`, href: start.href } : undefined });
    }
  }
  return out;
}

/** the run name that identifies a batch (owner 09-12-2026): the running cycle's, else the last cycle's */
/** machine a batch card shows: where it is / last ran, else the machine it was made for (owner 10-12-2026: batch = machine + run) */
export const machineOf = (c: Card) => c.machine?.code ?? c.batch.last_cycle?.machine ?? c.batch.ident_machine ?? null;
/** run shown with it: the batch's own name (first machine + run) when saved, else the cycle's run */
export const runOf = (c: Card) => batchTag(c.batch, machineOf(c))?.run ?? ((c.running ? c.machine?.cycle?.run_no : null) || c.batch.last_cycle?.run_no || null);

export const waitText = (h: number | null) => (h == null ? '' : h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`);

/** average height (mm) of the pieces as they are now: after polish / laser, else the last result, else the chocolate's own; null = not recorded */
export const batchHeight = (b: Batch): number | null => {
  const at = b.now_heights ?? b.last_cycle?.final_heights ?? {};
  return avgOf((b.cells ?? []).map((c) => at[String(c.cell_no)])) ?? avgOf([b.last_cycle?.output === 'pieces' ? null : b.last_cycle?.chocolate?.height]);
};
/** the three numbers of a batch card (owner 24-12-2026): pieces · weight · cycle, and under the cycle where it stands ("on PE08", "next · PE05").
 *  After a cycle the title already says C1, so the third number is the height (mm); with no height recorded the cycle stays. */
export function batchStats(c: Card): { label: string; value: string }[] {
  const b = c.batch; const mc = machineOf(c); const w = b.weight_now ?? (Number(b.total_weight) || null);
  const done = !c.running && c.stage !== 'layout' && c.stage !== 'ready';
  const [n, word] = c.running ? [c.machine?.cycle?.cycle_no ?? nextCycleNo(b), mc ? `on ${mc}` : 'running'] : !done ? [nextCycleNo(b), mc ? `next · ${mc}` : 'next'] : [lastCycleNo(b), mc ? `done · ${mc}` : 'done'];
  const h = done ? batchHeight(b) : null;
  return [{ label: 'Pieces', value: String((b.cells ?? []).length || b.total_pieces) }, { label: 'Weight ct', value: w == null ? '—' : Number(w).toFixed(2) },
    h != null ? { label: 'Height mm', value: h.toFixed(2) } : { label: word, value: `C${n}` }];
}
/** what the card still has to say after its numbers: the line of the board without the machine, the pieces, the weight and the cycle */
export const cardNote = (c: Card) => c.sub.replace(/^After cycle \d+( on PE\d+)?/, '').split(' · ')
  .filter((x) => x && !/^(PE\d+|cycle \d+( next)?|\d+ pcs?|[\d.]+ ct)$/.test(x.trim())).join(' · ');
/** seeds, blocks or both: what the batch is made of */
export const pieceKind = (b: Pick<Batch, 'cells'>) => { const s = new Set((b.cells ?? []).map((x) => x.piece_type)); return !s.size ? null : s.size > 1 ? 'Seeds + blocks' : s.has('seed') ? 'Seeds' : 'Blocks'; };
/** the next step in two or three words for the button of a card ("Send CH_1072 to laser →" → "To laser") */
export const shortStep = (l: string) => {
  const t = l.replace(/\s*→$/, '');
  if (/^Send .* to laser/i.test(t) || /^Separate .* at laser/i.test(t)) return 'To laser';
  if (/^Send to polish/i.test(t)) return 'To polish';
  if (/^Receive/i.test(t)) return 'Receive';
  if (/^Start (cycle|on a machine)/i.test(t)) return 'Start';
  if (/^Final details/i.test(t)) return 'Final';
  if (/^(Open machine|At polish)/i.test(t)) return 'Open';
  if (/^Clean & checklist|^Checklist/i.test(t)) return 'Checklist';
  return t;
};
