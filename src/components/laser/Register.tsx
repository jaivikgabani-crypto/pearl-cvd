'use client';
import { PeCode } from '@/components/PeCode';
import { useEffect, useState } from 'react';
import { useKept } from '@/lib/keep';
import { useSession } from '@/lib/session';
import { useAnswer } from '@/lib/answer';
import { supabase } from '@/lib/supabase';
import { printDoc } from '@/lib/print';
import RouteLine from '@/components/RouteLine';
import { LAB, place } from '@/lib/route';
import { BatchNames, Loading } from '@/components/ui';
import { OUTSIDE_EDGE, OutsideBadge, WhoChips, whoKeeps, type Who } from '@/components/laser/Outside';

/* eslint-disable @typescript-eslint/no-explicit-any -- laser_register report rows */
const dt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit', hour: 'numeric', minute: '2-digit', hour12: true }) : '');

/** Lab ↔ Laser register (owner 02-12-2026): the same columns as the book, filled from the PIN signatures. */
export default function Register() {
  const { online } = useSession(); const [days, setDays] = useKept('laser.register.days', 7);
  const [who, setWho] = useKept<Who>('laser.register.who', 'all');
  const { data: rows, err } = useAnswer<any[]>(online ? `laser_register:${days}` : null, () => supabase().rpc('laser_register', { p_days: days }), days <= 7);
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
              <div className="font-semibold">{lots.map((l, k) => <span key={k}>{k > 0 && ', '}<PeCode no={l.lot ?? l.piece_no} />{l.lot && l.lot_pcs ? ` · ${l.lot_pcs} pcs` : ''}</span>)}</div>
              <div className="flex items-baseline justify-between gap-2"><span className="text-slate-600">{proc}{j.outside && <span className="ml-2 align-middle"><OutsideBadge party={j.laser_in ?? j.to} /></span>}</span><span className="text-xs text-slate-500">{dt(j.issued_at)} · {j.job_no}</span></div>
              {(j.names ?? []).length > 0 && <div className="mt-0.5"><BatchNames names={j.names} fallback={null} /></div>}
              <div className="mt-1"><RouteLine r={{ from: place(LAB, j.lab_out), to: place(j.outside ? 'Outside laser' : 'Laser', j.laser_in ?? j.to), purpose: (j.processes ?? [proc]).join(' + ') }} />{!j.outside && j.machines?.length ? <span className="text-xs text-slate-500">on {j.machines.join(' + ')}</span> : null}</div>
              {back.length > 0 && <div className="mt-1"><RouteLine r={{ from: place(j.outside ? 'Outside laser' : 'Laser', back[back.length - 1].laser_out), to: place(LAB, back[back.length - 1].lab_in), purpose: 'Back in stock' }} /><span className="text-xs text-slate-500">{dt(back[back.length - 1].received_at)}</span></div>}
              {open > 0 && <div className={`mt-1 text-xs font-semibold ${j.status === 'cancelled' ? 'text-slate-500' : 'text-amber-700'}`}>{j.status === 'cancelled' ? 'Cancelled' : back.length ? `${back.length} of ${lots.length} back` : 'At laser'}</div>}
            </li>);
        })}</ul>)}
    </div>
  );
}
