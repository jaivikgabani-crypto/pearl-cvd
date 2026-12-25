import { batchCode, codeSearch, fromMachine, machineCode, originMachine, splitShortcut } from './peCode';
import { cleanScan, splitLabel } from './shortcode';
/** The name a batch or chocolate goes by in the company: machine / run, e.g. "PE09 / May 01 ’26" (owner 10-12-2026:
 *  "any chocolate or batch is identified and communicated by its machine number and the run name only" — one name, one badge). */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The run as people say it: "MAY-01-26" / "AUG01-26" / "PE22/MAY03-26" → { name: "May 01", year: "26" }.
 *  A run that is not month + number (a Kodllin job no.) is kept as it is. */
export function runLabel(run?: string | null, machine?: string | null): { name: string; year: string | null; from?: string } | null {
  if (!run) return null;
  // machine codes in front of the run: this machine's is dropped ("PE20 / R123" on PE20 → "R123"); another one is the machine the batch
  // started on and stays part of its name (owner 10-12-2026: "PE14/Nov01-26" running on PE17 is PE17 · PE14 Nov 01)
  let r = machine ? run.replace(new RegExp(`^${machine}\\s*[/·-]\\s*`, 'i'), '') : run; let from: string | undefined; let m: RegExpMatchArray | null;
  while ((m = r.match(/^\s*([A-Za-z]{1,3}\d{1,3})\s*[/·]\s*/))) {
    const c = m[1].toUpperCase(); if (!from && c !== machine?.toUpperCase()) from = c; r = r.slice(m[0].length);
  }
  const out = runLabelOf(r); return out && from ? { ...out, from } : out;
}
function runLabelOf(r: string): { name: string; year: string | null } | null {
  const m = r.match(/([A-Za-z]{3,9})[\s._/-]*(\d{1,2})(?:[\s._/-]*(\d{4}|\d{2}))?/);
  const mi = m ? MONTHS.findIndex((x) => m[1].toLowerCase().startsWith(x.toLowerCase())) : -1;
  if (!m || mi < 0) return { name: r.trim(), year: null };
  return { name: `${MONTHS[mi]} ${m[2].padStart(2, '0')}`, year: m[3] ? m[3].slice(-2) : null };
}
/** Pearl Exim standard (owner 23-12-2026, one name on every screen): "PE09 · MAY 01". A moved batch is called by the machine it is on, with its first
 *  one behind it (owner 25-12-2026: PE24 + "PE27/JUL01-26" → "PE24 · JUL 01 (from PE27)"): two batches can have the same machine and run then. */
export const batchName = (machine?: string | null, run?: string | null): string => { const f = fromMachine(machine, run); return `${batchCode(machine, run)}${f ? ` (from ${f})` : ''}`; };
/** the machine it is on now, when it started on another one */
export const nowOn = (machine?: string | null, run?: string | null) => { const m = machineCode(machine); return m && run && originMachine(machine, run) !== m ? m : null; };
/** everything a batch name can be searched by: the code, the machine it is on and the first one, the run with its year as saved */
export const batchText = (machine?: string | null, run?: string | null) => [batchName(machine, run), machine, run].filter(Boolean).join(' ');
/** Machine + run to show for a batch (owner 10-12-2026): its own name for life = the machine it first ran on + that run, with the machine
 *  it is on now in front when that is another one (PE07 · PE01/MAY01-26). `here` = machine it is on / came from now. Null: no name saved. */
export function batchTag(b: { ident_machine?: string | null; ident_run?: string | null } | null | undefined, here?: string | null): { machine: string | null; run: string } | null {
  if (!b?.ident_run) return null;
  const first = b.ident_machine ?? null; const now = here ?? first;
  return { machine: now, run: first && now && first !== now ? `${first}/${b.ident_run}` : b.ident_run };
}
/** the run without machine codes ("PE01/DEC04-26" → "DEC04-26"): board tiles and relay cards, where the machine is already the title (22-12-2026) */
export const bareRun = (run?: string | null) => run?.replace(/^\s*(?:[A-Za-z]{1,3}\d{1,3}\s*[/·]\s*)+/, '') ?? null;
/** Does a typed search find this batch name? Every word must match; "P09" also finds PE09; "0126" finds "01 ’26"; "september" finds Sep. */
export function nameMatch(q0: string, ...texts: (string | null | undefined)[]): boolean {
  // a whole code ("PE27 · JUL 01 · C6", "B · PE27-JUL01 · 07/2"): its cycle and cell are not part of a batch's name, so they do not narrow here
  if (splitLabel(q0).no) return codeSearch(q0, texts);   // a scanned slip of today carries the number
  let q = cleanScan(q0).replace(/(\bPE\d+\s*[-·]\s*[A-Z]{3}\s?\d{2}(?:-\d{2})?)(?:\s*·\s*(?:C\d+(?:-[A-Z-]+)?|\d{1,4}(?:\/[\d/-]+)?|MIX|TR))+\s*$/i, '$1');
  // Pearl Exim codes (owner 19-12-2026, PR #3): a leading shortcut (ch, pk, fin, s20, hold, tr, mix…) narrows; "pe4 dec1" = "PE04 · Dec 01"
  const sc = splitShortcut(q);
  if (sc.tag) {
    const all = texts.filter(Boolean).join(' ');
    if ((sc.tag === 'tr' || sc.tag === 'mix' || sc.tag === 'hold') && !new RegExp(`(^|[^a-z])${sc.tag}([^a-z]|$)`, 'i').test(all)) return false;
    if (!sc.rest) return sc.tag === 'tr' || sc.tag === 'mix' || sc.tag === 'hold';
    q = sc.rest;
  }
  if (codeSearch(q, texts)) return true;
  const hay = texts.filter(Boolean).join(' ').toLowerCase().replace(/[·/’']/g, ' '); const flat = hay.replace(/[-\s]/g, '');
  return q.trim().toLowerCase().split(/\s+/).filter(Boolean).map((w) => (/^[a-z]{4,}$/.test(w) && MONTHS.some((x) => w.startsWith(x.toLowerCase())) ? w.slice(0, 3) : w))
    .every((w) => hay.includes(w) || flat.includes(w.replace(/-/g, '')) || (/^p\d+$/.test(w) && hay.includes(`pe${w.slice(1).padStart(2, '0')}`)));
}
/** Name of a job for a list (redesign phase 2): its batches' machine · run names, else the job number. */
export function jobName(names: ({ machine?: string | null; run?: string | null } | null | undefined)[] | null | undefined, jobNo?: string | null): string {
  const t = [...new Set((names ?? []).filter((n) => n && (n.machine || n.run)).map((n) => batchName(n!.machine, n!.run)))];
  return t.length ? (t.length > 2 ? `${t.slice(0, 2).join(' + ')} +${t.length - 2}` : t.join(' + ')) : jobNo ?? 'new';
}
