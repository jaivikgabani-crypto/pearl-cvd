// The IN / OUT ledger of one box (0190 box_ledger_list): every movement, newest first. Written by the server only.
export type LedgerRow = { id: number; at: string; action: string; way: 'IN' | 'OUT' | 'MOVE'; lot_kind: 'chocolate' | 'block' | 'seed' | 'packet'; lot_id: string; code: string | null; pcs: number; ct: number | null;
  by_name: string | null; reason: string | null; from_name: string | null; to_name: string | null };
export const ACTION_WORD: Record<string, string> = { IN: 'Put in', OUT: 'Out', MOVE: 'Moved', CONFIRM: 'Confirmed in box', ISSUE_LASER: 'Issued to laser', ISSUE_POLISH: 'Issued to polish', RETURN_VAULT: 'Back in the vault',
  LOAD_BATCH: 'Into a batch', FINAL_ISSUE: 'Final issue', TAKE_OUT: 'Taken out' };
export const KIND_NAME = { chocolate: 'Chocolate', block: 'Block', seed: 'Seed', packet: 'Packet' } as const;
export const ledgerWhen = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
/** "Last checked: 28 Dec · Name · 0 mismatches" */
export function lastCheckText(c: { at: string; by: string | null; missing: number; unexpected: number }) {
  const n = c.missing + c.unexpected; const day = new Date(c.at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
  return { text: `Last checked: ${day} · ${c.by ?? '—'} · ${n} mismatch${n === 1 ? '' : 'es'}`, tone: n === 0 ? 'text-slate-600' : c.missing ? 'font-semibold text-red-700' : 'font-semibold text-amber-800' };
}
