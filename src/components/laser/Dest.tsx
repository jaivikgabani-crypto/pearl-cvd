'use client';
// Where the lot goes after the laser (0157): Polish or the Lab Office Vault; the person there confirms with their own PIN.
import { useState } from 'react';
import { type Dest as To } from '@/lib/laserSend';
import { SIDES, type Side } from '@/lib/polish';
import type { Staff } from '@/lib/staff';

export default function Dest({ dest, setDest, workers, to, setTo, side, setSide, no, admin, cells, per, setPer }: { dest: To | null; setDest: (d: To) => void; workers: Staff[]; to: string; setTo: (id: string) => void;
  side: Side; setSide: (s: Side) => void; /** why it cannot go to polish */ no: string | null; /** who receives in the Lab Office */ admin: string | null; /** piece numbers whose side may differ */ cells?: number[]; per?: Record<number, Side>; setPer?: (p: Record<number, Side>) => void }) {
  const [other, setOther] = useState(false); const name = workers.find((w) => w.id === to)?.name;
  const box = (on: boolean) => `min-h-20 rounded-2xl border-2 px-3 py-2 text-left disabled:opacity-60 ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white'}`;
  const sub = (on: boolean) => `block text-xs ${on ? 'text-slate-300' : 'text-slate-600'}`;
  return (
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm" aria-label="Send to">
      <h2 className="font-semibold">Send to</h2>
      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Send to">
        <button type="button" aria-pressed={dest === 'polish'} disabled={!!no} onClick={() => setDest('polish')} className={box(dest === 'polish')}>
          <span className="block font-semibold">Polish</span><span className={sub(dest === 'polish')}>{name ? `${name} confirms` : 'Polish confirms'}</span></button>
        <button type="button" aria-pressed={dest === 'lab'} onClick={() => setDest('lab')} className={box(dest === 'lab')}>
          <span className="block font-semibold">Lab Office Vault</span><span className={sub(dest === 'lab')}>{admin ? `${admin} confirms` : 'Lab Office confirms'}</span></button>
      </div>
      {no && <p className="text-sm text-amber-900">{no}</p>}
      {dest === 'polish' && <>
        {workers.length !== 1 && <select className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Given to (polish)">
          <option value="">{workers.length ? 'Given to (polish)…' : 'No active polish person: add one in Admin → People'}</option>
          {workers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>}
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Polish side">{SIDES.map((x) => (
          <button key={x.v} type="button" aria-pressed={side === x.v} onClick={() => { setSide(x.v); setPer?.({}); }} className={`min-h-14 rounded-xl border-2 px-2 py-1.5 text-left ${side === x.v ? 'border-sky-600 bg-sky-50' : 'border-slate-200 bg-white'}`}>
            <span className="block text-sm font-semibold">{x.label}</span><span className="block text-[11px] leading-tight text-slate-600">{x.hint}</span></button>))}</div>
        {!!cells?.length && setPer && <button type="button" onClick={() => setOther((o) => !o)} aria-expanded={other} className="min-h-11 text-sm font-medium text-sky-700 underline">A piece needs a different side</button>}
        {other && setPer && <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200" aria-label="Side per piece">{(cells ?? []).map((n) => (
          <li key={n} className="flex items-center justify-between gap-2 px-3 py-1 text-sm"><span>Piece {n}</span>
            <select value={per?.[n] ?? side} onChange={(e) => setPer({ ...per, [n]: e.target.value as Side })} aria-label={`Side for piece ${n}`} className="h-11 rounded-xl border border-slate-300 bg-white px-2">
              {SIDES.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}</select></li>))}</ul>}
      </>}
    </section>);
}
