'use client';
// The data checks of /stock (0172): the lists people ask for with one tap, in one row that scrolls sideways. A chip only sets the list below.
import { bestTab, type PieceTab, type Tower, viewCount, VIEWS, viewTotal } from '@/lib/stockTower';

const n = (v: number) => v.toLocaleString('en-IN');

export default function StockChecks({ data, tab, view, admin, onPick }: { data: Tower | null; /** null = the list below is not one of pieces */ tab: PieceTab | null; view: string; /** Admin and owner see what is stuck */ admin: boolean; onPick: (tab: PieceTab, status: string, view: string) => void }) {
  const from = tab ?? 'seed';
  const views = VIEWS.filter(([v]) => viewTotal(data, v) > 0 && (v !== 'stuck' || admin));
  if (!views.length) return null;
  return (
    <section aria-label="Data checks" className="space-y-1">
      <h2 className="px-1 text-xs font-semibold text-slate-600">Data checks</h2>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 py-0.5 [scrollbar-width:none] lg:mx-0 lg:px-0.5">{views.map(([v, label]) => { const act = view === v; const c = act && tab ? viewCount(data, v, tab) : viewTotal(data, v);
        return <button key={v} type="button" aria-pressed={act} onClick={() => { if (act) return onPick(from, 'available', ''); onPick(bestTab(from, (k) => viewCount(data, v, k)), 'all', v); }}
          className={`press h-11 shrink-0 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold ${act ? 'ui-picked' : v === 'stuck' ? 'bg-white text-red-700 ring-1 ring-inset ring-red-300' : 'bg-white text-slate-700 ring-1 ring-inset ring-slate-300'}`}>{label} <span className="tabular-nums opacity-80">{n(c)}</span>{act && <span aria-hidden> ✕</span>}</button>; })}</div>
      {view === 'stuck' && <p className="text-sm text-slate-700">Their batch or job is over or was cancelled, but they never came back to stock. Tick the ones that lie in the box and correct them.</p>}
    </section>);
}
