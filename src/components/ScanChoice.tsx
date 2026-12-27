'use client';
// The answer to a scan on a picking screen (owner 23-12-2026): added, not here, or "which one?" with every piece the label can mean. A label that
// fits several is never picked by itself.
import { PeCode } from '@/components/PeCode';
import type { PeHint } from '@/lib/peNames';
import type { Asked } from '@/lib/scanAsk';
import type { OpenJob } from '@/lib/openJob';
import type { ScanHit } from '@/lib/scanResolve';

export interface ScanOption { key: string; no: string; hint?: PeHint; /** pieces · height · ct · place, and the route */ facts: string; pick: () => ScanReply }
export interface ScanReply { ok: boolean; text: string; choose?: ScanOption[]; /** close the camera */ done?: boolean; /** it is at the laser / polish now: its job under the answer (25-12-2026) */ job?: OpenJob }

/** what findScan / askScan found → pick it, ask, or say why not */
export function replyOf(f: Asked, option: (h: ScanHit) => ScanOption | null, none: string): ScanReply {
  const opts = f.hits.map(option).filter((x): x is ScanOption => !!x); const said = f.scan.said;
  if (f.lot && opts.length) return { ok: false, text: f.note!, choose: [{ ...opts[0], key: 'lot', facts: `${opts.length} ${opts.length === 1 ? 'pc' : 'pcs'} · the whole issued lot`,
    pick: () => { const r = opts.map((o) => o.pick()); const n = r.filter((x) => x.ok).length; return { ok: n > 0, text: n ? `Added ${n} ${n === 1 ? 'pc' : 'pcs'} of ${said}` : r[0].text }; } }] };
  if (f.sure && opts.length === 1) return opts[0].pick();
  if (opts.length) return { ok: false, text: f.note ?? (opts.length > 1 ? `${opts.length} share this code. Which one?` : `${said}: check that it is this one, then tap it.`), choose: opts };
  if (f.job) return { ok: false, text: `${said} is ${f.job.dept === 'laser' ? 'at the laser' : 'at polish'} now.`, job: f.job };
  return { ok: false, text: f.note ?? `${said}: ${none}` };
}

export default function ScanChoice({ options, onPick, onClose }: { options: ScanOption[]; onPick: (o: ScanOption) => void; onClose: () => void }) {
  return (
    <section aria-label="Which one?" className="mt-2 rounded-xl bg-white p-3 text-slate-900 ring-1 ring-slate-300">
      <ul className="max-h-[45vh] divide-y divide-slate-100 overflow-y-auto">{options.map((o) => (
        <li key={o.key}><button type="button" onClick={() => onPick(o)} className="flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left">
          <span className="min-w-0"><PeCode no={o.no} hint={o.hint} /><span className="block break-words text-sm text-slate-600">{o.facts}</span></span>
          <span className="shrink-0 font-semibold text-slate-900">Pick</span></button></li>))}</ul>
      <button type="button" onClick={onClose} className="mt-1 h-11 text-sm font-medium text-slate-600 underline">None of these</button>
    </section>);
}
