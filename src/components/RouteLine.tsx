// "From: BOX-1 (Hold for laser) → To: Laser (name) · For: Separate" on every card that moves pieces (owner 23-12-2026). Never cut: it wraps.
import type { Route } from '@/lib/route';

export default function RouteLine({ r, className = 'text-sm' }: { r: Route; className?: string }) {
  return (
    <span className={`block break-words text-slate-600 ${className}`} data-route>
      From: <b className="font-semibold text-slate-900">{r.from}</b> → To: <b className="font-semibold text-slate-900">{r.to}</b>{r.purpose ? <> · For: <b className="font-semibold text-slate-900">{r.purpose}</b></> : null}
    </span>);
}
