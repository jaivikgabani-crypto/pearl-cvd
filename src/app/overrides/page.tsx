'use client';
// Admin override log (owner 19-12-2026): every locked time changed, blocked step skipped and backlog entry, with the admin's reason.
// Saved for good (the table cannot be changed); the owner and admins see it here.
import { useEffect, useState } from 'react';
import { Empty, Loading, Page } from '@/components/ui';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Row = { id: string; kind: string; field: string | null; old: unknown; new: unknown; reason: string; at: string; machine: string | null; cycle_no: number | null; run_no: string | null; by: string | null };
const when = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : v == null ? '—' : String(v));
const KIND: Record<string, string> = { start_at: 'Start time changed', shutdown_at: 'Shut-down time changed', skip_step: 'Step skipped', backlog: 'Backlog mode',
  polish_unfaced: 'Unfaced pieces to polish', handover_receipt: 'Receipt accepted for a missing receiver' };

export default function Overrides() {
  const { person, online } = useSession(); const [rows, setRows] = useState<Row[] | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (!online || !person) return; void supabase().rpc('admin_overrides_list', { p_limit: 300 }).then(({ data, error }) => (error ? setErr(error.message) : setRows((data ?? []) as Row[]))); }, [online, person]);
  return (
    <Page title="Admin overrides" sub="Reason, who and when · cannot be changed" back>
      {err && <p className="text-sm text-red-700">{err}</p>}
      {!rows && !err && <Loading text="Loading…" />}
      {rows?.length === 0 && <Empty>No overrides yet.</Empty>}
      {!!rows?.length && <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5">{rows.map((r) => (
        <li key={r.id} className="space-y-0.5 px-4 py-3 text-sm">
          <p className="font-semibold">{KIND[r.kind] ?? r.kind}{r.kind === 'skip_step' && r.field ? ` · ${r.field.replace(/_/g, ' ')}` : ''}{r.machine ? ` · ${r.machine}` : ''}{r.cycle_no ? ` C${r.cycle_no}` : ''}</p>
          {(r.kind === 'start_at' || r.kind === 'shutdown_at') && <p className="tabular-nums text-slate-700">{when(r.old)} → {when(r.new)}</p>}
          <p className="text-slate-800">“{r.reason}”</p>
          <p className="text-xs text-slate-600">{r.by ?? '—'} · {when(r.at)}{r.run_no ? ` · ${r.run_no}` : ''}</p></li>))}</ul>}
    </Page>);
}
