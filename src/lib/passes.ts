// Laser and polish passes (owner 24-12-2026, 0173): how much ct and height came off, whether that fits together, which pass it was, why a lot goes
// again, and what comes next once the Lab has it back. Rules only, no screen code; the server's list is lot_passes().
import type { Batch, RouteStep } from './floor';

export type Dept = 'laser' | 'polish';
/** one lot the laser or polish sent back (a job that came back in parts has several), or what is still out (`still`) */
export interface Pass { dept: Dept; id: string; /** the job the part belongs to */ root: string; send?: string; no: string | null; batch_id?: string; batch_no?: string | null; cycle?: number; work: string; by?: string; outside?: boolean; on?: string[];
  out: string; start?: string; back?: string; still?: boolean; /** accepted by the Lab (or by polish) */ seen?: string; part?: boolean; pcs?: number; held?: number; /** ct in and out */ wi?: number; wo?: number;
  /** average height before and after of `hn` pieces */ hb?: number; ha?: number; hn?: number; rework?: { no?: string; why: string } }

export interface Loss { /** ct off, and as % of what went in */ ct: number; pct: number; /** mm off, and as % of the height before */ mm: number | null; hPct: number | null; /** said to the person, never a stop */ warn: string | null }
/** what a process takes off besides the height (edges, poly rim, cuts), in % points. First guess of 24-12-2026: change the numbers here */
export const ALLOW = { polish: 3, laser: 5, 'Separate': 10, 'Side DLC': 10, 'Slice': 10, 'Seed Remove': 5 } as const;
export const TOO_MUCH = { laser: 50, polish: 15 } as const;

export const worksOf = (work: string | string[] | null | undefined) => (Array.isArray(work) ? work : (work ?? '').split(' + ')).map((x) => x.trim()).filter(Boolean);
/** ct and height that came off, and whether the two fit. null when the ct before or after is not known */
export function lossOf(x: { dept: Dept; work?: string | string[] | null; wi?: number | null; wo?: number | null; hb?: number | null; ha?: number | null; pcs?: number | null }): Loss | null {
  const wi = Number(x.wi), wo = Number(x.wo); if (!(wi > 0) || !(wo > 0)) return null;
  const hb = Number(x.hb), ha = Number(x.ha); const known = hb > 0 && ha > 0;
  const ct = wi - wo, pct = (ct * 100) / wi; const mm = known ? hb - ha : null, hPct = known ? ((hb - ha) * 100) / hb : null;
  const extra = x.dept === 'polish' ? 0 : worksOf(x.work).reduce((a, w) => a + (ALLOW[w as keyof typeof ALLOW] ?? 0), 0); const free = ALLOW[x.dept] + extra;
  const say = (() => {
    if (ct < -0.00005) return `${wo.toFixed(2)} ct is ${(-ct).toFixed(2)} ct more than the ${wi.toFixed(2)} ct that went in. Check the scale and the pieces.`;
    const over = pct - (hPct ?? 0) - free;
    if (pct > TOO_MUCH[x.dept] || (hPct != null && over > 0)) {
      const each = x.pcs && x.pcs > 1 ? wi / x.pcs : 0; const lost = ct - ((hPct ?? 0) * wi) / 100; const n = each ? Math.round(lost / each) : 0;
      return `${pct.toFixed(1)} % of the ct is gone${hPct != null ? `, but the height went down only ${hPct.toFixed(1)} %` : ''}.${n >= 1 && Math.abs(lost - n * each) < 0.35 * each ? ` That is about the ct of ${n} ${n === 1 ? 'piece' : 'pieces'}: count them.` : ' Count the pieces and weigh again.'}`;
    }
    if (hPct != null && hPct - pct > (x.dept === 'polish' ? 4 : 10)) return `The height went down ${hPct.toFixed(1)} %, but the ct only ${pct.toFixed(1)} %. Check the heights and the scale.`;
    return null;
  })();
  return { ct, pct, mm, hPct, warn: say };
}
/** "4.60 ct (5.1 %)" · "0.09 mm (3.6 %)" */
export const ctOff = (l: Loss) => `${l.ct.toFixed(2)} ct (${l.pct.toFixed(1)} %)`;
export const mmOff = (l: Loss) => (l.mm == null ? null : `${l.mm.toFixed(3)} mm (${l.hPct!.toFixed(1)} %)`);

/** ct that belongs to some pieces of a lot weighed together: their own ct when each has one, else their share by height, else by count (as polish_split in 0173) */
export function shareOf(total: number | null | undefined, all: { weight?: number | null; before?: number | null }[], some: { weight?: number | null; before?: number | null }[]): number | null {
  if (!some.length) return null; if (some.length === all.length && total != null) return Number(total);
  if (some.every((x) => x.weight != null)) return some.reduce((a, x) => a + Number(x.weight), 0);
  if (total == null) return null; const h = (l: typeof all) => l.reduce((a, x) => a + Number(x.before), 0);
  return all.every((x) => Number(x.before) > 0) ? (Number(total) * h(some)) / h(all) : (Number(total) * some.length) / all.length;
}

