'use client';
// The heights of a lot, always open (owner 27-12-2026, 0179): one height, or before and after facing with what came off (laserRules heightCols). In µm; a
// number up to 30 is read as mm. Next on the keyboard goes down the "after" column: a height that is known already is skipped.
import { useState } from 'react';
import HoldPick from '@/components/HoldPick';
import { PeCode } from '@/components/PeCode';
import { focusNextField } from '@/lib/focus';
import { type HoldTag, holdText } from '@/lib/hold';
import { useNumKeys } from '@/lib/numkeys';
import { beforeText, converted, has, kerf, type LotForm, type LotPiece, type LotRow, oneCol, parseUm, pieceName, rowOf, seedOff, slicesOf, slicing, tidyUm, umText } from '@/lib/laserLot';
import type { LaserJob } from '@/lib/laser';
import { aimsOf, POST, PRE, SEED_REMOVE, SLICE } from '@/lib/laserRules';

type J = Pick<LaserJob, 'processes' | 'slices_per' | 'target_um' | 'sr_target_um'>;
const PAIR = ['Sr #', `${PRE} µm`, `${POST} µm`, 'Loss']; const hint = (um: number | null | undefined) => (um ? String(um) : undefined);
export const clean = (t: string) => t.replace(',', '.').replace(/[^0-9.]/g, '');
/** one height in µm. `known`: it was filled in, so Next passes it by */
export function UmBox({ value, onChange, label, known, bad, placeholder, col, tidy = tidyUm }: { value: string; onChange: (v: string) => void; label: string; known?: boolean; bad?: boolean; placeholder?: string; /** Next stays in this column */ col?: string; tidy?: (t: string) => string }) {
  const nk = useNumKeys(); const [typed, setTyped] = useState(false);
  return <input {...nk} value={value} aria-label={label} aria-invalid={bad || undefined} placeholder={placeholder} data-kb-unit="µm" data-col={col} enterKeyHint="next" tabIndex={known && !typed ? -1 : undefined}
    onChange={(e) => { setTyped(true); onChange(clean(e.target.value)); }} onBlur={() => { setTyped(false); const t = tidy(value); if (t !== value) onChange(t); }}
    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); focusNextField(e.currentTarget); } }}
    className={`h-12 w-full min-w-0 rounded-lg border bg-white px-2 text-right text-lg tabular-nums text-slate-900 outline-none focus:ring-2 focus:ring-sky-500 ${bad ? 'border-red-500' : 'border-slate-300'}`} />;
}
export const GRID = 'grid grid-cols-[2.75rem_minmax(0,1fr)_minmax(0,1fr)_3.25rem] items-center gap-1.5';
const ONE = 'grid grid-cols-[2.75rem_minmax(0,1fr)_3.25rem] items-center gap-1.5';
export const HeadRow = ({ cols }: { cols: string[] }) => <div className={`${cols.length === 4 ? GRID : ONE} text-xs font-semibold text-slate-600`} aria-hidden>{cols.map((c, i) => <span key={c} className={i ? 'text-right' : ''}>{c}</span>)}</div>;
/** µm that came off, red when it grew */
export const Off = ({ b, a }: { b: number | null; a: number | null }) => <span className={`text-right text-sm tabular-nums ${b != null && a != null && a > b ? 'font-bold text-red-700' : 'text-slate-600'}`}>{b != null && a != null ? (a > b ? `+${Math.round(a - b)}` : Math.round(b - a)) : '–'}</span>;
const link = 'press min-h-11 px-1 text-sm font-semibold text-sky-700 underline';

