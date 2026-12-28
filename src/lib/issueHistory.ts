// One row of the issue and receive history (owner 27-12-2026, server issue_history 0179), and how it is said.
import type { LineStep, PacketBrief } from './packetCard';
import { LAB, place, type Route, VAULT } from './route';
import { aimText } from './seedHeight';

export type HistoryFilter = 'all' | 'laser' | 'polish' | 'transfer' | 'owner' | 'old';
export interface HistoryRow { id: string; kind: 'laser' | 'polish' | 'laser_return' | 'polish_return' | 'vault' | 'transfer' | 'owner' | 'old'; gate?: 'polish'; at: string; ref_no?: string; from?: string; to?: string; from_place?: string; status?: string; done_by?: string; done_at?: string; reason?: string;
  job_id?: string; what?: string; target_um?: number; /** 0183 */ sr_target_um?: number; slices_per?: number; job_status?: string; back_at?: string; laser_by?: string; outside?: boolean; /** 0187: joined into this polish job */ joined?: string; joined_id?: string; pcs?: number; ct?: number; ct_in?: number; held?: number; batch_no?: string;
  packets?: (Pick<PacketBrief, 'id' | 'no' | 'pcs' | 'ct' | 'about'> & { holds?: PacketBrief['holds']; parent?: string | null; line?: LineStep[][]; /** saved before 0179: the packet the pieces are in now */ now?: boolean })[]; lines?: { no: string; type?: string; weight?: number }[] }
export interface HistoryPage { rows: HistoryRow[]; more: boolean; next: { at: string; id: string } | null }

