'use client';
// Seed Remove and Slice at the laser (PR #180, owner 29-12-2026): one card per block with every height of it, in the order it is measured: block,
// mother seed, slices. The page order is the order of the keyboard's ∧ ∨. Quick fills (same as above, fill below, the heights typed last) write only empty
// boxes; their buttons sit inside data-keep-kb, so the keyboard stays.
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { PeCode } from '@/components/PeCode';
import { clean, GRID, HeadRow, hint, Off, RowMore, Sr, UmBox } from '@/components/laser/HeightTable';
import type { LaserJob } from '@/lib/laser';
import { addRecent, type At, cardDone, copyTyped, putAt, slotsOf } from '@/lib/laserCard';
import { beforeText, converted, has, kerf, type LotForm, type LotPiece, type LotRow, parseUm, pieceName, rowOf, seedOff, slicesOf, slicing, umText } from '@/lib/laserLot';
import { aimsOf, POST, PRE, SLICE } from '@/lib/laserRules';
import { useNumKeys } from '@/lib/numkeys';

type J = Pick<LaserJob, 'processes' | 'slices_per' | 'target_um' | 'sr_target_um'>;
type Put = (v: (x: LotForm) => Partial<LotForm>) => void;
type Props = { job: J; f: LotForm; list: LotPiece[]; put: Put; fast: Fast };

/** what the cards and the bar on top share: the heights typed while the job is open, and the box the cursor was in last */
export function useFastEntry() {
  const [recent, setRecent] = useState<string[]>([]); const last = useRef('');
  return { recent, typed: (v: string) => setRecent((l) => addRecent(l, v)), focused: (id: string) => { last.current = id; }, lastBox: () => last.current };
}
type Fast = ReturnType<typeof useFastEntry>;

/** every box of every card in page order, by its data-slot: "piece:box" */
const boxes = (job: J, f: LotForm, list: LotPiece[]) => list.flatMap((p) => { const r = rowOf(f, p);
  return r.hold ? [{ id: `${p.key}:w`, key: p.key, at: null, empty: !r.w?.trim() }] : slotsOf(job, p, r).map((s) => ({ id: `${p.key}:${s.at}`, key: p.key, at: s.at as At | null, empty: !s.shown.trim() })); });
/** the cursor goes into a box; the keyboard, when it is up, stays and brings it into sight (lib/focus) */
function go(id: string) {
  const el = document.querySelector<HTMLInputElement>(`[data-slot="${CSS.escape(id)}"]`); if (!el) return;
  el.focus({ preventScroll: document.documentElement.hasAttribute('data-kb') }); if (el.value) el.setSelectionRange(0, el.value.length);
}

/** stays on top with the work: how many blocks are done (tap: the next one with an empty box) and the heights typed last (tap: into an empty box) */
export function FastBar({ job, f, list, put, fast }: Props) {
  const done = list.filter((p) => cardDone(job, p, rowOf(f, p))).length;
  const next = () => {
    const all = boxes(job, f, list); const at = list.findIndex((p) => fast.lastBox().startsWith(`${p.key}:`));
    const order = [...list.slice(at + 1), ...list.slice(0, at + 1)];
    const p = order.find((x) => !cardDone(job, x, rowOf(f, x))); const box = p && all.find((b) => b.key === p.key && b.empty); if (box) go(box.id);
  };
  const fill = (v: string) => {
    const all = boxes(job, f, list); const at = all.findIndex((b) => b.id === fast.lastBox());
    const free = (b: (typeof all)[number]) => b.empty && !!b.at;   // a height, not the ct of a held piece
    const box = [...all.slice(Math.max(at, 0)), ...all.slice(0, Math.max(at, 0))].find(free); if (!box) return;
    flushSync(() => put((x) => { const p = list.find((q) => q.key === box.key)!; return { rows: { ...x.rows, [p.key]: putAt(job, rowOf(x, p), box.at!, v) } }; }));
    go(box.id);
  };
  return (
    <div data-keep-kb className="mt-1.5 flex items-center gap-2">
      <button type="button" onClick={next} disabled={done === list.length} aria-label={`${done} of ${list.length} done${done === list.length ? '' : ': go to the next empty block'}`} className="press h-11 shrink-0 rounded-xl px-2 text-left leading-tight ring-1 ring-inset ring-slate-300">
        <b className="block text-sm tabular-nums">{done} of {list.length}</b><span className="block text-xs text-slate-600">{done === list.length ? 'done ✓' : 'done · next ↓'}</span></button>
      <div role="group" aria-label="Heights typed last" className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto">
        {fast.recent.map((v) => <button key={v} type="button" aria-label={`Put ${v} µm in the next empty box`} onClick={() => fill(v)} className="press h-11 min-w-[3.25rem] shrink-0 rounded-xl bg-slate-500/10 px-2 text-sm font-semibold tabular-nums text-slate-900">{v}</button>)}
      </div>
    </div>);
}