/** "Laser 1", "Polish 1 · part 2", "Polish 2": the passes numbered per department, the parts of one job under one number */
export function numbered(list: Pass[]): (Pass & { label: string; nth: number })[] {
  const roots: Record<Dept, string[]> = { laser: [], polish: [] }; const seen: Record<string, number> = {};
  for (const p of [...list].sort((a, b) => a.out.localeCompare(b.out))) if (!roots[p.dept].includes(p.root)) roots[p.dept].push(p.root);
  const many = (r: string) => list.filter((x) => x.root === r).length > 1;
  return list.map((p) => { const nth = roots[p.dept].indexOf(p.root) + 1; seen[p.root] = (seen[p.root] ?? 0) + 1;
    return { ...p, nth, label: `${p.dept === 'laser' ? 'Laser' : 'Polish'} ${nth}${many(p.root) ? ` · part ${seen[p.root]}` : ''}` }; });
}
export const hoursOf = (p: Pass, now = Date.now()) => { const h = ((p.back ? Date.parse(p.back) : now) - Date.parse(p.start ?? p.out)) / 3_600_000; return h > 0 ? h : null; };

/** why a lot goes again: the usual answers, one tap */
export const WHY: Record<Dept, string[]> = { polish: ['Scratches left', 'Dull spots', 'Height not even', 'Not flat', 'Other side now'], laser: ['Height not even', 'Not flat', 'Sides not clean', 'Cut not complete', 'Seed left on it'] };
/** the pass that would be repeated: polished since the last cycle, or the same laser process already done. null = the first time */
export function repeats(steps: RouteStep[] | undefined, dept: Dept, procs: string[] = []): { no: string | null; what: string } | null {
  const back = (steps ?? []).filter((s) => s.dept === dept && s.back_at && (dept === 'polish' || procs.some((p) => s.what.split(' · ')[0].split(', ').includes(p))));
  const l = back.sort((a, b) => String(a.back_at).localeCompare(String(b.back_at))).pop(); return l ? { no: l.job_no ?? null, what: l.what } : null;
}

/** ageing of what waits (owner 24-12-2026): under a day, then red after three */
export const AGES = [{ label: '< 1 day', h: 24 }, { label: '1–2 days', h: 48 }, { label: '2–3 days', h: 72 }, { label: '> 3 days', h: Infinity }] as const;
export const ageOf = (h: number | null) => (h == null ? 0 : AGES.findIndex((a) => h < a.h));
export const ages = (hs: (number | null)[]) => AGES.map((_, k) => hs.filter((h) => ageOf(h) === k).length);

export interface Step { label: string; href: string; why?: string }
/** what the Lab can do with a lot it just took back: the usual step first. `may` = the rights of this person */
export function nextSteps(x: { kind: 'laser_return' | 'polish_return'; faced: boolean; whole: boolean; /** pieces of it still at laser or polish */ rest: number; acid: boolean; batch: Pick<Batch, 'id' | 'last_cycle'> | null; loose: boolean },
  may: (k: string) => boolean): { say: string; steps: Step[] } {
  const b = x.batch, out: Step[] = []; const add = (k: string, s: Step) => { if (may(k)) out.push(s); }; const choc = b?.last_cycle?.chocolate?.id;
  if (x.acid) return { say: 'Boil it in acid first, then it can go on.', steps: [] };
  if (x.rest > 0) return { say: `${x.rest} ${x.rest === 1 ? 'piece' : 'pieces'} still at ${x.kind === 'polish_return' ? 'polish' : 'the laser'}: the next step opens when all are back.`, steps: b ? [{ label: 'Open the batch', href: `/batch?id=${b.id}` }] : [] };
  if (x.kind === 'laser_return') {
    if (x.whole) { if (b && choc) add('laser.issue', { label: 'Send to laser to separate', href: `/laser?issue=${choc}` }); if (b) add('floor.start_cycle', { label: 'Start the next cycle', href: `/batch?id=${b.id}` }); return { say: 'It is still one chocolate.', steps: out }; }
    if (b) {
      if (x.faced) add('polish.work', { label: 'Send to polish', href: `/polish?batch=${b.id}` });
      add('laser.issue', { label: x.faced ? 'Back to the laser' : 'Send to laser for facing', href: `/laser?pieces=${b.id}` });
      add('floor.start_cycle', { label: 'Start the next cycle', href: `/batch?id=${b.id}` });
      return { say: x.faced ? 'Faced: polish is the usual next step.' : 'Not faced: only faced pieces can go to polish.', steps: out };
    }
    if (x.faced) add('polish.work', { label: 'Send to polish', href: '/polish?issue=1' }); add('floor.load_batch', { label: 'Make a batch', href: '/batches?make=1' });
    return { say: 'These pieces are in stock now.', steps: out };
  }
  if (b) { add('floor.start_cycle', { label: 'Start the next cycle', href: `/batch?id=${b.id}` }); add('polish.work', { label: 'Polish again', href: `/polish?batch=${b.id}` }); add('laser.issue', { label: 'Back to the laser', href: `/laser?pieces=${b.id}` }); return { say: 'Polished and boiled.', steps: out }; }
  add('floor.load_batch', { label: 'Make a batch', href: '/batches?make=1' }); add('polish.work', { label: 'Polish again', href: '/polish?issue=1' });
  return { say: 'These pieces are in stock now.', steps: out };
}
