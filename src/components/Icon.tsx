// THE icons of the app (owner 24-12-2026): one stroke shape and one soft tint per kind of place or job, so a tile is known before it is read.
// Used by Today, the desks, More and the machine actions (ActIcon). Palette classes only, so light and dark both read well.
import type { ReactNode } from 'react';

const P: Record<string, string> = {
  // places
  machines: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z',
  heat: 'M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM4 16h4v4H4zM10 16h4v4h-4zM16 16h4v4h-4z',
  batches: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5',
  laser: 'M12 2v6M12 16v6M2 12h6M16 12h6M12 12l7-7M12 12l-7 7',
  polish: 'M4 15h16M6 15l1.5-6h9L18 15M8 19h8M12 5v4',
  stock: 'M3 7l9-4 9 4-9 4-9-4zM3 7v10l9 4 9-4V7M12 11v10',
  dashboard: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  economics: 'M7 4h10M7 8.5h10M7 13h2.5a4.5 4.5 0 000-9M7 13l7 7',
  utilities: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z',
  cylinders: 'M9 3h6M10 3v3M14 3v3M7 9a5 5 0 0110 0v10a2 2 0 01-2 2H9a2 2 0 01-2-2V9z',
  boxes: 'M3 8l9-5 9 5v8l-9 5-9-5V8zM3 8l9 5 9-5M12 13v8',
  maintenance: 'M14.7 6.3a4 4 0 00-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 005.4-5.4l-2.5 2.5-2.4-.6-.6-2.4 2.5-2.5z',
  scan: 'M4 7V5a1 1 0 011-1h2M17 4h2a1 1 0 011 1v2M20 17v2a1 1 0 01-1 1h-2M7 20H5a1 1 0 01-1-1v-2M7 12h10',
  final: 'M6 3h12l3 6-9 12L3 9l3-6zM3 9h18M9 3l3 18M15 3l-3 18',
  vault: 'M4 4h16v14H4zM7 18v2M17 18v2M12 14a3 3 0 100-6 3 3 0 000 6zM12 8V6.5M12 14v1.5M9 11H7.5M15 11h1.5',
  transfers: 'M7 7h13l-4-4M17 17H4l4 4',
  hold: 'M8 11V6a4 4 0 018 0v5M5 11h14v10H5z',
  override: 'M12 3l8 3v6c0 4.5-3.3 7.8-8 9-4.7-1.2-8-4.5-8-9V6l8-3zM12 8.5v4M12 16h.01',
  sync: 'M20 11a8 8 0 00-14.9-3M4 4v4h4M4 13a8 8 0 0014.9 3M20 20v-4h-4',
  help: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9a2.5 2.5 0 015 .5c0 1.5-2.5 2-2.5 3.5M12 17h.01',
  admin: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12a7 7 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 00-2-1.2L14 3h-4l-.5 2.6a7 7 0 00-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 005 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 002 1.2L10 21h4l.5-2.6a7 7 0 002-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z',
  receive: 'M12 3v12M7 10l5 5 5-5M4 21h16',
  person: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
  signout: 'M14 4H5v16h9M10 12h11M17 8l4 4-4 4',
  // set-up
  people: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M16 4.5a3.5 3.5 0 010 6.5M18 14.2a6.5 6.5 0 013.5 5.8',
  reactor: 'M7 3h10M8 3v4h8V3M5 7h14v9a4 4 0 01-4 4H9a4 4 0 01-4-4V7zM9 12.5c1-1.5 2-1.5 3 0s2 1.5 3 0',
  devices: 'M4 5h11v8H4zM2 16h11M17 9h4v11h-4zM19 17.5h.01',
  parties: 'M4 21V6l7-3v18M11 9h9v12M2 21h20M7 9h.01M7 13h.01M7 17h.01M15 13h.01M15 17h.01',
  forms: 'M12 20a8 8 0 118-8M12 12l4-4M12 12h.01M16 17h6M19 14v6',
  import: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3M20 6v5M4 12c0 1.7 3.6 3 8 3M18 14v7M15 18l3 3 3-3',
  purchase: 'M3 4h2.5l2.5 11h10l2.5-8H6.5M9.5 20.5a1.2 1.2 0 100-2.4 1.2 1.2 0 000 2.4zM17 20.5a1.2 1.2 0 100-2.4 1.2 1.2 0 000 2.4z',
  labels: 'M3 12V4h8l10 10-8 8L3 12zM7.5 8.5h.01',
  print: 'M7 9V3h10v6M7 17H4V9h16v8h-3M7 14h10v7H7z',
  // machine actions
  reading: 'M9 3h6v3H9zM7 4.5H5V21h14V4.5h-2M9 11h6M9 15h6M9 19h3',
  run: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  end: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9 9h6v6H9z',
  defect: 'M12 3l10 18H2L12 3zM12 10v4M12 17.5h.01',
  photos: 'M4 8h3l2-3h6l2 3h3v12H4zM12 17a3.5 3.5 0 100-7 3.5 3.5 0 000 7z',
  result: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  history: 'M3 12a9 9 0 109-9 9 9 0 00-7 3.3M3 4v4h4M12 7v5l3 2',
  back: 'M12 21a9 9 0 100-18 9 9 0 000 18zM8 12l3 3 5-6',
  part: 'M14.7 6.3a4 4 0 00-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 005.4-5.4l-2.5 2.5-2.4-.6-.6-2.4 2.5-2.5z',
  repair: 'M2 6h12v10H2zM14 9h4l4 4v3h-8M6 20a2 2 0 100-4 2 2 0 000 4zM18 20a2 2 0 100-4 2 2 0 000 4z',
  down: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 8v5M12 16.5h.01',
  checklist: 'M10 6h10M10 12h10M10 18h10M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17',
  start: 'M7 4l13 8-13 8V4z',
  load: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5',
  pre: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4',
  floor: 'M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z',
  // what an alert is about (lib/command.ts)
  gap: 'M12 21a8 8 0 100-16 8 8 0 000 16zM12 9v4l2.5 2M9 2h6',
  rp: 'M2 12h3l2.5-7 4 14 3.5-10 2 3h5',
  idle: 'M12 21a9 9 0 100-18 9 9 0 000 18zM10 9v6M14 9v6',
  overdue: 'M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9s8 4 8 9',
  handover: 'M3 8h11l-3-3M21 16H10l3 3M17 8h4M3 16h4',
  growth: 'M3 17l6-6 4 4 8-9M15 6h6v6',
};
const SLATE = 'bg-slate-100 text-slate-700';
const T: Record<string, string> = {
  machines: 'bg-emerald-50 text-emerald-700', heat: 'bg-emerald-50 text-emerald-700', reactor: 'bg-emerald-50 text-emerald-700', run: 'bg-indigo-50 text-indigo-700', start: 'bg-emerald-50 text-emerald-700',
  batches: 'bg-slate-500/10 text-slate-900', load: 'bg-slate-500/10 text-slate-900', reading: 'bg-slate-500/10 text-slate-900', scan: 'bg-slate-500/10 text-slate-900', devices: 'bg-slate-500/10 text-slate-900',
  laser: 'bg-violet-50 text-violet-700', photos: 'bg-violet-50 text-violet-700', vault: 'bg-violet-50 text-violet-700', parties: 'bg-violet-50 text-violet-700', polish: 'bg-fuchsia-50 text-fuchsia-700', labels: 'bg-fuchsia-50 text-fuchsia-700',
  stock: 'bg-amber-50 text-amber-700', boxes: 'bg-amber-50 text-amber-700', receive: 'bg-amber-50 text-amber-700', defect: 'bg-amber-50 text-amber-700', override: 'bg-amber-50 text-amber-700', purchase: 'bg-emerald-50 text-emerald-700',
  dashboard: 'bg-indigo-50 text-indigo-700', result: 'bg-indigo-50 text-indigo-700', final: 'bg-indigo-50 text-indigo-700', people: 'bg-indigo-50 text-indigo-700', growth: 'bg-emerald-50 text-emerald-700', economics: 'bg-emerald-50 text-emerald-700',
  utilities: 'bg-cyan-50 text-cyan-700', cylinders: 'bg-cyan-50 text-cyan-700', forms: 'bg-cyan-50 text-cyan-700', pre: 'bg-cyan-50 text-cyan-700',
  maintenance: 'bg-orange-50 text-orange-700', part: 'bg-orange-50 text-orange-700', repair: 'bg-orange-50 text-orange-700',
  hold: 'bg-rose-50 text-rose-700', end: 'bg-rose-50 text-rose-700', down: 'bg-rose-50 text-rose-700', signout: 'bg-rose-50 text-rose-700',
  sync: 'bg-emerald-50 text-emerald-700', back: 'bg-emerald-50 text-emerald-700', checklist: 'bg-emerald-50 text-emerald-700', admin: 'ui-solid',
};
/** the tint says how urgent it is instead of what it is */
const TONE = { red: 'bg-red-500/10 text-red-700', amber: 'bg-amber-400/25 text-amber-900', green: 'bg-emerald-500/10 text-emerald-800', blue: 'bg-sky-500/10 text-sky-800', violet: 'bg-violet-500/10 text-violet-800' } as const;
export type IconTone = keyof typeof TONE;
export const ICONS = Object.keys(P);

/** the bare stroke shape, in the colour of the text around it */
export const Glyph = ({ k, className = 'h-5 w-5' }: { k: string; className?: string }) =>
  <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`}><path d={P[k] ?? P.floor} /></svg>;

/** the shape on its tinted square: the lead of a row or the top of a tile. `onDark`: on the dark main button, a light glass square */
export default function Icon({ k, tone, onDark }: { k: string; tone?: IconTone | 'neutral'; onDark?: boolean }): ReactNode {
  return <span aria-hidden data-icon={k} className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${onDark ? 'bg-white/15 text-white' : tone && tone !== 'neutral' ? TONE[tone] : T[k] ?? SLATE}`}><Glyph k={k} /></span>;
}
