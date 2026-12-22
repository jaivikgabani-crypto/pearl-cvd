'use client';
// Nearby tabs made ready while the phone is idle (owner 22-12-2026), so the first tap on them draws at once too. Runs once after a person
// signs in or opens the app, one tab after the other, only for what they may open, and asks the server only for a board nobody has read
// yet. No timer and no repeat: an untouched phone still lets the database sleep (poll in shared.ts).
import { memLoad } from './db';
import { warmFloor } from './floor';
import { warmLaser } from './laser';
import { warmPolish } from './polish';

export function warmTabs(can: (perm: string) => boolean): () => void {
  let stop = false;
  const steps: [string, () => Promise<unknown>][] = [
    ['machines.view', warmFloor], ['laser.view', warmLaser], ['polish.work', warmPolish],
    ['stock.view', () => memLoad('boxes')], ['reports.view', () => Promise.all(['7', '30', '90'].map((d) => memLoad(`dash_${d}`)))],   // saved copies only
  ];
  const run = async () => { for (const [perm, go] of steps) { if (stop || document.hidden) return; if (can(perm)) await go().catch(() => {}); } };
  const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  // 1.5 s: the open screen's own requests go first (iPhone has no requestIdleCallback)
  const t = setTimeout(() => { if (w.requestIdleCallback) w.requestIdleCallback(() => void run(), { timeout: 3000 }); else void run(); }, 1500);
  return () => { stop = true; clearTimeout(t); };
}
