'use client';
import { useEffect, useState } from 'react';
import { useKept } from '@/lib/keep';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { printDoc } from '@/lib/print';
import { BatchNames, Loading } from '@/components/ui';
import { OUTSIDE_EDGE, OutsideBadge, WhoChips, whoKeeps, type Who } from '@/components/laser/Outside';

/* eslint-disable @typescript-eslint/no-explicit-any -- laser_register report rows */
const dt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit', hour: 'numeric', minute: '2-digit', hour12: true }) : '');

/** Lab ↔ Laser register (owner 02-12-2026): the same columns as the book, filled from the PIN signatures. */
export default function Register() {
  const { online } = useSession(); const [days, setDays] = useKept('laser.register.days', 7); const [rows, setRows] = useState<any[] | null>(null); const [err, setErr] = useState<string | null>(null);
  const [who, setWho] = useKept<Who>('laser.register.who', 'all');
  useEffect(() => { if (!online) return; setRows(null); void supabase().rpc('laser_register', { p_days: days }).then(({ data, error }) => (error ? setErr(error.message) : setRows(data as any[]))); }, [days, online]);
  if (!online) return <p className="text-slate-600">The register needs internet.</p>;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <select className="h-11 rounded-xl border border-slate-300 bg-white px-3" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period">
          {[1, 7, 30, 90].map((d) => <option key={d} value={d}>{d === 1 ? 'Today' : `${d} days`}</option>)}</select>
        <button onClick={() => void printDoc({ name: 'Laser register', w: 210, h: 297, margin: 10 })} className="ml-auto h-11 rounded-xl border border-slate-300 bg-white px-4 font-medium">Print</button>
      </div>
      {err && <p className="text-red-600">{err}</p>}
      {!rows && !err && <Loading text="Loading…" inline />}
      {rows && rows.length === 0 && <p className="text-slate-500">Nothing issued in this period.</p>}
      {rows && rows.some((j) => j.outside) && <WhoChips value={who} onChange={setWho} />}
      {rows && rows.length > 0 && (
        <ul className="space-y-2">{rows.filter((j) => whoKeeps(who, j.outside)).map((j) => {
          const lots: any[] = j.lots ?? []; const back = lots.filter((l) => l.status === 'received'); const open = lots.length - back.length;
          const proc = (j.processes ?? [j.operation === 'pkt' ? 'Separate' : 'Facing']).join(', ');
          return (
            <li key={j.id} className={`rounded-2xl bg-white p-3 text-sm shadow-sm ${j.outside ? OUTSIDE_EDGE : ''}`}>
              <div className="flex items-baseline justify-between gap-2"><b>{proc}{j.outside && <span className="ml-2 align-middle"><OutsideBadge party={j.laser_in ?? j.to} /></span>}</b><span className="text-xs text-slate-500">{dt(j.issued_at)} · {j.job_no}</span></div>
              {(j.names ?? []).length > 0 && <div className="mt-0.5"><BatchNames names={j.names} fallback={null} /></div>}
              <div className="mt-0.5 font-semibold">{lots.map((l) => (l.lot ? `${l.lot}${l.lot_pcs ? ` (${l.lot_pcs} pcs)` : ''}` : l.piece_no)).join(', ')}</div>
              <div className="mt-1 text-slate-600">→ Laser: <b>{j.laser_in ?? j.to}</b>{j.lab_out ? ` · given by ${j.lab_out}` : ''}{!j.outside && j.machines?.length ? ` · on ${j.machines.join(' + ')}` : ''}</div>
              {back.length > 0 && <div className="text-slate-600">← Back: <b>{back[back.length - 1].lab_in ?? '—'}</b>{back[back.length - 1].laser_out ? ` · from ${back[back.length - 1].laser_out}` : ''} · {dt(back[back.length - 1].received_at)}</div>}
              {open > 0 && <div className={`mt-1 text-xs font-semibold ${j.status === 'cancelled' ? 'text-slate-500' : 'text-amber-700'}`}>{j.status === 'cancelled' ? 'Cancelled' : back.length ? `${back.length} of ${lots.length} back` : 'At laser'}</div>}
            </li>);
        })}</ul>)}
    </div>
  );
}
