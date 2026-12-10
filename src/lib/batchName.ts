/** The name a batch or chocolate goes by in the company: machine + run, e.g. "PE09 · MAY-01-26" (owner 10-12-2026:
 *  "any chocolate or batch is identified and communicated by its machine number and the run name only" — one name, one badge). */
export function batchName(machine?: string | null, run?: string | null): string {
  const r = run && machine ? run.replace(new RegExp(`^${machine}\\s*[/·-]\\s*`, 'i'), '') : run;   // "PE20 / R123" → "R123"
  return [machine, r].filter(Boolean).join(' · ');
}
/** Does a typed search find this batch name? Every word must match; "P09" also finds PE09; "0126" finds "01-26". */
export function nameMatch(q: string, ...texts: (string | null | undefined)[]): boolean {
  const hay = texts.filter(Boolean).join(' ').toLowerCase().replace(/[·/]/g, ' '); const flat = hay.replace(/[-\s]/g, '');
  return q.trim().toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w) || flat.includes(w.replace(/-/g, ''))
    || (/^p\d+$/.test(w) && hay.includes(`pe${w.slice(1).padStart(2, '0')}`)));
}
