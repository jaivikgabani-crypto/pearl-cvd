// Pearl Exim naming standard (owner 19-12-2026, PR #3): self-decoding display codes. The unique DB serials (C1073, B3462, PKT-12, S1001)
// stay underneath for QR labels and lookups; these codes are what people read on cards, pickers and the Brother 62 × 28.9 mm labels.
//   Batch PE04 · DEC 01 · C2 (mixed: · MIX, trial: · TR) · Chocolate CH · PE04-DEC01 · C2 · Packet PK · PE04-DEC01 · C2-A
//   Block B · PE04-DEC01 · 07 · Final rough FIN · PE04-DEC01 · Seed S10-0123 · harvested seed SR10 · PE04-DEC01 · 03
// Owner 27-12-2026 (replaces the small "from PE27" of 25-12-2026): a batch, chocolate or packet that moved is called by the machine it is on, or was last
//   on, AND the one it started on, in one word: "PE27/JUL01-26" on PE24 is PE24/PE27 · JUL 01 (machines in between: the timeline). A block, a harvested
//   seed and a final block keep the code printed on them: the FIRST machine of the batch they were GROWN in. PE24/PE27-JUL01, PE24-JUL01 and PE27-JUL01 all find it.
//   In a SAVED run the first machine in front is where it started ("PE09/PE02/Jun03-26" = PE09, 0103); in a name people read or scan it is the last one (readPe).
// Locked 23-12-2026: the year is added only when it is not this year (JAN01-27); a seed's size is 08 / 10 / 20 and its serial is never cut (S10-20140).
//   TR01-26 is a trial run's name, not a machine. pe_run_parts / pe_size / pe_pieces in SQL (0158, 0176) follow the same rules.
import { cleanScan, splitLabel } from './shortcode';
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC', 'TR'];
const pad2 = (n: number | string) => String(n).padStart(2, '0');

/** "PE4" → "PE04"; null stays null */
export const machineCode = (m?: string | null) => (m ? m.toUpperCase().replace(/^([A-Z]+)0*(\d+)$/, (_, a: string, d: string) => `${a}${pad2(d)}`) : null);
const MON_RX = MON.join('|');
const PREFIX = new RegExp(`^(?!(?:${MON_RX})\\d)([A-Z]{1,3}\\d{1,3})(?:\\s*[-/·]\\s*|\\s+)(.+)$`);
/** "PE27/JUL01-26" → first machine PE27, key JUL01, year 26; "Dec 01 ’26" → DEC01 / 26; other run names stay as they are, without spaces */
export function parseRunCode(run?: string | null): { origin: string | null; key: string | null; yy: string | null } {
  let r = (run ?? '').trim().toUpperCase(); let origin: string | null = null; let m: RegExpMatchArray | null;
  while ((m = r.match(PREFIX))) { origin ??= machineCode(m[1]); r = m[2]; }
  m = r.match(new RegExp(`^(${MON_RX})[A-Z]*[\\s._/-]*(\\d{1,2})(?:[\\s._/'’-]*(\\d{4}|\\d{2}))?(?!\\d)`));
  if (!m) return { origin, key: r.replace(/\s+/g, '') || null, yy: null };
  let [no, yy] = [m[2], m[3] ?? null];
  if (yy?.length === 2 && Number(yy) < 20 && Number(no) >= 24) [no, yy] = [yy, no];   // Kodllin wrote some the other way round: NOV-26-02
  return { origin, key: `${m[1]}${pad2(no)}`, yy: yy ? yy.slice(-2) : null };
}
/** the factory's year (IST), two digits */
const yearNow = () => String(new Date(Date.now() + 5.5 * 3_600_000).getUTCFullYear()).slice(-2);
/** "DEC01-26" / "Dec 01 ’26" → "DEC01"; another year keeps it: "JAN01-27" */
export function runCode(run?: string | null): string | null {
  const p = parseRunCode(run); return p.key && p.yy && p.yy !== yearNow() ? `${p.key}-${p.yy}` : p.key;
}
/** the machine a batch started on: the one in front of its run, else `machine`. It names its blocks, harvested seeds and final blocks */
export const originMachine = (machine?: string | null, run?: string | null) => parseRunCode(run).origin ?? machineCode(machine);
/** the machine a batch, chocolate or packet is called by: `machine` (where it is / was last), else the one in front of its run */
export const leadMachine = (machine?: string | null, run?: string | null) => machineCode(machine) ?? parseRunCode(run).origin;
/** the machine it started on, when that is not the one it is on: the second one of "PE25/PE26" */
export const fromMachine = (machine?: string | null, run?: string | null) => { const o = originMachine(machine, run); return o !== leadMachine(machine, run) ? o : null; };
/** the run with the machine it started on in front, when the run does not say it itself: ("PE22", "MAY03-26") → "PE22/MAY03-26" */
export const runFrom = (first?: string | null, run?: string | null) => (first && run && !parseRunCode(run).origin ? `${machineCode(first)}/${run}` : run);
/** a moved name in its two lines on a 62 mm label: "CH · PE20/PE22-MAY03 · C5" → PE20/PE22 and "MAY03 · C5"; null when it has one machine */
export const pairLines = (code: string) => { const m = code.match(/^(?:[A-Z]{2} · )?(PE\d+(?:\/PE\d+)+)(?: · |-)(.+)$/); return m ? { machines: m[1], run: m[2] } : null; };
/** "PE04-DEC01" for what is named by its first machine (blocks, harvested seeds, final blocks) */
export function batchKey(machine?: string | null, run?: string | null) { return [originMachine(machine, run), runCode(run)].filter(Boolean).join('-'); }
/** "PE25/PE26" = on PE25, started on PE26; "PE26" when it never moved */
export const machinePair = (machine?: string | null, run?: string | null) => [leadMachine(machine, run), fromMachine(machine, run)].filter(Boolean).join('/') || null;
/** "PE25/PE26-OCT01" for a batch in one token, a chocolate, a packet */
export function leadKey(machine?: string | null, run?: string | null) { return [machinePair(machine, run), runCode(run)].filter(Boolean).join('-'); }

