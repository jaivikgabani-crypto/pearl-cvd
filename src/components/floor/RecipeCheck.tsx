// The .rcp the reactor PC matched and each gas against its set point (0198, owner 29-12-2026), for every role: a % and a word,
// never a gas number. The server works the % out, so nothing restricted is needed here. Nothing from an older collector.
import { Pill } from '@/components/ui';
import { gasChecks, type Live } from '@/lib/telemetry';

export default function RecipeCheck({ l, compact }: { l: Live; compact?: boolean }) {
  if (!l.detected_recipe) return null;
  const gases = gasChecks(l);
  return (
    <span role="group" aria-label="Recipe check" className={`flex flex-wrap items-center ${compact ? 'gap-1' : 'gap-1.5'}`}>
      <span className={`max-w-full break-words font-semibold text-slate-900 ring-1 ring-inset ring-slate-500/30 ${compact ? 'rounded-md px-1.5 text-xs leading-5' : 'rounded-full px-3 py-1 text-sm'}`}>Recipe: {l.detected_recipe}</span>
      {gases.map((g) => compact
        ? <span key={g.key} className={`whitespace-nowrap rounded-md px-1 text-[11px] font-semibold leading-5 tabular-nums ${TINY[g.tone]}`}>{g.text}</span>
        : <Pill key={g.key} tone={g.tone}>{g.text}</Pill>)}
    </span>);
}
const TINY = { green: 'bg-emerald-500/10 text-emerald-800', amber: 'bg-amber-500/10 text-amber-800', red: 'bg-red-500/10 text-red-700', neutral: 'bg-slate-500/10 text-slate-600' };
