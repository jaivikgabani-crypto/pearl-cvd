'use client';
// The one "Find" box of a day's screen (owner 31-12-2026): the list under it narrows while typing (lib/search.ts says what matches).
export default function Find({ value, onChange, label = 'Find on this screen' }: { value: string; onChange: (v: string) => void; label?: string }) {
  return <input type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} aria-label={label} placeholder="Find: PKT, run, piece, pcs, ct, height"
    value={value} onChange={(e) => onChange(e.target.value)} className="no-print h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base" />;
}
