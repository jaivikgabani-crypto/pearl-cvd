'use client';
// One batch on the Batches board (owner 24-12-2026, was a row in one long list): a card of its own with room around it.
// Top: its name, the serial small, what it is, how long it waits · middle: pieces, weight, height (cycle until it has one) and its photo, always in the same place ·
// bottom: the next step in words and one button, so the buttons of all cards stand in one straight line. Same look as LotCard.
import Link from 'next/link';
import { PeCode } from '@/components/PeCode';
import { CoverSlot } from '@/components/Thumb';
import { batchHint, hhmm } from '@/lib/floor';
import { batchStats, type Card, cardNote, pieceKind, shortStep, waitText } from '@/lib/flow';
import { ageTone } from '@/lib/lotCard';

const AGE = { calm: 'bg-slate-500/10 text-slate-700', amber: 'bg-amber-400/25 text-amber-900', red: 'bg-red-600 text-white' };
/** "22 Dec, 14:10", factory time */
const SINCE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });
const PILL = 'rounded-full px-2 py-0.5 text-xs font-semibold';

export default function BatchCard({ c, hours, limit, edge, stage, trial, step, rev }: { c: Card; /** hours in this stage */ hours: number | null; /** late after so many hours; none = never late */ limit?: number;
  /** colour of the left edge: who acts */ edge: string; stage: string; trial: boolean; /** show the next step and its button (the owner only looks) */ step: boolean; rev: string }) {
  const b = c.batch; const kind = pieceKind(b); const note = cardNote(c); const late = c.running ? 'calm' : ageTone(hours, limit);
  const next = c.action?.label.replace(/\s*→$/, '') ?? '';
  return (
    <li aria-label={`${c.title} · ${stage}`} className="surface relative flex flex-col overflow-hidden pb-2.5 pl-5 pr-4 pt-2.5 [contain-intrinsic-size:auto_194px] [content-visibility:auto]">
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${edge}`} />
      <div className="flex items-start gap-2">
        {/* the whole card opens the batch: the link covers it, the photo and the button lie above */}
        <Link href={`/batch?id=${b.id}`} className="min-w-0 flex-1 text-[17px] leading-snug after:absolute after:inset-0 after:transition-colors after:duration-75 active:after:bg-slate-500/10">
          <PeCode no={b.batch_no ?? c.title} hint={{ ...batchHint(b, c.machine), trial }} now serial={false} /></Link>
        {hours != null && <span className={`${PILL} shrink-0 whitespace-nowrap tabular-nums ${AGE[late]}`}>{c.running ? `${hhmm(hours)} h` : waitText(hours)}{late !== 'calm' && ' · late'}</span>}
      </div>
      <div className="mt-1 flex min-h-6 flex-wrap items-center gap-1.5">
        <span className="mr-0.5 text-xs tabular-nums text-slate-500">{c.title}</span>
        {b.final && <span className={`${PILL} bg-violet-500/10 text-violet-800`}>Final</span>}
        {trial && <span className={`${PILL} bg-amber-400/20 text-amber-900`}>Trial</span>}
        {kind && <span className={`${PILL} bg-slate-500/10 text-slate-700`}>{kind}</span>}
        {c.done.map((d) => <span key={d} className={`${PILL} bg-emerald-500/10 text-emerald-800`}>✓ {d}</span>)}
      </div>
      <div className="mt-2 flex items-stretch gap-2.5">
        <div className="grid min-w-0 flex-1 grid-cols-3 divide-x divide-slate-200 rounded-xl bg-slate-500/5 py-1.5">
          {batchStats(c).map((s, i) => (
            <div key={i} className="flex min-w-0 flex-col justify-center px-0.5 text-center">
              <span className="text-lg font-semibold leading-tight tabular-nums text-slate-900">{s.value}</span>
              <span className="text-[11px] leading-tight text-slate-600">{s.label}</span>
              {s.note && <span className="truncate text-[10px] leading-tight text-slate-500">{s.note}</span>}</div>))}
        </div>
        <div className="relative z-[1]"><CoverSlot id={b.id} label={c.title} rev={rev} /></div>
      </div>
      {note && <p className="mt-2 break-words text-[13px] leading-snug text-slate-600">{note}</p>}
      {step && c.action && (
        <div className="mt-auto pt-2"><div className="flex items-center gap-3 border-t border-slate-200/70 pt-2">
          <p className="min-w-0 flex-1 text-[13px] leading-snug text-slate-700">{c.running ? <><span className="text-slate-500">Growing since </span>{c.since ? SINCE.format(Date.parse(c.since)) : '—'}</> : <><span className="text-slate-500">Next · </span>{next}</>}</p>
          <Link href={c.action.href} aria-label={next} className="press relative z-[1] flex h-11 w-28 shrink-0 items-center justify-center rounded-xl bg-slate-500/10 text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-500/25">{shortStep(c.action.label)}</Link>
        </div></div>)}
    </li>);
}