const quick = 'press h-11 shrink-0 whitespace-nowrap rounded-xl px-2 text-xs font-semibold text-slate-900 ring-1 ring-inset ring-slate-300';
export default function BlockCards({ job, f, list, set, put, fast }: Props & { set: (key: string, v: Partial<LotRow>) => void }) {
  const [open, setOpen] = useState<string | null>(null); const nk = useNumKeys(); const sliceJob = has(job, SLICE); const aim = aimsOf(job);
  /** the cards `to` take what was typed on `from`, into their empty boxes */
  const copy = (from: LotPiece, to: LotPiece[]) => put((x) => ({ rows: { ...x.rows, ...Object.fromEntries(to.flatMap((q) => { const r = copyTyped(job, { p: from, r: rowOf(x, from) }, { p: q, r: rowOf(x, q) }); return r ? [[q.key, r]] : []; })) } }));
  const gives = (from: LotPiece, to: LotPiece) => !!copyTyped(job, { p: from, r: rowOf(f, from) }, { p: to, r: rowOf(f, to) });
  return (
    <div data-keep-kb className="space-y-2" role="group" aria-label="Heights, one card per block" onFocus={(e) => { const s = (e.target as HTMLElement).dataset.slot; if (s) fast.focused(s); }}>
      {list.map((p, i) => { const r = rowOf(f, p), n = pieceName(p); const up = (v: Partial<LotRow>) => set(p.key, v);
        const above = list.slice(0, i).reverse().find((q) => !rowOf(f, q).hold); const below = list.slice(i + 1);
        const bt = beforeText(job, p, r), b = parseUm(bt), a = parseUm(r.a); const gone = converted(job, p, r), cut = slicing(job, p, r), off = seedOff(job, p, r);
        const sl = cut ? slicesOf(job, r) : []; const at = (k: number, v: object) => up({ slices: sl.map((s, x) => (x === k ? { ...s, ...v } : s)) }); const k = cut ? kerf(job, p, r) : null;
        const box = (s: At) => ({ slot: `${p.key}:${s}`, onDone: fast.typed });
        return <section key={p.key} aria-label={n} className="space-y-1.5 rounded-2xl bg-white p-2.5 shadow-sm">
          {!p.inBatch && p.no && <p className="text-sm"><PeCode no={p.no} /></p>}
          <div className="flex items-center gap-1.5">
            <Sr p={p} open={open === p.key} held={!!r.hold} onClick={() => setOpen(open === p.key ? null : p.key)} />
            <span className={`min-w-0 flex-1 truncate text-xs font-bold ${r.hold ? 'text-red-700' : 'text-emerald-700'}`}>{r.hold ? 'HOLD' : cardDone(job, p, r) ? '✓ done' : ''}</span>
            {above && gives(above, p) && <button type="button" aria-label={`${n}: same as above`} onClick={() => copy(above, [p])} className={quick}>Same as above</button>}
            {below.some((q) => gives(p, q)) && <button type="button" aria-label={`${n}: fill empty below`} onClick={() => copy(p, below)} className={quick}>Fill below ↓</button>}
          </div>
          {r.hold ? <>
            <input {...nk} data-slot={`${p.key}:w`} value={r.w ?? ''} aria-label={`${n} ct (held)`} placeholder="its ct" onChange={(e) => up({ w: clean(e.target.value) })} className="h-12 w-full rounded-lg border border-red-500 bg-white px-2 text-right text-lg tabular-nums" />
            <p className="text-xs text-red-700">{r.hold} · weigh it on its own</p></>
          : <>
            <HeadRow cols={['', `${PRE.split('-')[0]} µm`, `${POST.split('-')[0]} µm`, 'Loss']} />
            <div className={GRID}><span className="text-xs font-semibold text-slate-600">{p.type === 'seed' ? 'Seed' : 'Block'}</span>
              <UmBox {...box('b')} label={`${n} ${sliceJob ? 'height before slicing' : `${PRE.toLowerCase()} height`} (µm)`} value={bt} known={r.b === undefined && !!bt} placeholder={umText(p.before) || undefined} onChange={(v) => up({ b: v })} />
              {gone ? <span className="text-right text-sm font-medium text-teal-800">→ {sl.length} seed{sl.length === 1 ? '' : 's'}</span>
                : <UmBox {...box('a')} label={`${n} ${sliceJob && !r.uncut ? 'height of the block left' : `${POST.toLowerCase()} height`} (µm)`} value={r.a ?? ''} placeholder={sliceJob ? undefined : hint(aim.face)} bad={a != null && b != null && a > b} onChange={(v) => up({ a: v })} />}
              {gone || cut ? <span /> : <Off b={b} a={a} />}
            </div>
            {off && <div className={GRID}><span className="text-xs font-semibold text-slate-600">Seed</span>
              <UmBox {...box('sb')} label={`Seed of ${n.toLowerCase()} ${PRE.toLowerCase()} height (µm)`} value={r.seed?.b ?? ''} placeholder={umText(p.seedBefore) || undefined} onChange={(v) => up({ seed: { ...r.seed, b: v } })} />
              <UmBox {...box('sa')} label={`Seed of ${n.toLowerCase()} ${POST.toLowerCase()} height (µm)`} value={r.seed?.a ?? ''} placeholder={hint(aim.seed)} onChange={(v) => up({ seed: { ...r.seed, a: v } })} />
              <Off b={parseUm(r.seed?.b)} a={parseUm(r.seed?.a)} /></div>}
            {sl.map((s, x) => <div key={x} className={GRID}><span className="text-xs font-semibold tabular-nums text-slate-600">{p.sr}.{x + 1}</span>
              <UmBox {...box(`${x}b`)} label={`${n}, slice ${x + 1} ${PRE.toLowerCase()} height (µm)`} value={s.b ?? ''} onChange={(v) => at(x, { b: v })} />
              <UmBox {...box(`${x}a`)} label={`${n}, slice ${x + 1} ${POST.toLowerCase()} height (µm)`} value={s.a ?? ''} placeholder={hint(aim.face)} onChange={(v) => at(x, { a: v })} />
              <Off b={parseUm(s.b)} a={parseUm(s.a)} /></div>)}
            {k && <>
              <p className={`text-right text-xs tabular-nums ${k.left != null && k.left < 0 ? 'font-bold text-red-700' : 'text-slate-600'}`} aria-live="polite">{k.used ? `${k.used} of ${k.of ?? '?'} µm used${k.left != null ? (k.left < 0 ? ` · ${-k.left} too much` : ` · ${k.left} kerf`) : ''}` : `${k.of ? `${k.of} µm block · ` : ''}Kerf: —`}</p>
              <div className="flex flex-wrap items-center justify-between gap-x-3">
                <label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" className="h-6 w-6" checked={!!r.remains} onChange={(e) => up({ remains: e.target.checked || undefined })} />Main block remains</label>
                <span className="flex items-center gap-1 text-sm"><span className="mr-1 font-medium">Slices achieved</span><button type="button" aria-label={`${n}: one slice less`} disabled={sl.length < 2} onClick={() => up({ slices: sl.slice(0, -1) })} className="press h-11 w-11 rounded-xl text-lg ring-1 ring-inset ring-slate-300 disabled:opacity-40">−</button>
                  <b className="min-w-8 text-center tabular-nums" aria-label={`${n}: slices achieved`}>{sl.length}{aim.slices ? <span className="font-normal text-slate-600"> of {aim.slices}</span> : null}</b><button type="button" aria-label={`${n}: one slice more`} onClick={() => up({ slices: [...sl, {}] })} className="press h-11 w-11 rounded-xl text-lg ring-1 ring-inset ring-slate-300">+</button></span></div></>}
            {r.w && <p className="text-right text-xs tabular-nums text-slate-600">{r.w} ct on its own</p>}
          </>}
          {open === p.key && <RowMore job={job} p={p} r={r} set={up} close={() => setOpen(null)} />}
        </section>; })}
    </div>);
}
