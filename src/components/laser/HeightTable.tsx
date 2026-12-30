'use client';
// The heights of a lot, always open (owner 27-12-2026, 0179): one height, or before and after facing with what came off (laserRules heightCols). In µm; a
// number up to 30 is read as mm. Next on the keyboard goes down the "after" column: a height that is known already is skipped. Seed Remove and Slice are
// typed block by block instead (BlockCards).
import { useState } from 'react';
import HoldPick from '@/components/HoldPick';
import { PeCode } from '@/components/PeCode';
import { focusNextField } from '@/lib/focus';
import { type HoldTag, holdText } from '@/lib/hold';
import { useNumKeys } from '@/lib/numkeys';
import { beforeText, has, type LotForm, type LotPiece, type LotRow, oneCol, parseUm, pieceName, rowOf, tidyUm, umText } from '@/lib/laserLot';
import type { LaserJob } from '@/lib/laser';
import { aimsOf, POST, PRE, SEED_REMOVE, SLICE } from '@/lib/laserRules';

type J = Pick<LaserJob, 'processes' | 'slices_per' | 'target_um' | 'sr_target_um'>;
const PAIR = ['Sr #', `${PRE} µm`, `${POST} µm`, 'Loss']; const hint = (um: number | null | undefined) => (um ? String(um) : undefined);
export const clean = (t: string) => t.replace(',', '.').replace(/[^0-9.]/g, '');
/** one height in µm. `known`: it was filled in, so Next passes it by */
export function UmBox({ value, onChange, label, known, bad, placeholder, col, tidy = tidyUm, slot }: { value: string; onChange: (v: string) => void; label: string; known?: boolean; bad?: boolean; placeholder?: string; /** Next stays in this column */ col?: string; tidy?: (t: string) => string;
  /** which box of which card (BlockCards): dashed while empty, so nobody takes it for a number */ slot?: string }) {
  const nk = useNumKeys(); const [typed, setTyped] = useState(false);
  return <input {...nk} value={value} aria-label={label} aria-invalid={bad || undefined} placeholder={placeholder} data-col={col} data-slot={slot} enterKeyHint="next" tabIndex={known && !typed ? -1 : undefined}
    onChange={(e) => { setTyped(true); onChange(clean(e.target.value)); }} onBlur={() => { setTyped(false); const t = tidy(value); if (t !== value) onChange(t); }}
    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); focusNextField(e.currentTarget); } }}
    className={`h-12 w-full min-w-0 rounded-lg border bg-white px-2 text-right text-lg tabular-nums text-slate-900 outline-none focus:ring-2 focus:ring-slate-900 ${slot ? (value ? `font-bold ${bad ? 'border-2 border-red-500' : 'border-slate-500'}` : 'border-2 border-dashed border-slate-400 !bg-slate-500/5') : bad ? 'border-red-500' : 'border-slate-300'}`} />;
}
export const GRID = 'grid grid-cols-[2.75rem_minmax(0,1fr)_minmax(0,1fr)_3.25rem] items-center gap-1.5';
const ONE = 'grid grid-cols-[2.75rem_minmax(0,1fr)_3.25rem] items-center gap-1.5';
export const HeadRow = ({ cols }: { cols: string[] }) => <div className={`${cols.length === 4 ? GRID : ONE} text-xs font-semibold text-slate-600`} aria-hidden>{cols.map((c, i) => <span key={c} className={i ? 'text-right' : ''}>{c}</span>)}</div>;
/** µm that came off, red when it grew */
export const Off = ({ b, a }: { b: number | null; a: number | null }) => <span className={`text-right text-sm tabular-nums ${b != null && a != null && a > b ? 'font-bold text-red-700' : 'text-slate-600'}`}>{b != null && a != null ? (a > b ? `+${Math.round(a - b)}` : Math.round(b - a)) : '–'}</span>;
const link = 'press min-h-11 px-1 text-sm font-semibold text-slate-900 underline';

