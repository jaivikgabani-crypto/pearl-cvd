// LabVIEW's alarm text, split and named (owner 28-12-2026, from 8 months of Alam_logs). It joins alarms with and without a
// comma ("Checksum errorMuegge busMW Head IN Water Temp High") and one name has a comma of its own ("Communication, magnetron
// head"), so known names are picked out first and only what is left is split at commas. The ingest route uses this, so a rule
// changes here without touching the reactor PC. utility = the bundle a stopped reactor raises by itself (never escalated idle).

export type Category = 'cooling' | 'microwave' | 'process' | 'gas' | 'utility' | 'other';
export interface AlarmItem { label: string; category: Category; utility: boolean }
export const CATEGORY_WORD: Record<Category, string> = { cooling: 'Cooling', microwave: 'Microwave & power', process: 'Chamber & process', gas: 'Gas flow', utility: 'Utilities', other: 'Other' };

const GAS = '(CO2|CH4|H2|N2|O2|Ar)';
const gas = (g: string) => (g.length === 2 && g.toLowerCase() === 'ar' ? 'Ar' : g.toUpperCase());
const word = (s: string) => ({ chamber: 'Chamber', stage: 'Stage', mw: 'MW', 'mw head': 'MW Head', 'mw cpu': 'MW CPU' })[s.toLowerCase().replace(/\s+/g, ' ')] ?? s;
const item = (label: string, category: Category, utility = false): AlarmItem => ({ label, category, utility });

const RULES: [RegExp, (m: RegExpExecArray) => AlarmItem][] = [
  [/(chamber|stage|mw)\s*water\s*flow(?:\s*(?:too\s*)?(?:low|lo))?/gi, (m) => item(`${word(m[1])} Water Flow Low`, 'cooling', true)],
  [/(mw\s*head|mw\s*cpu|stage|chamber)\s*(?:(in|out)\s+)?(water\s*)?temp(?:erature|\.)?\s*(?:too\s*)?(?:high|hi)/gi,
    (m) => item(`${word(m[1])}${m[2] ? ` ${m[2].toUpperCase()}` : ''}${m[3] ? ' Water' : ''} Temp High`, 'cooling')],   // "MW Head Temp" is the head itself, not its water
  [/water\s*temperature/gi, () => item('Water Temperature', 'cooling')],
  [/(?:checksum\s*error\s*)?muegge\s*bus(?:\s*checksum(?:\s*error)?)?/gi, () => item('Muegge Bus Checksum Error', 'microwave')],
  [/checksum\s*error/gi, () => item('Checksum Error', 'microwave')],
  [/communication,?\s*magnetron\s*head/gi, () => item('Magnetron Head Communication', 'microwave')],
  [/magnetron\s*head/gi, () => item('Magnetron Head', 'microwave')],
  [/magnetron\s*not\s*permissible/gi, () => item('Magnetron Not Permissible', 'microwave')],
  [/mains\s*voltage(?:\s*(?:too\s*)?(?:low|high|lo|hi|failure|fail|error|missing))?/gi, (m) => item(m[0].replace(/\s+/g, ' '), 'microwave')],
  [/set\s*point\s*power\s*(?:is\s*)?too\s*low/gi, () => item('Setpoint Power Too Low', 'microwave')],
  [/power\s*supply(?:\s*(?:error|fault|failure|not ready|off))?/gi, (m) => item(m[0].replace(/\s+/g, ' '), 'microwave')],
  [/chamber\s*pressure\s*overshoot/gi, () => item('Chamber Pressure Overshoot', 'process')],
  [/temperature\s*(?:too\s*)?low/gi, () => item('Temperature Low', 'process')],
  [new RegExp(`${GAS}\\s*inlet\\s*pressure\\s*(low|lo|high|hi)`, 'gi'), (m) => item(`${gas(m[1])} Inlet Pressure ${m[2][0].toLowerCase() === 'l' ? 'LO' : 'HI'}`, 'utility', true)],
  [new RegExp(`${GAS}\\s*act(?:ual|\\.)?\\s*flow\\s*error`, 'gi'), (m) => item(`${gas(m[1])} Act Flow Error`, 'gas')],
  [new RegExp(`${GAS}\\s*(?:act(?:ual|\\.)?\\s*flow\\s*)?below\\s*low\\s*alarm\\s*value`, 'gi'), (m) => item(`${gas(m[1])} Below Low Alarm Value`, 'gas')],
  [/cda(?:\s*air)?(?:\s*pressure)?\s*(?:too\s*)?(?:low|lo)/gi, () => item('CDA Air Low', 'utility', true)],
];

export const isCleared = (message: string) => /^\s*no\s*alarm/i.test(message);

/** the alarms named in one log line, each once, in the order written. An unknown name is kept as it is ("Other"), never dropped. */
export function normalizeAlarm(message: string): AlarmItem[] {
  if (isCleared(message)) return [];
  const found: { from: number; to: number; it: AlarmItem }[] = [];
  for (const [re, make] of RULES) for (const m of message.matchAll(re)) {
    const from = m.index, to = from + m[0].length;
    if (!found.some((f) => from < f.to && to > f.from)) found.push({ from, to, it: make(m as RegExpExecArray) });   // the earlier rule wins
  }
  found.sort((a, b) => a.from - b.from);
  const out: AlarmItem[] = []; let at = 0;
  const rest = (s: string) => { for (const x of s.split(',')) { const t = x.trim().replace(/\s+/g, ' '); if (t.length > 2) out.push(item(t.slice(0, 120), 'other')); } };
  for (const f of found) { rest(message.slice(at, f.from)); out.push(f.it); at = f.to; }
  rest(message.slice(at));
  return out.filter((x, i) => out.findIndex((y) => y.label === x.label) === i);
}