export interface CodeOpts { cycle?: number | null; mixed?: boolean; trial?: boolean }
/** a start that was cancelled is kept as cycle -1, -2 … (0172): never "C-1" */
const cyc = (n?: number | null) => (!n ? '' : n < 0 ? ' · failed start' : ` · C${n}`);
const tail = (o: CodeOpts) => `${cyc(o.cycle)}${o.trial ? ' · TR' : ''}`;
/** PE04 · DEC 01 · C2 · MIX · TR */
export function batchCode(machine?: string | null, run?: string | null, o: CodeOpts = {}) {
  const r = runCode(run); const rr = r && /^[A-Z]{3}\d{2}(-\d{2})?$/.test(r) ? `${r.slice(0, 3)} ${r.slice(3)}` : r;
  return [machinePair(machine, run), rr].filter(Boolean).join(' · ') + cyc(o.cycle) + (o.mixed ? ' · MIX' : '') + (o.trial ? ' · TR' : '');
}
export const chocolateCode = (machine?: string | null, run?: string | null, o: CodeOpts = {}) => `CH · ${leadKey(machine, run)}${tail(o)}`;
/** split: 'A' / 'B' / 'HOLD' */
export const packetCode = (machine?: string | null, run?: string | null, o: CodeOpts & { split?: string | null } = {}) =>
  `PK · ${leadKey(machine, run)}${o.cycle ? ` · C${o.cycle}${o.split ? `-${o.split}` : ''}` : o.split ? ` · ${o.split}` : ''}${o.trial ? ' · TR' : ''}`;
export const blockCode = (machine?: string | null, run?: string | null, no?: number | null, child?: string | null) =>
  `B · ${batchKey(machine, run)}${no != null ? ` · ${pad2(no)}` : ''}${child ? `${no != null ? '' : ' · '}/${child}` : ''}`;