/** two lists, never mixed (owner 27-12-2026, 0183). The server's `p_dir` is the Lab Office's view: 'out' = issued, 'in' = came back */
export type HistoryDir = 'out' | 'in';
export const DIRS: [HistoryDir, string][] = [['out', 'Issues'], ['in', 'Receives']];
/** whose Issues and Receives: each department reads its own (what it sent out, what came to it) */
export type HistorySide = 'lab' | 'laser' | 'polish';
export const historySide = (role: string | null | undefined, only?: 'laser' | 'polish'): HistorySide => only ?? (role === 'laser' || role === 'polish' ? role : 'lab');
/** what to ask the server for under a tab: for a station, what the Lab issued is what it received */
export const serverDir = (side: HistorySide, tab: HistoryDir): HistoryDir => (side === 'lab' ? tab : tab === 'out' ? 'in' : 'out');
/** an outside party's job never comes to the laser department */
export const sideKeeps = (side: HistorySide, r: HistoryRow) => !(side === 'laser' && r.outside);
/** what a person may filter by in a tab: owner and old Kodllin slips only for who reads the reports, a station person has the own station. Transfers, owner and old slips are issues */
export function historyFilters(role: string | null | undefined, full: boolean, dir: HistoryDir): [HistoryFilter, string][] {
  const sup = full || role === 'admin' || role === 'supervisor';
  return [['all', 'All'], ...(sup || role === 'laser' ? [['laser', 'Laser']] : []), ...(sup || role === 'polish' ? [['polish', 'Polish']] : []), ...(dir === 'out' ? [['transfer', 'Dept transfers'], ...(full ? [['owner', 'Issued to owner'], ['old', 'Old Kodllin']] : [])] : [])] as [HistoryFilter, string][];
}
type Tone = 'sky' | 'green' | 'violet' | 'amber' | 'grey';
export function KIND_TAG(r: HistoryRow, side: HistorySide = 'lab'): [string, Tone] {
  const at = side === 'laser' ? ['laser', 'transfer'] : side === 'polish' ? ['polish', 'transfer'] : [];
  if (at.includes(r.kind)) {   // came to the station
    const from = r.kind === 'polish' && r.laser_by ? 'Laser' : r.kind === 'transfer' ? r.from_place ?? 'Lab Office' : 'Lab Office';
    const said = r.status === 'pending_receipt' ? 'Coming from' : r.status === 'rejected' || r.status === 'cancelled' || r.job_status === 'cancelled' ? 'Sent by' : 'Received from';
    return [`${said} ${from}`, side === 'polish' ? 'violet' : 'sky'];
  }
  if (side === 'laser' && (r.kind === 'laser_return' || r.kind === 'vault')) return [r.gate ? 'Sent to Polish' : 'Sent to Lab Office Vault', 'green'];
  if (side === 'polish' && r.kind === 'polish_return') return ['Sent to Lab Office Vault', 'green'];
  if (r.gate) return ['Laser → Polish', 'violet'];
  return ({ laser: ['Issued to laser', 'sky'], polish: ['Issued to polish', 'violet'], laser_return: ['Back from laser', 'green'], polish_return: ['Back from polish', 'green'], vault: ['To Lab Office Vault', 'sky'], transfer: ['Dept transfer', 'sky'], owner: ['Issued to owner', 'amber'], old: [`Kodllin · ${r.what ?? 'old slip'}`, 'grey'] } as const)[r.kind] as [string, Tone];
}
/** "32 pcs · 41.20 ct" ; back from polish: "15 pcs · 20.10 → 19.40 ct" */
export const rowSaid = (r: HistoryRow) => [r.pcs != null ? `${r.pcs} ${r.pcs === 1 ? 'pc' : 'pcs'}` : null, r.ct != null ? `${r.ct_in != null ? `${Number(r.ct_in).toFixed(2)} → ` : ''}${Number(r.ct).toFixed(2)} ct` : null, r.held ? `${r.held} held` : null].filter(Boolean).join(' · ');
export function rowRoute(r: HistoryRow): Route {
  const work = [r.what?.split(' + ').join(' + '), aimText(r.what?.split(' + '), r.target_um, r.slices_per, r.sr_target_um)].filter(Boolean).join(' · ');
  switch (r.kind) {
    case 'laser': return { from: place(LAB, r.from), to: place(r.outside ? 'Outside laser' : 'Laser', r.to), purpose: work || 'Laser work' };
    case 'polish': return { from: r.laser_by ? place('Laser', r.laser_by) : place(LAB, r.from), to: place('Polish', r.to), purpose: r.what ? `Polish, ${r.what.toLowerCase()}` : 'Polish' };
    case 'laser_return': return { from: place('Laser', r.from), to: r.gate ? 'Polish' : place(LAB, r.to), purpose: r.gate ? 'Approval' : 'Back in stock' };
    case 'polish_return': return { from: place('Polish', r.from), to: place(VAULT, r.to), purpose: 'Check and store after polish' };
    case 'vault': return { from: place('Laser', r.from), to: place(VAULT, r.to), purpose: 'Keep unused stock' };
    case 'transfer': return { from: place(r.from_place ?? LAB, r.from), to: r.to || '—', purpose: 'Department transfer' };
    case 'owner': return { from: place('Final', r.from), to: r.to || 'Owner', purpose: 'Final issue' };
    default: return { from: r.from ?? LAB, to: r.to ?? '—', purpose: r.what ?? 'Old slip' };
  }
}
/** the slip itself, to print or open again */
export const rowSlip = (r: HistoryRow, back: string): { href: string; label: string } | null => (r.kind === 'laser' || r.kind === 'polish' || r.kind === 'transfer' ? { href: `/challan?type=${r.kind}&ids=${r.joined_id ?? r.id}&back=${back}`, label: 'Challan' } : r.kind === 'owner' ? { href: `/issue?id=${r.id}`, label: 'Open' } : null);
/** how it ended: who signed, or whom it waits for */
export function rowDone(r: HistoryRow): { text: string; wait?: boolean; bad?: boolean } | null {
  if (r.status === 'cancelled' || r.job_status === 'cancelled') return { text: `Cancelled${r.reason ? `: ${r.reason}` : ''}`, bad: true };
  if (r.kind === 'old') return r.status ? { text: r.status === 'Completed' ? 'Came back' : r.status === 'In Process' ? 'Not received in Kodllin' : r.status } : null;
  if (r.status === 'rejected') return { text: `Turned back by ${r.done_by ?? r.to ?? '?'}${r.reason ? `: ${r.reason}` : ''}`, bad: true };
  if (r.status === 'pending_receipt') return { text: `Waits for ${r.kind === 'laser' ? 'the laser' : r.to ?? 'the receiver'}`, wait: true };
  if (r.status === 'accepted') return { text: `${r.gate ? 'Approved' : 'Accepted'} by ${r.done_by ?? '—'}${r.done_by && r.to && r.kind !== 'laser' && r.done_by !== r.to && !r.to.includes('·') ? ` for ${r.to}` : ''}${r.joined ? ` · joined ${r.joined}` : ''}` };   // joined: a later lot of the same laser job went into the open polish job (0187)
  return null;
}
