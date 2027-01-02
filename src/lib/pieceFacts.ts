// Where a piece or a batch stands and what it weighs (0216: rpc piece_facts / batch_facts), and the age of a hold. Pure rules.
export interface Polished { at?: string | null; job_no?: string | null; pcs?: number | null; /** this piece's / all pieces' own reading */ ct?: number | null; /** weighed together with others */ group_ct?: number | null }
export interface Facts { dept?: string | null; initial_ct?: number | null; current_ct?: number | null; packet?: { id: string; no: string } | null; packets?: { id: string; no: string; pcs: number }[] | null; polished?: Polished | null }

const n = (v: number | null | undefined) => (Number(v) > 0 ? Number(v) : null);
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

/** the one weight to show: the present one, else the last polished reading, else the first one. Never blank or 0 while one of them is known */
export function weightNow(f: Facts, current?: number | null): { ct: number; from: 'current' | 'polished' | 'initial' } | null {
  const pairs: [number | null, 'current' | 'polished' | 'initial'][] = [[n(current) ?? n(f.current_ct), 'current'], [n(f.polished?.ct), 'polished'], [n(f.initial_ct), 'initial']];
  const hit = pairs.find(([v]) => v != null);
  return hit ? { ct: hit[0]!, from: hit[1] } : null;
}
/** "Last polished 12 Jan 2027 · 18.20 ct"; a reading of several pieces together is said as that, never as this one's */
export function polishedText(p: Polished | null | undefined): string {
  if (!p?.at) return 'Not polished yet';
  const ct = n(p.ct) != null ? ` · ${n(p.ct)!.toFixed(2)} ct` : n(p.group_ct) != null ? ` · ${n(p.group_ct)!.toFixed(2)} ct for ${p.pcs} pcs weighed together` : '';
  return `Last polished ${day(p.at)}${ct}`;
}
/** how long a piece has been on hold */
export function holdAge(since: string | null | undefined, now = Date.now()): string {
  if (!since) return ''; const h = Math.floor((now - new Date(since).getTime()) / 3600000);
  return h < 0 ? '' : h < 1 ? 'just now' : h < 24 ? `${h} h` : `${Math.floor(h / 24)} d`;
}
