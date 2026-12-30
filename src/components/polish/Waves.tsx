// What arrived in each wave, on the polish card and the job page (0203). Spans only: the card is one button.
import { type Wave, waveTotals } from '@/lib/polishWaves';

const ct = (v: number | null | undefined) => (v == null ? 'not weighed' : `${Number(v).toFixed(3)} ct`);
const when = (s: string) => new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function Waves({ waves, detail }: { waves: Wave[]; /** time and people, on the job page */ detail?: boolean }) {
  const t = waveTotals(waves);
  return (
    <span className="block w-full rounded-xl bg-slate-500/10 px-3 py-2 text-sm text-slate-900" data-waves>
      <span className="block font-semibold tabular-nums">{t.pcs} pcs in {t.live.length} wave{t.live.length === 1 ? '' : 's'} · {ct(t.ct)}{t.gone > 0 && ` · ${t.gone} already sent back`}</span>
      {waves.map((w) => (
        <span key={w.no} className={`mt-0.5 block tabular-nums ${w.off ? 'text-slate-500 line-through' : 'text-slate-700'}`} data-wave={w.no}>
          Wave {w.no} · {w.pcs} pcs · {ct(w.ct)}{w.off && ' · taken off'}
          {detail && <span className="block text-xs text-slate-600">{when(w.at)}{w.by && ` · ${w.by}`}{w.ok_by && ` · OK ${w.ok_by}`}</span>}
        </span>))}
    </span>);
}
