// One icon per machine action (owner 14-12-2026: "add icons, the reading tasks confuse the user; with an icon they recognise what they are doing").
// Same look as the More page icons: a tinted rounded square, palette classes only (both themes).
const P: Record<string, string> = {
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
};
const T: Record<string, string> = {
  reading: 'bg-sky-50 text-sky-700', run: 'bg-indigo-50 text-indigo-700', end: 'bg-rose-50 text-rose-700', defect: 'bg-amber-50 text-amber-700',
  photos: 'bg-violet-50 text-violet-700', result: 'bg-indigo-50 text-indigo-700', history: 'bg-slate-100 text-slate-700', back: 'bg-emerald-50 text-emerald-700',
  part: 'bg-orange-50 text-orange-700', repair: 'bg-orange-50 text-orange-700', down: 'bg-rose-50 text-rose-700', checklist: 'bg-emerald-50 text-emerald-700',
  start: 'bg-emerald-50 text-emerald-700', load: 'bg-sky-50 text-sky-700', pre: 'bg-cyan-50 text-cyan-700', floor: 'bg-slate-100 text-slate-700',
};
export type ActKind = keyof typeof P;
/** `onDark`: on the dark main button, a light glass square instead of the tint */
export default function ActIcon({ k, onDark }: { k: string; onDark?: boolean }) {
  return <span aria-hidden className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${onDark ? 'bg-white/15 text-white' : T[k] ?? T.floor}`}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5"><path d={P[k] ?? P.floor} /></svg></span>;
}
