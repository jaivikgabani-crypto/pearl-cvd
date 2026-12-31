// The .rcp the reactor PC matched and each gas against its set point (0198, owner 29-12-2026), for every role: a % and a word,
// never a gas number. The server works the % out, so nothing restricted is needed here. Nothing from an older collector.
// `compact` = the board tile: the recipe and the alerts only. The machine's card: every gas that is on.
import { Pill } from '@/components/ui';
import { gasAlerts, gasChecks, type Live } from '@/lib/telemetry';

export default function RecipeCheck({ l, compact }: { l: Live; compact?: boolean }) {
  const gases = compact ? gasAlerts(l) : gasChecks(l);
  if (!l.detected_recipe && !gases.length) return null;   // a locked Owner has no name, and may still have the H2 check
  return (
    <span role="group" aria-label="Recipe check" className={`flex flex-wrap items-center ${compact ? 'gap-1' : 'gap-1.5'}`}>
      {l.detected_recipe && <span className={`max-w-full break-words font-semibold text-slate-900 ring-1 ring-inset ring-slate-500/30 ${compact ? 'rounded-md px-1.5 text-xs leading-5' : 'rounded-full px-3 py-1 text-sm'}`}>Recipe: {l.detected_recipe}</span>}
      {gases.map((g) => compact   // the board shows alerts only
        ? <span key={g.key} className="whitespace-nowrap rounded-md bg-red-500/10 px-1 text-[11px] font-semibold leading-5 tabular-nums text-red-700">{g.text}</span>
        : <Pill key={g.key} tone={g.tone}>{g.text}</Pill>)}
    </span>);
}
