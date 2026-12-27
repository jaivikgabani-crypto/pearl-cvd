// Heights of the mother seed (owner 25-12-2026). The laser sets its machine in µm, the floor writes mm: both are shown everywhere, either may be typed.
//  · target height of Seed Remove (SR): what is to be left of the seed, laser_jobs / cycles.sr_target_um
//  · seed start (C1): the average starting height of cycle 1, through linked Kodllin batches and paper sheets (server seed_starts, 0175)
/** what the server takes, in µm (0175 sr_um) */
export const SR_MIN = 50, SR_MAX = 5000;
export const SEED_REMOVE = 'Seed Remove';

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

/** 0179: the height after the laser may be asked for these; facing of whole blocks goes higher than a seed */
export const AIMED = [SEED_REMOVE, 'Slice', 'Same Ht Facing']; export const aimed = (p: string[] | null | undefined) => AIMED.some((x) => !!p?.includes(x));
export const FACE_MAX = 20_000; export const aimMax = (p: string[]) => (p.includes(SEED_REMOVE) || p.includes('Slice') ? SR_MAX : FACE_MAX);
export const targetWord = (p: string[]) => (p.includes('Slice') ? 'Slice height' : p.includes(SEED_REMOVE) ? 'Seed height' : 'Height after facing');
/** on a job card and a route: "SR 500 µm" · "4 slices of 700 µm" · "to 4500 µm" */
export function aimText(p: string[] | null | undefined, um: number | null | undefined, slices?: number | null): string | null {
  if (p?.includes('Slice')) return slices ? `${slices} slice${slices === 1 ? '' : 's'}${um ? ` of ${um} µm` : ' per block'}` : um ? `Slices of ${um} µm` : null;
  return !um ? null : p?.includes(SEED_REMOVE) ? srText(um) : `To ${um} µm`;
}

export interface SeedStart { mm: number; um: number; /** averaged over so many first cycles */ batches?: number; sheet?: boolean }
/** "0.70 mm · 700 µm" · "C1 not linked" */
export const seedStartText = (s: SeedStart | null | undefined) => (s ? `${umToMm(s.um)} · ${s.um} µm` : 'C1 not linked');
