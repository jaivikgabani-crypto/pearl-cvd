// Pearl Exim naming standard (owner 19-12-2026, PR #3): self-decoding display codes. The unique DB serials (C1073, B3462, PKT-12, S1001)
// stay underneath for QR labels and lookups; these codes are what people read on cards, pickers and the Brother 62 × 28.9 mm labels.
//   Batch PE04 · DEC 01 · C2 (mixed: · MIX, trial: · TR) · Chocolate CH · PE04-DEC01 · C2 · Packet PK · PE04-DEC01 · C2-A
//   Block B · PE04-DEC01 · 07 · Final rough FIN · PE04-DEC01 · Seed S10-0123 · harvested seed SR10 · PE04-DEC01 · 03
import { parseRun } from '../components/RunPicker';

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const pad2 = (n: number | string) => String(n).padStart(2, '0');

/** "PE4" → "PE04"; null stays null */
export const machineCode = (m?: string | null) => (m ? m.toUpperCase().replace(/^([A-Z]+)0*(\d+)$/, (_, a: string, d: string) => `${a}${pad2(d)}`) : null);
/** "DEC01-26" / "Dec 01 ’26" → "DEC01"; other run names are kept upper-case without spaces */
export function runCode(run?: string | null): string | null {
  if (!run) return null; const r = run.replace(/^[A-Z]{1,3}\d{1,3}\s*[/·]\s*/i, '');
  const p = parseRun(r) ?? parseRun(r.replace(/[’']/g, '').replace(/\s+(\d{2})$/, '-$1'));
  return p ? `${MON[p.mon]}${pad2(p.no)}` : r.toUpperCase().replace(/\s+/g, '');
}
/** "PE04-DEC01": the batch's own name in one token */
export function batchKey(machine?: string | null, run?: string | null) { return [machineCode(machine), runCode(run)].filter(Boolean).join('-'); }

export interface CodeOpts { cycle?: number | null; mixed?: boolean; trial?: boolean }
const tail = (o: CodeOpts) => `${o.cycle ? ` · C${o.cycle}` : ''}${o.trial ? ' · TR' : ''}`;
/** PE04 · DEC 01 · C2 · MIX · TR */
export function batchCode(machine?: string | null, run?: string | null, o: CodeOpts = {}) {
  const r = runCode(run); const rr = r && /^[A-Z]{3}\d{2}$/.test(r) ? `${r.slice(0, 3)} ${r.slice(3)}` : r;
  return [machineCode(machine), rr].filter(Boolean).join(' · ') + (o.cycle ? ` · C${o.cycle}` : '') + (o.mixed ? ' · MIX' : '') + (o.trial ? ' · TR' : '');
}
export const chocolateCode = (machine?: string | null, run?: string | null, o: CodeOpts = {}) => `CH · ${batchKey(machine, run)}${tail(o)}`;
/** split: 'A' / 'B' / 'HOLD' */
export const packetCode = (machine?: string | null, run?: string | null, o: CodeOpts & { split?: string | null } = {}) =>
  `PK · ${batchKey(machine, run)}${o.cycle ? ` · C${o.cycle}${o.split ? `-${o.split}` : ''}` : o.split ? ` · ${o.split}` : ''}${o.trial ? ' · TR' : ''}`;
export const blockCode = (machine?: string | null, run?: string | null, no?: number | null) => `B · ${batchKey(machine, run)}${no != null ? ` · ${pad2(no)}` : ''}`;
export const finalCode = (machine?: string | null, run?: string | null) => `FIN · ${batchKey(machine, run)}`;
/** permanent size-coded seed: S10-0123 (size from L/W, rounded) */
export function seedCode(size: number | null | undefined, serial: number | string) {
  const s = size ? pad2(Math.round(Number(size))) : '00'; return `S${s}-${String(serial).replace(/\D/g, '').padStart(4, '0')}`;
}
export const harvestedSeedCode = (size: number | null | undefined, machine?: string | null, run?: string | null, no?: number | null) =>
  `SR${size ? pad2(Math.round(Number(size))) : ''} · ${batchKey(machine, run)}${no != null ? ` · ${pad2(no)}` : ''}`;

/** Normalised text for search: lower case, no spaces / dashes / dots / middots / quotes, no leading zeros in numbers ("PE04 · Dec 01" → "pe4dec1") */
export const normCode = (s: string) => s.toLowerCase().replace(/[\s\-._·/’'|]+/g, '').replace(/(^|[a-z])0+(\d)/g, '$1$2');

/** prefix shortcuts at the start of a search: ch, pk, b, s10 / s20 / s08, sr, fin, hold, tr, mix */
export const SHORTCUTS = ['ch', 'pk', 'fin', 'hold', 'tr', 'mix', 'sr', 's08', 's10', 's20'] as const;
export function splitShortcut(q: string): { tag: string | null; rest: string } {
  const m = q.trim().toLowerCase().match(/^(ch|pk|fin|hold|tr|mix|sr\d{0,2}|s0?8|s10|s20)(?:\s+|$|(?=\s*[·:-]))(.*)$/);
  return m ? { tag: m[1].replace(/^s0?8$/, 's08'), rest: m[2].trim() } : { tag: null, rest: q.trim() };
}

/** Does a search match these codes / names? Every word (normalised) must be found in the normalised text; a leading shortcut must
 *  be one of `tags` (e.g. ['ch', 'tr'] for a trial chocolate). Parent / child lineage: pass the parent batch's codes in `texts` too. */
export function codeSearch(q: string, texts: (string | null | undefined)[], tags: string[] = []): boolean {
  const { tag, rest } = splitShortcut(q);
  if (tag && !tags.includes(tag)) return false;
  const hay = normCode(texts.filter(Boolean).join(' '));
  const words = rest.split(/\s+/).filter(Boolean).map(normCode).filter(Boolean);
  if (!words.length) return !!tag;
  // "pe4 dec1" also matches when the words run together in the name ("pe4dec1")
  return words.every((w) => hay.includes(w)) || hay.includes(words.join(''));
}

// ---- equipment rosters (guidance only, never a block) ----
export interface Roster { id: string; code: string; name: string; caps: Record<string, string>; note: string | null }
export type SizeKey = '10x10' | '20x20' | '08x08' | 'other';
/** size of a piece from its L / W (mm, ±1.5) */
export function sizeKey(l?: number | null, w?: number | null): SizeKey | null {
  if (!l || !w) return null; const m = Math.max(Number(l), Number(w));
  return Math.abs(m - 10) <= 1.5 ? '10x10' : Math.abs(m - 20) <= 1.5 ? '20x20' : Math.abs(m - 8) <= 1.5 ? '08x08' : 'other';
}
const sizeOk = (rule: string, s: SizeKey | null) => rule === 'all' || s == null || (rule === 'non20' ? s !== '20x20' : rule === s);
/** how well a machine fits the wanted processes and piece sizes: 'fit' (all), 'part' (some processes), 'no' */
export function rosterFit(r: Roster, procs: string[], sizes: (SizeKey | null)[]): { fit: 'fit' | 'part' | 'no'; why: string | null } {
  if (!procs.length) return { fit: 'fit', why: null };
  const bad: string[] = [];
  let can = 0;
  for (const p of procs) {
    const rule = r.caps[p];
    if (!rule) { bad.push(`no ${p}`); continue; }
    const off = sizes.filter((s) => !sizeOk(rule, s));
    if (off.length) bad.push(`${p} ${rule === 'non20' ? 'not 20×20' : rule.replace('x', '×')} only`); else can++;
  }
  return { fit: bad.length === 0 ? 'fit' : can > 0 ? 'part' : 'no', why: bad.length ? `${r.code} ${r.name}: ${bad.join(', ')}` : null };
}
/** recommended first: full fit, then partial, then the rest, each in roster order */
export function sortRoster(list: Roster[], procs: string[], sizes: (SizeKey | null)[]) {
  const rank = { fit: 0, part: 1, no: 2 } as const;
  return list.map((r, i) => ({ r, i, ...rosterFit(r, procs, sizes) })).sort((a, b) => rank[a.fit] - rank[b.fit] || a.i - b.i);
}
/** capability tags for a chip row: "Facing · all", "Separate · 10×10" */
export const capTags = (r: Roster) => Object.entries(r.caps).map(([p, s]) => `${p.replace('Same Ht ', '')}${s === 'all' ? '' : ` · ${s === 'non20' ? 'not 20×20' : s.replace('x', '×')}`}`);

/** "6 pcs from PE25 · May · 12 pcs from PE23 · Aug": where the pieces of a new mixed batch came from */
export function originBreakdown(rows: { machine?: string | null; run?: string | null }[]): string {
  const m = new Map<string, number>();
  for (const r of rows) {
    const rc = runCode(r.run); const mon = rc && /^[A-Z]{3}\d/.test(rc) ? rc.slice(0, 1) + rc.slice(1, 3).toLowerCase() : rc;
    const k = [machineCode(r.machine), mon].filter(Boolean).join(' · ') || 'stock (no batch)'; m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} pc${n === 1 ? '' : 's'} from ${k}`).join(' · ');
}

/** the code printed on a label / card from a piece number and its machine + run: CH_1074 → CH · PE04-DEC01, B3462 → B · PE04-DEC01, a packet → PK · … */
export function labelCode(it: { no: string; machine?: string | null; run?: string | null; packet?: string | null; height?: number | string | null; length?: number | string | null; width?: number | string | null }): string | null {
  if (!it.machine && !it.run) return null;
  if (it.packet) return packetCode(it.machine, it.run);
  if (/^CH[_-]?\d/i.test(it.no)) return chocolateCode(it.machine, it.run);
  if (/^B\d/i.test(it.no)) return blockCode(it.machine, it.run);
  if (/^S\d/i.test(it.no)) return harvestedSeedCode(Math.max(Number(it.length) || 0, Number(it.width) || 0) || null, it.machine, it.run);
  return batchKey(it.machine, it.run);
}