/** what can be said about one piece: held, its own ct, not cut */
function RowMore({ job, p, r, set, close }: { job: J; p: LotPiece; r: LotRow; set: (v: Partial<LotRow>) => void; close: () => void }) {
  const [tag, setTag] = useState<HoldTag | null>(null); const [why, setWhy] = useState(''); const nk = useNumKeys(); const n = pieceName(p); const cuts = has(job, SLICE) || (has(job, SEED_REMOVE) && p.seed);
  return (
    <div className="space-y-2 rounded-xl bg-slate-500/5 p-3" role="group" aria-label={`${n}: more`}>
      {!r.hold && <label className="block text-sm font-medium">Its own ct (optional)<input {...nk} className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-lg tabular-nums" aria-label={`${n} ct`} value={r.w ?? ''} onChange={(e) => set({ w: clean(e.target.value) })} /></label>}
      {p.type === 'block' && cuts && !r.hold && <label className="flex min-h-11 items-center gap-3 text-sm font-medium"><input type="checkbox" className="h-6 w-6" checked={!!r.uncut} onChange={(e) => set({ uncut: e.target.checked || undefined })} />Not {has(job, SLICE) ? 'sliced' : 'cut'}: it comes back as it is</label>}
      {p.inBatch && (r.hold ? <button type="button" className={link} onClick={() => { set({ hold: undefined }); close(); }}>Take off hold</button> : <>
        <p className="text-sm font-medium">Hold this piece (it goes to the Lab Office Vault)</p><HoldPick value={tag} onChange={setTag} label={`${n} is`} />
        {tag && <div className="flex gap-2"><input value={why} onChange={(e) => setWhy(e.target.value)} maxLength={80} placeholder="Why? e.g. crack" aria-label={`Why is ${n.toLowerCase()} held`} className="h-12 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3" />
          <button type="button" disabled={!why.trim()} onClick={() => { set({ hold: holdText(tag, why) }); close(); }} className="h-12 rounded-xl bg-slate-900 px-4 font-semibold text-white disabled:opacity-40">Hold</button></div>}</>)}
      <button type="button" className={link} onClick={close}>Close</button>
    </div>);
}
const Sr = ({ p, open, onClick, held }: { p: LotPiece; open: boolean; onClick: () => void; held: boolean }) => (
  <button type="button" onClick={onClick} aria-expanded={open} aria-label={`${pieceName(p)}: hold or more`} className={`press h-12 w-11 rounded-lg text-sm font-bold tabular-nums ${held ? 'bg-red-600 text-white' : 'bg-slate-500/10 text-slate-900'}`}>{p.sr}</button>);

/** the pieces themselves (blocks, or loose seeds that are only faced) */
export function PieceTable({ job, f, list, set }: { job: J; f: LotForm; list: LotPiece[]; set: (key: string, v: Partial<LotRow>) => void }) {
  const [open, setOpen] = useState<string | null>(null); const nk = useNumKeys(); const one = oneCol(job); const cuts = has(job, SLICE); const face = cuts ? null : aimsOf(job).face;
  return (
    <div className="space-y-1.5" role="group" aria-label={one ? 'Heights' : 'Heights before and after facing'}>
      <HeadRow cols={one ? ['Sr #', 'Height (µm)', ''] : cuts ? ['Sr #', 'Block µm', 'Slices / block left', 'Loss'] : PAIR} />
      {list.map((p) => { const r = rowOf(f, p), n = pieceName(p); const bt = one ? '' : beforeText(job, p, r), b = parseUm(bt), a = parseUm(r.a); const gone = converted(job, p, r); const up = (v: Partial<LotRow>) => set(p.key, v);
        return <div key={p.key} className="space-y-1">
          {!p.inBatch && p.no && <p className="text-sm"><PeCode no={p.no} /></p>}
          <div className={one ? ONE : GRID}>
            <Sr p={p} open={open === p.key} held={!!r.hold} onClick={() => setOpen(open === p.key ? null : p.key)} />
            {!one && <UmBox label={`${n} ${cuts ? 'height before slicing' : `${PRE.toLowerCase()} height`} (µm)`} value={bt} known={r.b === undefined && !!bt} placeholder={umText(p.before) || undefined} onChange={(v) => up({ b: v })} />}
            {r.hold ? <input {...nk} value={r.w ?? ''} aria-label={`${n} ct (held)`} placeholder="its ct" data-kb-unit="ct" onChange={(e) => up({ w: clean(e.target.value) })} className="h-12 w-full min-w-0 rounded-lg border border-red-500 bg-white px-2 text-right text-lg tabular-nums" />
              : gone ? <span className="text-right text-sm font-medium text-teal-800">→ {slicesOf(job, r).length} seed{slicesOf(job, r).length === 1 ? '' : 's'}</span>
              : <UmBox label={`${n} ${one ? 'height' : cuts && !r.uncut ? 'height of the block left' : `${POST.toLowerCase()} height`} (µm)`} value={r.a ?? ''} placeholder={one ? umText(p.before) || undefined : hint(face)} bad={a != null && b != null && a > b} onChange={(v) => up({ a: v })} />}
            {r.hold ? <span className="text-right text-xs font-bold text-red-700">HOLD</span> : gone || one || slicing(job, p, r) ? <span /> : <Off b={b} a={a} />}
          </div>
          {r.hold && <p className="text-xs text-red-700">{r.hold} · weigh it on its own</p>}
          {!r.hold && r.w && <p className="text-right text-xs tabular-nums text-slate-600">{r.w} ct on its own</p>}
          {open === p.key && <RowMore job={job} p={p} r={r} set={up} close={() => setOpen(null)} />}
        </div>; })}
    </div>);
}
/** the seeds that come off or out of the blocks: one line per seed, the slices of a block together */
export function SeedTable({ job, f, list, set }: { job: J; f: LotForm; list: LotPiece[]; set: (key: string, v: Partial<LotRow>) => void }) {
  const aim = aimsOf(job);
  return (
    <div className="space-y-1.5" role="group" aria-label="Seed heights before and after facing">
      <HeadRow cols={PAIR} />
      {list.filter((p) => !rowOf(f, p).hold).map((p) => { const r = rowOf(f, p), n = pieceName(p); const up = (v: Partial<LotRow>) => set(p.key, v); const sl = slicesOf(job, r); const at = (k: number, v: object) => up({ slices: sl.map((s, x) => (x === k ? { ...s, ...v } : s)) }); const k = kerf(job, p, r); const cut = slicing(job, p, r);
        if (!cut && !seedOff(job, p, r)) return null; const sb = r.seed?.b ?? '';
        return <div key={p.key} className={cut ? 'space-y-1.5 rounded-xl border border-slate-200 p-2' : ''}>
          {cut && <p className="flex items-baseline justify-between gap-2 text-sm"><b>{n}{k.of ? ` · ${k.of} µm` : ''}</b><span className={`text-right tabular-nums ${k.left != null && k.left < 0 ? 'font-bold text-red-700' : 'text-slate-600'}`} aria-live="polite">{k.used ? `${k.used} of ${k.of ?? '?'} µm used${k.left != null ? (k.left < 0 ? ` · ${-k.left} too much` : ` · ${k.left} kerf`) : ''}` : 'Kerf: —'}</span></p>}
          {seedOff(job, p, r) && <div className={GRID}><span className="text-sm font-bold tabular-nums">{cut ? 'Seed' : p.sr}</span>
            <UmBox label={`Seed of ${n.toLowerCase()} ${PRE.toLowerCase()} height (µm)`} value={sb} placeholder={umText(p.seedBefore) || undefined} onChange={(v) => up({ seed: { ...r.seed, b: v } })} />
            <UmBox label={`Seed of ${n.toLowerCase()} ${POST.toLowerCase()} height (µm)`} value={r.seed?.a ?? ''} placeholder={hint(aim.seed)} onChange={(v) => up({ seed: { ...r.seed, a: v } })} />
            <Off b={parseUm(sb)} a={parseUm(r.seed?.a)} /></div>}
          {cut && <>{sl.map((s, x) => <div key={x} className={GRID}><span className="text-sm tabular-nums">{p.sr}.{x + 1}</span>
              <UmBox label={`${n}, slice ${x + 1} ${PRE.toLowerCase()} height (µm)`} value={s.b ?? ''} onChange={(v) => at(x, { b: v })} />
              <UmBox label={`${n}, slice ${x + 1} ${POST.toLowerCase()} height (µm)`} value={s.a ?? ''} placeholder={hint(aim.face)} onChange={(v) => at(x, { a: v })} />
              <Off b={parseUm(s.b)} a={parseUm(s.a)} /></div>)}
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" className="h-6 w-6" checked={!!r.remains} onChange={(e) => up({ remains: e.target.checked || undefined })} />Main block remains</label>
              <span className="flex items-center gap-1 text-sm"><span className="mr-1 font-medium">Slices achieved</span><button type="button" aria-label={`${n}: one slice less`} disabled={sl.length < 2} onClick={() => up({ slices: sl.slice(0, -1) })} className="press h-11 w-11 rounded-xl text-lg ring-1 ring-inset ring-slate-300 disabled:opacity-40">−</button>
                <b className="min-w-8 text-center tabular-nums" aria-label={`${n}: slices achieved`}>{sl.length}{aim.slices ? <span className="font-normal text-slate-600"> of {aim.slices}</span> : null}</b><button type="button" aria-label={`${n}: one slice more`} onClick={() => up({ slices: [...sl, {}] })} className="press h-11 w-11 rounded-xl text-lg ring-1 ring-inset ring-slate-300">+</button></span></div></>}
        </div>; })}
    </div>);
}
