'use client';
// "Ledger (IN / OUT)" of an open box (owner 28-12-2026): who put what in and took what out, when and why. Read from the server each time.
import { useEffect, useState } from 'react';
import { PeCode } from '@/components/PeCode';
import { Button, Empty, List, Pill } from '@/components/ui';
import { ACTION_WORD, KIND_NAME, type LedgerRow, ledgerWhen } from '@/lib/boxLedger';
import { loadPeNames, peShown, usePeNames } from '@/lib/peNames';
import { supabase } from '@/lib/supabase';

const PAGE = 100;
export default function BoxLedger({ boxId, title }: { boxId: string; title: string }) {
  const [rows, setRows] = useState<LedgerRow[] | null>(null); const [err, setErr] = useState(''); const [max, setMax] = useState(PAGE);
  useEffect(() => { let live = true;
    void supabase().rpc('box_ledger_list', { p_box: boxId, p_limit: 5000 }).then(({ data, error }) => { if (!live) return; if (error) setErr('Could not read the ledger. Check the internet and try again.'); else setRows((data ?? []) as LedgerRow[]); });
    return () => { live = false; }; }, [boxId]);
  usePeNames((rows ?? []).slice(0, max).map((r) => r.code ?? ''));
  const excel = async () => {
    if (typeof window === 'undefined' || !rows) return;   // phone / computer only: kept out of the server bundle
    const x = await import('@/lib/boxExport'); await loadPeNames(rows.map((r) => r.code ?? ''));
    x.download(x.fileName(`Ledger ${title}`), x.ledgerWorkbook(title, rows, (no) => peShown(no).code));
  };
  if (err) return <p role="alert" className="text-sm text-amber-800">{err}</p>;
  if (!rows) return <p className="text-sm text-slate-600">Loading…</p>;
  return <section aria-label="Ledger" className="space-y-3">
    {!rows.length ? <Empty>Nothing has gone in or out of this box since the ledger started.</Empty> : <>
      <Button kind="secondary" full onClick={() => void excel()}>Export Ledger (.xlsx)</Button>
      <List>{rows.slice(0, max).map((r) => (
        <li key={r.id} className="space-y-1 px-4 py-3" data-ledger={r.way}>
          <div className="flex items-center justify-between gap-2"><span className="text-xs tabular-nums text-slate-600">{ledgerWhen(r.at)}</span><Pill tone={r.way === 'IN' ? 'green' : r.way === 'OUT' ? 'amber' : 'neutral'}>{r.way}</Pill></div>
          <p>{r.code ? <PeCode no={r.code} /> : KIND_NAME[r.lot_kind]}</p>
          <p className="text-sm text-slate-700">{[ACTION_WORD[r.action] ?? r.action, `${r.pcs} pcs`, r.ct != null && `${Number(r.ct).toFixed(2)} ct`, r.by_name ?? 'System'].filter(Boolean).join(' · ')}</p>
          {(r.from_name || r.to_name) && r.from_name !== r.to_name && <p className="text-xs text-slate-600">{r.from_name ?? 'No box'} → {r.to_name ?? 'No box'}</p>}
          {r.reason && <p className="text-sm text-slate-800">Reason: {r.reason}</p>}
        </li>))}</List>
      {rows.length > max && <Button kind="ghost" full onClick={() => setMax(max + PAGE)}>Show more · {rows.length - max}</Button>}</>}
  </section>;
}
