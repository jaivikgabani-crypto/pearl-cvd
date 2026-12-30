'use client';
// Seed Remove and Slice at the laser (PR #180, owner 29-12-2026): one card per block with every height of it, in the order it is measured: block,
// mother seed, slices. The page order is the order of the keyboard's ∧ ∨. An empty box is dashed and holds no number, so every number on a card is one
// that will be saved (owner 30-12-2026). The header over the cards is LotHeader.
import { useState } from 'react';
import { PeCode } from '@/components/PeCode';
import { clean, Off, RowMore, Sr, UmBox } from '@/components/laser/HeightTable';
import type { LaserJob } from '@/lib/laser';
import { type At, cardDone, slotsOf } from '@/lib/laserCard';
import { beforeText, converted, has, kerf, type LotForm, type LotPiece, type LotRow, parseUm, pieceName, rowOf, seedOff, slicesOf, slicing } from '@/lib/laserLot';
import { POST, PRE, SLICE } from '@/lib/laserRules';
import { useNumKeys } from '@/lib/numkeys';

type J = Pick<LaserJob, 'processes' | 'slices_per' | 'target_um' | 'sr_target_um'>;
type Props = { job: J; f: LotForm; list: LotPiece[] };

/** the cursor goes into a box; the keyboard, when it is up, stays and brings it into sight (lib/focus) */
export function go(id: string) {
  document.querySelector<HTMLInputElement>(`[data-slot="${CSS.escape(id)}"]`)?.focus({ preventScroll: document.documentElement.hasAttribute('data-kb') });
}
/** the first empty box of a card that is not done */
export const emptyBox = (job: J, p: LotPiece, r: LotRow) => `${p.key}:${r.hold ? 'w' : slotsOf(job, p, r).find((s) => !s.shown.trim())?.at}`;