export const finalCode = (machine?: string | null, run?: string | null) => `FIN · ${batchKey(machine, run)}`;
/** a seed is one of 08 / 10 / 20 mm, whatever its L / W measures now (18.7 → 20, 8.9 → 08) */
export const seedSize = (mm?: number | string | null) => { const n = Number(mm); return !n || n < 0 ? null : n < 9 ? 8 : n < 15 ? 10 : 20; };
/** permanent size-coded seed: S10-0123, S10-20140 (the whole serial) */
export function seedCode(size: number | null | undefined, serial: number | string) {
  const s = seedSize(size); return `S${s ? pad2(s) : '00'}-${String(serial).replace(/\D/g, '').padStart(4, '0')}`;
}
export const harvestedSeedCode = (size: number | null | undefined, machine?: string | null, run?: string | null, no?: number | null) =>
  `SR${seedSize(size) ? pad2(seedSize(size)!) : ''} · ${batchKey(machine, run)}${no != null ? ` · ${pad2(no)}` : ''}`;

/** 0 → A, 1 → B … 25 → Z, 26 → AA */
export const splitLetter = (n: number): string => (n < 26 ? String.fromCharCode(65 + n) : splitLetter(Math.floor(n / 26) - 1) + String.fromCharCode(65 + (n % 26)));
/** the letter a packet itself carries now (after its splits): none, B, D, F … */
export const keptLetter = (seq: number) => (seq > 0 ? splitLetter(2 * seq - 1) : null);

/** What a code is made of, as piece_codes (0158, 0176) gives it. `serial` = the DB number shown small beside it, `no` = the number it is opened by.
 *  `machine` = the first machine, `now_machine` = the one it is called by when that is another one (batch, chocolate, packet) */
export interface PeInfo {
  kind: 'batch' | 'chocolate' | 'packet' | 'block' | 'seed'; id?: string; no: string; serial?: string | null; status?: string | null; machine?: string | null; run?: string | null; cycle?: number | null;
  cell?: number | null; child?: string | null; size?: number | null; harvested?: boolean; final?: boolean; trial?: boolean; mixed?: boolean; batch_id?: string; batch_no?: string | null;
  now?: { batch_id?: string; batch_no?: string | null; machine?: string | null; now_machine?: string | null; run?: string | null; cell?: number | null }; now_machine?: string | null; split_seq?: number; name?: string | null;
  /** a packet that is a part of another (0179): its own letter, PKT-41-A, and what it holds */ letter?: string | null; holds?: string | null;
  /** a block's packet (0159): `in` = it is in it now, else it left it; n = blocks in it now / that left it and are still about */ pk?: { no: string; in?: boolean; n: number };
}
/** THE name of a batch / chocolate / packet / block / seed on every screen and label (owner 23-12-2026). Null: nothing is known beyond its own
 *  number (a Kodllin block with no batch, a seed with no serial) → show that number. */
export function peName(i: PeInfo | null | undefined): string | null {
  if (!i) return null; const known = !!(i.machine || i.run); const o = { cycle: i.cycle, trial: i.trial, mixed: i.mixed };
  if (i.kind === 'seed') return i.harvested && known ? harvestedSeedCode(i.size, i.machine, i.run, i.cell) : i.size && /^S\d+$/i.test(i.serial ?? '') ? seedCode(i.size, i.serial!) : null;
  if (!known) return null; const on = i.now_machine ?? i.machine, first = originMachine(i.machine, i.run); const run = first && first !== machineCode(on) ? `${first}/${i.run ?? ''}` : i.run;
  if (i.kind === 'batch') return batchCode(on, run, o);
  if (i.kind === 'chocolate') return chocolateCode(on, run, o);
  if (i.kind === 'packet') return packetCode(on, run, { ...o, split: [i.letter ?? keptLetter(i.split_seq ?? 0), /\bhold\b/i.test(i.name ?? '') ? 'HOLD' : null].filter(Boolean).join('-') || null });
  return i.final ? finalCode(i.machine, i.run) : blockCode(i.machine, i.run, i.cell, i.child);
}
/** what a list row alone can say (offline, or before piece_codes answers): kind from its number, batch from its machine + run; no cell yet */
export function peGuess(no: string, r: { machine?: string | null; run?: string | null; size?: number | string | null; cycle?: number | null; cell?: number | null; trial?: boolean; /** a batch, and the machine it is on now */ kind?: 'batch'; on?: string | null } = {}): PeInfo | null {
  const t = no.trim();
  if (r.kind === 'batch') { const now = machineCode(r.on); return { kind: 'batch', no: t, serial: t, machine: r.machine, run: r.run, cycle: r.cycle, trial: r.trial, now_machine: now && now !== originMachine(r.machine, r.run) ? now : null }; }
  if (/^CH[_-]?\d/i.test(t)) return { kind: 'chocolate', no: t, serial: t, machine: r.machine, run: r.run, cycle: r.cycle };
  if (/^PKT-?\d/i.test(t)) return { kind: 'packet', no: t, serial: t, machine: r.machine, run: r.run, cycle: r.cycle };
  if (/^S\d+$/i.test(t)) return { kind: 'seed', no: t, serial: t, size: seedSize(r.size) };
  if (/^B\d+$/i.test(t) || /\/B\d+(\/|-|$)/i.test(t)) return { kind: 'block', no: t, serial: t, machine: r.machine, run: r.run, cell: r.cell };
  return null;
}

