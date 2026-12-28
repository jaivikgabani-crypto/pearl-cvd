'use client';
// A storage box as a person sees it everywhere: its icon on its role's colour (owner 28-12-2026), its name, and BOX-n as a small pill.
import { boxTitle, byRole, ROLE_COLOR, type BoxRole } from '@/lib/boxRole';

const FRAME = 'M4 8l2-4h12l2 4M4 8h16v12H4z';
const D: Record<BoxRole | 'any', string> = {
  hold_laser: `${FRAME}M10 11.5v5M14 11.5v5`, laser: 'M12 3v5M12 16v5M3 12h5M16 12h5M12 18a6 6 0 100-12 6 6 0 000 12zM12 12h.01',
  reject: `${FRAME}M9.5 11.5l5 5M14.5 11.5l-5 5`, ok: `${FRAME}M8.5 14l2.5 2.5 4.5-4.5`, loading: 'M12 3l9 4.5-9 4.5-9-4.5L12 3zM3 12l9 4.5 9-4.5M3 16.5L12 21l9-4.5', any: `${FRAME}M10 12h4` };
export type MarkBox = { box_no: string; name?: string | null; role?: BoxRole | null };
export const BoxIcon = ({ role, className = 'h-5 w-5' }: { role?: BoxRole | null; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`inline-block shrink-0 ${className}`}><path d={D[role ?? 'any']} /></svg>);
export default function BoxMark({ b, className = '' }: { b: MarkBox; className?: string }) {
  const name = boxTitle(b);
  const tint = b.role ? ROLE_COLOR[b.role].tint : null;
  return <span data-box-mark={b.role ?? 'any'} className={`inline-flex min-w-0 items-center gap-1.5 text-slate-800 ${className}`}>
    {tint ? <span data-box-colour className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${tint}`}><BoxIcon role={b.role} /></span> : <BoxIcon role={b.role} />}
    <span className="min-w-0 break-words font-semibold">{name}</span>{name !== b.box_no && <span className={`shrink-0 rounded-full px-1.5 text-[11px] font-medium ${tint ?? 'text-slate-500'}`}>{b.box_no}</span>}</span>;
}

/** choose ONE box by tapping it; nothing is chosen beforehand. `none`: also "keep it out" (value 'out') */
export function BoxPick({ boxes, value, usual, none, onChange, label = 'Which box?' }: { boxes: (MarkBox & { id: string })[]; value: string; /** box_no it is meant for */ usual?: string | null; none?: string; onChange: (id: string) => void; label?: string }) {
  const tile = (on: boolean) => `press flex min-h-14 items-center gap-2 rounded-xl border bg-white px-3 py-2 text-left text-sm ${on ? 'border-slate-900 ring-2 ring-inset ring-slate-900' : 'border-slate-300'}`;
  return <div role="radiogroup" aria-label={label} className="grid gap-2 sm:grid-cols-2">
    {[...boxes].sort(byRole).map((b) => <button key={b.id} type="button" role="radio" aria-checked={value === b.id} onClick={() => onChange(b.id)} className={`${tile(value === b.id)} ${b.role ? ROLE_COLOR[b.role].strip : ''}`}>
      <BoxMark b={b} className="flex-1" />{usual === b.box_no && <span className="shrink-0 text-xs text-slate-500">usual</span>}</button>)}
    {none && <button type="button" role="radio" aria-checked={value === 'out'} onClick={() => onChange('out')} className={`${tile(value === 'out')} font-semibold text-slate-800 sm:col-span-2`}>{none}</button>}</div>;
}
