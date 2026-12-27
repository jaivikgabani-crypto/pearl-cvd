// Universal scan (owner 19-12-2026, 0132 scan_lookup): a scanned label opens the exact screen for the signed-in role.
// A handover waiting for MY accept wins (→ the Accept with PIN card); the owner always lands on read-only views.
import type { PeInfo } from './peCode';
/** 'choose' (0158): a Pearl Exim code that several pieces share (plates of one block, two batches of one name): `options`, the person picks one */
export interface ScanHit { type: 'seed' | 'block' | 'chocolate' | 'batch' | 'machine' | 'packet' | 'choose'; options?: PeInfo[]; id: string; no: string; code?: string; batch_id?: string;
  handover_id?: string; laser_job_id?: string; polish_job_id?: string }

/** a start label names its batch too: the machine page gets it, so Start cycle there has it picked */
export const withBatch = (to: string, batch: string | null) => (batch && to.startsWith('/machine?') ? `${to}&batch=${encodeURIComponent(batch)}` : to);

export function scanRoute(hit: ScanHit, role: string | null | undefined, owner: boolean): string {
  if (hit.handover_id) return `/receive?h=${hit.handover_id}`;
  if (hit.type === 'machine') return `/machine?code=${encodeURIComponent(hit.code ?? hit.no)}`;   // the machine page picks the owner view itself
  if (hit.type === 'packet') return `/${/^PKT/i.test(hit.no) ? 'packet?id' : 'boxes?box'}=${hit.id}`;
  if (!owner) {
    if (hit.laser_job_id && (role === 'laser' || role === 'admin' || role === 'supervisor')) return `/laser?job=${hit.laser_job_id}`;
    if (hit.polish_job_id && (role === 'polish' || role === 'admin' || role === 'supervisor')) return `/polish?job=${hit.polish_job_id}`;
  }
  if (hit.type === 'batch') return `/batch?id=${hit.id}`;
  return `/piece?q=${encodeURIComponent(hit.no)}`;
}
/** a storage box or packet label: BOX-3, PKT-43, PKT-41-C, or the long PEARLBOX|<id>|PKT-43 of before 27-12-2026 → its page; null = something else */
export function boxCode(raw: string): string | null {
  const t = raw.trim(); const long = t.match(/^PEARLBOX[^A-Za-z0-9]+([0-9a-f-]{36})(?:[^A-Za-z0-9]+(BOX|PKT))?/i); const no = t.match(/^(BOX|PKT)[^A-Za-z0-9]?(\d{1,6}(?:-[A-Z]{1,2})?)$/i);
  if (long) return `${long[2]?.toUpperCase() === 'PKT' ? '/packet?id=' : '/boxes?box='}${long[1].toLowerCase()}`;
  return no ? `${no[1].toUpperCase() === 'PKT' ? '/packet' : '/boxes'}?no=${no[1].toUpperCase()}-${no[2].toUpperCase()}` : null;
}
