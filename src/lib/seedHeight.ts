// Heights of the mother seed (owner 25-12-2026). The laser sets its machine in µm, the floor writes mm: both are shown everywhere, either may be typed.
//  · target height of Seed Remove (SR): what is to be left of the seed, laser_jobs / cycles.sr_target_um
//  · seed start (C1): the average starting height of cycle 1, through linked Kodllin batches and paper sheets (server seed_starts, 0175)
import { aimsOf, doing, type Procs, SEED_REMOVE, SLICE } from './laserRules';
/** what the server takes, in µm (0175 sr_um) */
export const SR_MIN = 50, SR_MAX = 5000;
export { SEED_REMOVE };

/** "500", "500 µm", "0.5", "0,50 mm" → 500. Without a unit up to 10 is mm, more is µm. null = nothing usable typed */
export function parseTarget(text: string | null | undefined, max = SR_MAX): number | null {
  const m = (text ?? '').trim().toLowerCase().replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*(mm|µm|μm|um|mic|micron|microns)?$/); if (!m) return null;
  const v = Number(m[1]); const um = Math.round(m[2] === 'mm' || (!m[2] && v <= 10) ? v * 1000 : v);
  return um >= SR_MIN && um <= max ? um : null;
}
/** 500 → "0.50 mm", 1125 → "1.125 mm" */
export const umToMm = (um: number) => `${(um / 1000).toFixed(um % 10 ? 3 : 2)} mm`;
/** "500 µm (0.50 mm)" */
export const targetText = (um: number) => `${um} µm (${umToMm(um)})`;
/** on a label and a job card: "SR 500 µm" */
export const srText = (um: number | null | undefined) => (um ? `SR ${um} µm` : null);

/** facing of whole blocks goes higher than a seed or a slice */
export const FACE_MAX = 20_000; export const faceMax = (p: Procs) => (doing(p, SLICE) ? SR_MAX : FACE_MAX);
/** on a job card and a route: "SR 500 µm" · "4 slices of 700 µm" · "To 4500 µm" · "To 4500 µm · SR 500 µm". `sr`: the seed's own target, when the job has two */
export function aimText(p: Procs, um: number | null | undefined, slices?: number | null, sr?: number | null): string | null {
  const a = aimsOf({ processes: p, target_um: um, sr_target_um: sr, slices_per: slices }); const { face } = a;
  const first = doing(p, SLICE) ? (a.slices ? `${a.slices} slice${a.slices === 1 ? '' : 's'}${face ? ` of ${face} µm` : ' per block'}` : face ? `Slices of ${face} µm` : null) : face ? `To ${face} µm` : null;
  return [first, srText(a.seed)].filter(Boolean).join(' · ') || null;
}

export interface SeedStart { mm: number; um: number; /** averaged over so many first cycles */ batches?: number; sheet?: boolean }
/** "0.70 mm · 700 µm" · "C1 not linked" */
export const seedStartText = (s: SeedStart | null | undefined) => (s ? `${umToMm(s.um)} · ${s.um} µm` : 'C1 not linked');