/** Normalised text for search: lower case, no spaces / dashes / dots / middots / quotes, no leading zeros in numbers ("PE04 · Dec 01" → "pe4dec1") */
export const normCode = (s: string) => s.toLowerCase().replace(/[\s\-._·/’'|]+|[^\x00-\x7f]+/g, '').replace(/(^|[a-z])0+(\d)/g, '$1$2');

/** a moved name in a text or a search, "PE20/PE22-MAY03" or "PE20/PE22 · MAY 03": the same name by each machine, so all three spellings find it */
export const pairNames = (s: string) => [...s.matchAll(/\b(PE\d{1,3}(?:\/PE\d{1,3})+)([\s·-]+)([A-Z]{2,3}[\s-]?\d{1,2}(?:-\d{2})?)(?!\d)/gi)].flatMap((m) => m[1].split('/').map((x) => `${x}-${m[3]}`));

/** prefix shortcuts at the start of a search: ch, pk, b (B · PE04…, not B3462), s10 / s20 / s08, sr, fin, hold, tr, mix */
export const SHORTCUTS = ['ch', 'pk', 'fin', 'hold', 'tr', 'mix', 'sr', 's08', 's10', 's20', 'b'] as const;
export function splitShortcut(q: string): { tag: string | null; rest: string } {
  const m = q.trim().toLowerCase().match(/^(ch|pk|fin|hold|tr|mix|sr\d{0,2}|s0?8|s10|s20)(?:\s+|$|(?=\s*[·:-]))(.*)$/);
  const b = q.trim().toLowerCase().match(/^b(?:\s*[·:-]\s*|\s+)(.*)$/);   // "B · PE04-DEC01 · 07"; "B3462" stays a number
  if (b) return { tag: 'b', rest: b[1].trim() };
  return m ? { tag: m[1].replace(/^s0?8$/, 's08'), rest: m[2].trim() } : { tag: null, rest: q.trim() };
}

/** Does a search match these codes / names? Every word (normalised) must be found in the normalised text; a leading shortcut must
 *  be one of `tags` (e.g. ['ch', 'tr'] for a trial chocolate). Parent / child lineage: pass the parent batch's codes in `texts` too. */
export function codeSearch(q0: string, texts: (string | null | undefined)[], tags: string[] = []): boolean {
  const text = texts.filter(Boolean).join(' '); const hay = [text, ...pairNames(text)].map(normCode).join('|'); const label = splitLabel(q0); if (label.no && hay.includes(normCode(label.no))) return true;   // a scanned slip: its number
  const { tag, rest } = splitShortcut(label.no ? label.name : cleanScan(q0));
  if (tag && !tags.includes(tag)) return false;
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
    const k = [originMachine(r.machine, r.run), mon].filter(Boolean).join(' · ') || 'stock (no batch)'; m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} pc${n === 1 ? '' : 's'} from ${k}`).join(' · ');
}
