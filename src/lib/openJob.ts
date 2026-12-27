// The open laser or polish job that holds a chocolate, piece, packet or batch (owner 25-12-2026, server open_job 0175): what a scan shows instead of
// "not available". Null = at neither.
import { mayAct } from './desk';
import { srText } from './seedHeight';
import { supabase } from './supabase';

export interface OpenJob { dept: 'laser' | 'polish'; id: string; job_no?: string | null; issued_at: string; by?: string | null; to?: string | null; outside?: boolean; processes?: string[] | null; sr_target_um?: number | null; /** 0179 */ target_um?: number | null; slices_per?: number | null;
  notes?: string | null; machines?: { code: string; name: string }[] | null; pcs?: number | null; ct?: number | null; side?: 'growth' | 'seed' | 'both' | null; accepted?: { by?: string | null; at?: string | null } | null }
export async function fetchOpenJob(type: 'packet' | 'piece' | 'batch', id: string): Promise<OpenJob | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  const { data, error } = await supabase().rpc('open_job', { p_type: type, p_id: id }); return error ? null : (data as OpenJob | null) ?? null;
}
/** "Separate + Seed Remove · SR 500 µm" */
export const workText = (processes: string[] | null | undefined, sr?: number | null, or = 'Laser work') => [processes?.length ? processes.join(' + ') : or, srText(sr)].filter(Boolean).join(' · ');
/** the station a person may open: a laser person only the laser, a polish person only polish; the lab opens the laser page, polish for who works there */
export function mayOpenJob(j: Pick<OpenJob, 'dept'>, role: string | null | undefined, can: (k: string) => boolean): boolean {
  return j.dept === 'laser' ? role !== 'polish' && can('laser.view') : role !== 'laser' && can('polish.work');
}
/** an Admin (never the owner) corrects an open job in place */
export const mayEditJob = (role: string | null | undefined, owner: boolean) => role === 'admin' && mayAct(role, owner, 'laser.supervise');
