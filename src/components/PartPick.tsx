'use client';
// Which pieces go now (laser and polish, "Only some now"): quick picks and a range above a compact grid of Sr numbers; "Done" folds it into
// one line, so the table of the picked pieces sits at the top of the phone.
// A finger or mouse dragged over the grid picks every tile it passes; started on a picked tile it takes them off (owner 29-12-2026).
import { useState } from 'react';
import { parseRange, rangeText } from '@/lib/pickRange';
import { useDragPick } from '@/lib/useDragPick';

export interface PickPiece { key: string; /** Sr # */ no: number }
const quick = 'press h-11 rounded-xl px-3 text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300 disabled:opacity-40';

export default function PartPick({ items, picked, set, stays, saved }: { items: PickPiece[]; picked: string[]; set: (keys: string[]) => void; /** "PJ/0021", or where the rest waits */ stays: string; /** pieces that have a typed height: marked with a dot */ saved?: Set<string> }) {
  const all = [...items].sort((a, b) => a.no - b.no); const on = new Set(picked); const n = all.filter((x) => on.has(x.key)).length;
  const [folded, setFolded] = useState(n > 0); const [text, setText] = useState(''); const [bad, setBad] = useState('');
  const choose = (f: (x: PickPiece, i: number) => boolean) => { setBad(''); set(all.filter(f).map((x) => x.key)); };
  const { attach, bind, click, typed } = useDragPick(all.map((x) => x.key), picked, (keys) => { setBad(''); set(keys); });
  const range = () => {
    const nos = parseRange(text); if (!nos) { setBad('Type numbers like 1-7 or 1-5, 12.'); return; }
    const missing = nos.filter((k) => !all.some((x) => x.no === k)); if (missing.length) { setBad(`Not on this list: ${rangeText(missing)}.`); return; }
    choose((x) => nos.includes(x.no)); setText('');
  };
  if (folded && n > 0) return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-500/10 py-1 pl-3 pr-1">
      <p className="min-w-0 py-1 text-sm text-slate-900"><b>Sending {n} of {all.length} pcs</b> (#{rangeText(all.filter((x) => on.has(x.key)).map((x) => x.no))}) · {all.length - n} stay on {stays}</p>
      <button type="button" onClick={() => setFolded(false)} className="press min-h-11 shrink-0 px-3 text-sm font-semibold text-slate-900 underline">Change</button>
    </div>);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Quick pick">
        {all.length > 5 && <button type="button" className={quick} onClick={() => choose((_, i) => i < 5)}>First 5</button>}
        {all.length > 10 && <button type="button" className={quick} onClick={() => choose((_, i) => i < 10)}>First 10</button>}
        <button type="button" className={quick} onClick={() => choose((x) => !on.has(x.key))}>Invert</button>
        <button type="button" className={quick} disabled={!n} onClick={() => choose(() => false)}>Clear</button>
      </div>
      <div className="flex gap-2">
        <input value={text} onChange={(e) => { setBad(''); setText(e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); range(); } }} enterKeyHint="done" autoComplete="off"
          aria-label="Piece numbers to send" placeholder="Numbers, e.g. 1-5, 12" className="h-11 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 tabular-nums" />
        <button type="button" className={quick} disabled={!text.trim()} onClick={range}>Pick</button>
      </div>
      {bad && <p role="alert" className="text-sm font-medium text-red-700">{bad}</p>}
      <div className="grid touch-none select-none grid-cols-6 gap-1.5 [-webkit-touch-callout:none] sm:grid-cols-8" role="group" aria-label="Pieces that go now"
        ref={attach} {...bind} onContextMenu={(e) => e.preventDefault()}>{all.map((x) => (
        <button key={x.key} data-pick={x.key} type="button" aria-pressed={on.has(x.key)} aria-label={`Piece ${x.no}`} title={saved?.has(x.key) ? 'Height entered' : undefined}
          onClick={() => click(x.key)} onKeyDown={typed}
          className={`relative h-11 touch-none rounded-lg border text-sm font-bold tabular-nums ${on.has(x.key) ? 'ui-picked' : 'border-transparent bg-slate-500/10 text-slate-800'}`}>{x.no}
          {saved?.has(x.key) && <span aria-hidden data-saved className="absolute right-1 top-1 h-2 w-2 rounded-full bg-emerald-500" />}</button>))}</div>
      {!!saved?.size && <p className="flex items-center gap-1.5 text-xs text-slate-600"><span aria-hidden className="h-2 w-2 rounded-full bg-emerald-500" />Height entered: {all.filter((x) => saved.has(x.key)).length} of {all.length} pcs</p>}
      {n > 0 && <button type="button" onClick={() => setFolded(true)} className="press h-12 w-full rounded-xl text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">Done ({n} of {all.length})</button>}
    </div>);
}
