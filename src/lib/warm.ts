'use client';
// Nearby tabs made ready while the phone is idle (owner 22-12-2026), so the first tap on them draws at once too. Runs once after a person
// signs in or opens the app, one tab after the other, only for what they may open, and asks the server only for a board nobody has read
// yet. No timer and no repeat: an untouched phone still lets the database sleep (poll in shared.ts).
import { warmAnswer } from './answer';
import { memLoad } from './db';
import { floorNow, warmFloor } from './floor';
import { warmLaser } from './laser';
import { warmPolish } from './polish';
import { warmRuns } from './runData';
import { supabase } from './supabase';
import { warmGalleries } from './thumbs';
import { refreshDefectTypes } from './useDefectTypes';
import { refreshObsChips } from './useObsChips';
import { boxBoard } from '@/lib/boxBoard';

/** the plain first list of a Stock tab, as src/app/stock/page.tsx asks for it */
const FIRST = (type: string) => ({ p_type: type, p_q: '', p_status: 'available', p_band: null, p_limit: 100, p_offset: 0,
  p_f: { wmin: null, wmax: null, lmin: null, lmax: null, dmin: null, dmax: null, hmin: null, hmax: null, color: null, moly_type: null } });
/** every machine page ready before it is tapped: the run stories in one read, and the photo strips of the machines with a batch on */
export async function warmMachines(): Promise<void> {
  await warmRuns();
  await warmGalleries('batch', (floorNow()?.machines ?? []).filter((m) => m.cycle).map((m) => m.batch?.id).filter((x): x is string => !!x));
}

export function warmTabs(can: (perm: string) => boolean): () => void {
  let stop = false;
  const steps: [string, () => Promise<unknown>][] = [
    ['machines.view', warmFloor], ['machines.view', refreshObsChips], ['machines.view', refreshDefectTypes], ['laser.view', warmLaser], ['polish.work', warmPolish],
    // asked from the server only when this phone has no copy yet; the other dashboard periods from saved copies only
    ['stock.view', () => warmAnswer('boxes', boxBoard)],
    ['stock.view', () => Promise.all([warmAnswer('stock_first:seed', () => supabase().rpc('stock_search_f', FIRST('seed'))), warmAnswer('stock_sum', () => supabase().rpc('stock_summary')), memLoad('stock_first:block'), memLoad('stock_first:chocolate')])],
    ['reports.view', () => Promise.all([...['7', '90'].map((d) => memLoad(`dash_${d}`)), warmAnswer('dash_30', () => supabase().rpc('dashboard', { p_days: 30 }))])],
    ['machines.view', warmMachines],   // last: the pictures take the longest
  ];
  const run = async () => { for (const [perm, go] of steps) { if (stop || document.hidden) return; if (can(perm)) await go().catch(() => {}); } };
  const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  // 1.5 s: the open screen's own requests go first (iPhone has no requestIdleCallback)
  const t = setTimeout(() => { if (w.requestIdleCallback) w.requestIdleCallback(() => void run(), { timeout: 3000 }); else void run(); }, 1500);
  return () => { stop = true; clearTimeout(t); };
}