const ROW = 'grid grid-cols-[3rem_minmax(0,1fr)_minmax(0,1fr)_2.75rem] items-center gap-1.5';
const name = 'text-xs font-semibold text-slate-600';
const step = 'press flex h-11 w-11 items-center justify-center rounded-lg text-base text-slate-700 disabled:opacity-30';
export default function BlockCards({ job, f, list, set, onBox }: Props & { set: (key: string, v: Partial<LotRow>) => void; /** the cursor is in this box */ onBox: (id: string) => void }) {
  const [open, setOpen] = useState<string | null>(null); const nk = useNumKeys(); const sliceJob = has(job, SLICE);
  return (
    <div data-keep-kb className="space-y-2" role="group" aria-label="Heights, one card per block" onFocus={(e) => { const s = (e.target as HTMLElement).dataset.slot; if (s) onBox(s); }}>
      {list.map((p) => { const r = rowOf(f, p), n = pieceName(p); const up = (v: Partial<LotRow>) => set(p.key, v);
        const bt = beforeText(job, p, r), b = parseUm(bt), a = parseUm(r.a); const gone = converted(job, p, r), cut = slicing(job, p, r), off = seedOff(job, p, r);
        const sl = cut ? slicesOf(job, r) : []; const at = (k: number, v: object) => up({ slices: sl.map((s, x) => (x === k ? { ...s, ...v } : s)) }); const k = cut ? kerf(job, p, r) : null;
        const slot = (s: At) => `${p.key}:${s}`; const done = cardDone(job, p, r);
        return <section key={p.key} aria-label={n} className={`space-y-1.5 rounded-2xl bg-white p-2.5 shadow-sm ${done && !r.hold ? 'ring-2 ring-emerald-600' : ''}`}>
          <div className="flex min-h-11 items-center gap-2">
            <Sr p={p} open={open === p.key} held={!!r.hold} onClick={() => setOpen(open === p.key ? null : p.key)} />
            <span className="min-w-0 flex-1">{!p.inBatch && p.no && <PeCode no={p.no} />}</span>
            {r.hold ? <span className="text-xs font-bold text-red-700">HOLD</span>
              : done && <span role="img" aria-label={`${n} done`} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-lg font-bold text-white">✓</span>}
          </div>
          {r.hold ? <>
            <input {...nk} data-slot={`${p.key}:w`} value={r.w ?? ''} aria-label={`${n} ct (held)`} placeholder="its ct" onChange={(e) => up({ w: clean(e.target.value) })} className="h-12 w-full rounded-lg border border-red-500 bg-white px-2 text-right text-lg tabular-nums" />
            <p className="text-xs text-red-700">{r.hold} · weigh it on its own</p></>
          : <>
            <div className={`${ROW} ${name}`} aria-hidden><span /><span className="text-right">Before µm</span><span className="text-right">After µm</span><span className="text-right">Loss</span></div>
            <div className={ROW}><span className={name}>{p.type === 'seed' ? 'Seed' : 'Block'}</span>
              <UmBox slot={slot('b')} label={`${n} ${sliceJob ? 'height before slicing' : `${PRE.toLowerCase()} height`} (µm)`} value={bt} known={r.b === undefined && !!bt} onChange={(v) => up({ b: v })} />
              {gone ? <span className="text-right text-sm text-slate-600">→ {sl.length} seed{sl.length === 1 ? '' : 's'}</span>
                : <UmBox slot={slot('a')} label={`${n} ${sliceJob && !r.uncut ? 'height of the block left' : `${POST.toLowerCase()} height`} (µm)`} value={r.a ?? ''} bad={a != null && b != null && a > b} onChange={(v) => up({ a: v })} />}
              {gone || cut ? <span /> : <Off b={b} a={a} />}
            </div>
            {off && <div className={ROW}><span className={name}>Seed</span>
              <UmBox slot={slot('sb')} label={`Seed of ${n.toLowerCase()} ${PRE.toLowerCase()} height (µm)`} value={r.seed?.b ?? ''} onChange={(v) => up({ seed: { ...r.seed, b: v } })} />
              <UmBox slot={slot('sa')} label={`Seed of ${n.toLowerCase()} ${POST.toLowerCase()} height (µm)`} value={r.seed?.a ?? ''} onChange={(v) => up({ seed: { ...r.seed, a: v } })} />
              <Off b={parseUm(r.seed?.b)} a={parseUm(r.seed?.a)} /></div>}
            {sl.map((s, x) => <div key={x} className={ROW}><span className={`${name} tabular-nums`}>Slice {x + 1}</span>
              <UmBox slot={slot(`${x}b`)} label={`${n}, slice ${x + 1} ${PRE.toLowerCase()} height (µm)`} value={s.b ?? ''} onChange={(v) => at(x, { b: v })} />
              <UmBox slot={slot(`${x}a`)} label={`${n}, slice ${x + 1} ${POST.toLowerCase()} height (µm)`} value={s.a ?? ''} onChange={(v) => at(x, { a: v })} />
              <Off b={parseUm(s.b)} a={parseUm(s.a)} /></div>)}
            {k && <div className="border-t border-slate-200 pt-1 text-xs text-slate-600">
              <div className="flex items-center justify-between gap-2">
                <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={!!r.remains} onChange={(e) => up({ remains: e.target.checked || undefined })} />Main block remains</label>
                <span className="flex items-center"><span>Slices achieved</span><button type="button" aria-label={`${n}: one slice less`} disabled={sl.length < 2} onClick={() => up({ slices: sl.slice(0, -1) })} className={step}>−</button>
                  <b className="min-w-4 text-center text-sm tabular-nums text-slate-900" aria-label={`${n}: slices achieved`}>{sl.length}</b><button type="button" aria-label={`${n}: one slice more`} onClick={() => up({ slices: [...sl, {}] })} className={step}>+</button></span></div>
              {!!k.used && <p className={`text-right tabular-nums ${k.left != null && k.left < 0 ? 'font-bold text-red-700' : ''}`} aria-live="polite">{`${k.used} of ${k.of ?? '?'} µm used${k.left != null ? (k.left < 0 ? ` · ${-k.left} too much` : ` · ${k.left} kerf`) : ''}`}</p>}
            </div>}
            {r.w && <p className="text-right text-xs tabular-nums text-slate-600">{r.w} ct on its own</p>}
          </>}
          {open === p.key && <RowMore job={job} p={p} r={r} set={up} close={() => setOpen(null)} />}
        </section>; })}
    </div>);
}