/** what can be said about one piece: held, its own ct, not cut */
export function RowMore({ job, p, r, set, close }: { job: J; p: LotPiece; r: LotRow; set: (v: Partial<LotRow>) => void; close: () => void }) {
  const [tag, setTag] = useState<HoldTag | null>(null); const [why, setWhy] = useState(''); const nk = useNumKeys(); const n = pieceName(p); const cuts = has(job, SLICE) || (has(job, SEED_REMOVE) && p.seed);
  return (
    <div className="space-y-2 rounded-xl bg-slate-500/5 p-3" role="group" aria-label={`${n}: more`}>
      {!r.hold && <label className="block text-sm font-medium">Its own ct (optional)<input {...nk} className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-lg tabular-nums" aria-label={`${n} ct`} value={r.w ?? ''} onChange={(e) => set({ w: clean(e.target.value) })} /></label>}
      {p.type === 'block' && cuts && !r.hold && <label className="flex min-h-11 items-center gap-3 text-sm font-medium"><input type="checkbox" className="h-6 w-6" checked={!!r.uncut} onChange={(e) => set({ uncut: e.target.checked || undefined })} />Not {has(job, SLICE) ? 'sliced' : 'cut'}: it comes back as it is</label>}
      {p.inBatch && (r.hold ? <button type="button" className={link} onClick={() => { set({ hold: undefined }); close(); }}>Take off hold</button> : <>
        <p className="text-sm font-medium">Hold this piece (it goes to the Lab Office Vault)</p><HoldPick value={tag} onChange={setTag} label={`${n} is`} />
        {tag && <div className="flex gap-2"><input value={why} onChange={(e) => setWhy(e.target.value)} maxLength={80} placeholder="Why? e.g. crack" aria-label={`Why is ${n.toLowerCase()} held`} className="h-12 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3" />
          <button type="button" disabled={!why.trim()} onClick={() => { set({ hold: holdText(tag, why) }); close(); }} className="h-12 rounded-xl btn-liquid px-4 font-semibold disabled:opacity-40">Hold</button></div>}</>)}
      <button type="button" className={link} onClick={close}>Close</button>
    </div>);
}
export const Sr = ({ p, open, onClick, held }: { p: LotPiece; open: boolean; onClick: () => void; held: boolean }) => (
  <button type="button" onClick={onClick} aria-expanded={open} aria-label={`${pieceName(p)}: hold or more`} className={`press h-12 w-11 rounded-lg text-sm font-bold tabular-nums ${held ? 'bg-red-600 text-white' : 'bg-slate-500/10 text-slate-900'}`}>{p.sr}</button>);

/** the pieces themselves (blocks, or loose seeds that are only faced) */
export function PieceTable({ job, f, list, set }: { job: J; f: LotForm; list: LotPiece[]; set: (key: string, v: Partial<LotRow>) => void }) {
  const [open, setOpen] = useState<string | null>(null); const nk = useNumKeys(); const one = oneCol(job); const face = aimsOf(job).face;
  return (
    <div data-keep-kb className="space-y-1.5" role="group" aria-label={one ? 'Heights' : 'Heights before and after facing'}>
      <HeadRow cols={one ? ['Sr #', 'Height (µm)', ''] : PAIR} />
      {list.map((p) => { const r = rowOf(f, p), n = pieceName(p); const bt = one ? '' : beforeText(job, p, r), b = parseUm(bt), a = parseUm(r.a); const up = (v: Partial<LotRow>) => set(p.key, v);
        return <div key={p.key} className="space-y-1">
          {!p.inBatch && p.no && <p className="text-sm"><PeCode no={p.no} /></p>}
          <div className={one ? ONE : GRID}>
            <Sr p={p} open={open === p.key} held={!!r.hold} onClick={() => setOpen(open === p.key ? null : p.key)} />
            {!one && <UmBox label={`${n} ${PRE.toLowerCase()} height (µm)`} value={bt} known={r.b === undefined && !!bt} placeholder={umText(p.before) || undefined} onChange={(v) => up({ b: v })} />}
            {r.hold ? <input {...nk} value={r.w ?? ''} aria-label={`${n} ct (held)`} placeholder="its ct" onChange={(e) => up({ w: clean(e.target.value) })} className="h-12 w-full min-w-0 rounded-lg border border-red-500 bg-white px-2 text-right text-lg tabular-nums" />
              : <UmBox label={`${n} ${one ? 'height' : `${POST.toLowerCase()} height`} (µm)`} value={r.a ?? ''} placeholder={one ? umText(p.before) || undefined : hint(face)} bad={a != null && b != null && a > b} onChange={(v) => up({ a: v })} />}
            {r.hold ? <span className="text-right text-xs font-bold text-red-700">HOLD</span> : one ? <span /> : <Off b={b} a={a} />}
          </div>
          {r.hold && <p className="text-xs text-red-700">{r.hold} · weigh it on its own</p>}
          {!r.hold && r.w && <p className="text-right text-xs tabular-nums text-slate-600">{r.w} ct on its own</p>}
          {open === p.key && <RowMore job={job} p={p} r={r} set={up} close={() => setOpen(null)} />}
        </div>; })}
    </div>);
}
