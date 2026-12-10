/** The name a batch or chocolate goes by in the company: machine / run, e.g. "PE09 / May 01 ’26" (owner 10-12-2026:
 *  "any chocolate or batch is identified and communicated by its machine number and the run name only" — one name, one badge). */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The run as people say it: "MAY-01-26" / "AUG01-26" / "PE22/MAY03-26" → { name: "May 01", year: "26" }.
 *  A run that is not month + number (a Kodllin job no.) is kept as it is. */
export function runLabel(run?: string | null, machine?: string | null): { name: string; year: string | null } | null {
  if (!run) return null;
  const r = machine ? run.replace(new RegExp(`^${machine}\\s*[/·-]\\s*`, 'i'), '') : run;   // "PE20 / R123" → "R123"
  const m = r.match(/([A-Za-z]{3,9})[\s._/-]*(\d{1,2})(?:[\s._/-]*(\d{4}|\d{2}))?/);
  const mi = m ? MONTHS.findIndex((x) => m[1].toLowerCase().startsWith(x.toLowerCase())) : -1;
  if (!m || mi < 0) return { name: r.trim(), year: null };
  return { name: `${MONTHS[mi]} ${m[2].padStart(2, '0')}`, year: m[3] ? m[3].slice(-2) : null };
}
export function batchName(machine?: string | null, run?: string | null): string {
  const l = runLabel(run, machine);
  return [machine, l && `${l.name}${l.year ? ` ’${l.year}` : ''}`].filter(Boolean).join(' / ');
}
/** Does a typed search find this batch name? Every word must match; "P09" also finds PE09; "0126" finds "01 ’26"; "september" finds Sep. */
export function nameMatch(q: string, ...texts: (string | null | undefined)[]): boolean {
  const hay = texts.filter(Boolean).join(' ').toLowerCase().replace(/[·/’']/g, ' '); const flat = hay.replace(/[-\s]/g, '');
  return q.trim().toLowerCase().split(/\s+/).filter(Boolean).map((w) => (/^[a-z]{4,}$/.test(w) && MONTHS.some((x) => w.startsWith(x.toLowerCase())) ? w.slice(0, 3) : w))
    .every((w) => hay.includes(w) || flat.includes(w.replace(/-/g, '')) || (/^p\d+$/.test(w) && hay.includes(`pe${w.slice(1).padStart(2, '0')}`)));
}
