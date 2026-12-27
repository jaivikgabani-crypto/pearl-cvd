'use client';
// Top of /stock (0172, owner 24-12-2026): where everything is in five numbers, and the lists people ask for with one tap.
// A tile and a chip only set the list below; the numbers come from the same rules as the list.
import { Glyph } from '@/components/Icon';
import { listOf, type PieceTab, type Tile, TILES, tileOf, tileSum, type Tower, bestTab, tabCount, viewCount, VIEWS, viewTotal } from '@/lib/stockTower';

const ct = (v: number) => (v >= 1000 ? Math.round(v).toLocaleString('en-IN') : v.toFixed(2)); const n = (v: number) => v.toLocaleString('en-IN');
const INK: Record<Tile, string> = { ok: 'text-emerald-700', machines: 'text-slate-900', hold: 'text-amber-700', away: 'text-violet-700', final: 'text-indigo-700' };

/** what is picked: a thick ring and a tint, readable in both themes; tapping it again clears it (owner 26-12-2026) */
const PICKED = 'bg-slate-500/10! bg-none! ring-2! ring-inset! ring-slate-900!';

export default function StockTower({ data, tab, status, view, admin, picked, onPick }: { data: Tower | null; /** null = the list below is not one of pieces */ tab: PieceTab | null; status: string; view: string; /** Admin and owner see what is stuck */ admin: boolean; /** the tile tapped; what is in stock also shows before any tap */ picked: string; onPick: (tab: PieceTab, status: string, view: string, tile?: Tile) => void }) {
  const at = tab ? tileOf(tab, status, view) : null; const on = at === picked ? at : null; const from = tab ?? 'seed';
  // tapped again: back to the plain list of the tab
  const pickTile = (t: Tile) => { if (on === t) return onPick(from, 'available', ''); const k = bestTab(from, (x) => (listOf(t, x) ? tabCount(data, t, x) : 0)); const go = listOf(t, k) ? k : 'seed'; const l = listOf(t, go)!; onPick(go, l.status, l.view, t); };
  const sub: Record<Tile, string> = { ok: 'free to use', machines: data ? `${data.running}/${data.machines} running` : '', hold: 'out of their batch', away: data ? `${n(data.laser)} laser · ${n(data.polish)} polish` : '', final: 'finished' };
  const views = VIEWS.filter(([v]) => viewTotal(data, v) > 0 && (v !== 'stuck' || admin));
  return (
    <section aria-label="Stock at a glance" className="space-y-2">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        {TILES.map(([t, label, icon]) => { const s = tileSum(data, t);
          return <button key={t} type="button" onClick={() => pickTile(t)} aria-pressed={on === t} aria-label={`${label}: ${s.pcs} pieces, ${s.ch} chocolates, ${ct(s.ct)} ct`}
            className={`press surface min-w-0 rounded-2xl px-3 py-2.5 text-left ${t === 'ok' ? 'col-span-2 flex items-center justify-between gap-3 lg:col-span-1 lg:block' : ''} ${on === t ? PICKED : ''}`}>
            <span className="block min-w-0"><span className={`flex items-center gap-1.5 text-sm font-semibold ${INK[t]}`}><Glyph k={icon} className="h-4 w-4" /><span className="truncate">{label}</span></span>
              {t === 'ok' && <span className="block text-xs text-slate-600 lg:hidden">{sub[t]}</span>}</span>
            <span className={`block min-w-0 ${t === 'ok' ? 'text-right lg:text-left' : ''}`}><span className="block"><b className="text-2xl leading-tight tabular-nums text-slate-900">{data ? n(s.pcs) : '—'}</b><span className="ml-1.5 text-xs text-slate-600">pcs{s.ch > 0 ? ` · ${n(s.ch)} CH` : ''}</span></span>
              <span className="block truncate text-xs tabular-nums text-slate-700"><b className="font-semibold">{data ? `${ct(s.ct)} ct` : 'Counting…'}</b>{t !== 'ok' && sub[t] ? ` · ${sub[t]}` : ''}</span></span></button>; })}
      </div>
      {views.length > 0 && <div className="flex flex-wrap gap-2" role="group" aria-label="Quick lists">{views.map(([v, label]) => { const act = view === v; const c = act && tab ? viewCount(data, v, tab) : viewTotal(data, v);
        return <button key={v} type="button" aria-pressed={act} onClick={() => { if (act) return onPick(from, 'available', ''); onPick(bestTab(from, (k) => viewCount(data, v, k)), 'all', v); }}
          className={`press min-h-11 rounded-full px-3.5 text-sm font-semibold ${act ? 'bg-slate-500/10 text-slate-900 ring-2 ring-inset ring-slate-900' : v === 'stuck' ? 'bg-white text-red-700 ring-1 ring-inset ring-red-300' : 'bg-white text-slate-700 ring-1 ring-inset ring-slate-300'}`}>{label} <span className="tabular-nums opacity-80">{n(c)}</span>{act && <span aria-hidden> ✕</span>}</button>; })}</div>}
      {view === 'stuck' && <p className="text-sm text-slate-700">Their batch or job is over or was cancelled, but they never came back to stock. Tick the ones that lie in the box and correct them.</p>}
    </section>);
}
