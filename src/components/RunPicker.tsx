'use client';
// Run name is picked, never typed (owner 12-12-2026: no spelling mistakes): month · run no. on that machine that month · year.
// The value keeps the standard stored form, e.g. "NOV02-26".
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const NAME = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "NOV02-26" (also "nov 2 26", "Nov02-2026") → parts; null when it is not a standard run name. */
export function parseRun(v: string | null | undefined): { mon: number; no: number; yy: number } | null {
  const m = (v ?? '').trim().toUpperCase().match(/^([A-Z]{3})\s*-?\s*(\d{1,2})\s*[-/ ]\s*(\d{2}|\d{4})$/);
  if (!m) return null; const mon = MON.indexOf(m[1]); const no = Number(m[2]); const yy = Number(m[3]) % 100;
  return mon < 0 || no < 1 ? null : { mon, no, yy };
}
export const runValue = (p: { mon: number; no: number; yy: number }) => `${MON[p.mon]}${String(p.no).padStart(2, '0')}-${String(p.yy).padStart(2, '0')}`;

export default function RunPicker({ value, onChange, fallback }: { value: string; onChange: (v: string) => void; fallback: string }) {
  const today = new Date(); const nowYY = today.getUTCFullYear() % 100;
  const p = parseRun(value) ?? parseRun(fallback) ?? { mon: today.getUTCMonth(), no: 1, yy: nowYY };
  const set = (q: Partial<typeof p>) => onChange(runValue({ ...p, ...q }));
  const sel = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-2 text-base font-semibold text-slate-900';
  return (
    <div className="grid grid-cols-[1.2fr_1fr_1fr] gap-2" role="group" aria-label="Run name">
      <label className="block text-xs font-medium text-slate-600">Month
        <select className={`${sel} mt-1`} value={p.mon} onChange={(e) => set({ mon: Number(e.target.value) })} aria-label="Run month">
          {NAME.map((n, i) => <option key={n} value={i}>{n}</option>)}</select></label>
      <label className="block text-xs font-medium text-slate-600">Run no.
        <select className={`${sel} mt-1 tabular-nums`} value={p.no} onChange={(e) => set({ no: Number(e.target.value) })} aria-label="Run number">
          {Array.from({ length: Math.max(31, p.no) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{String(n).padStart(2, '0')}</option>)}</select></label>
      <label className="block text-xs font-medium text-slate-600">Year
        <select className={`${sel} mt-1 tabular-nums`} value={p.yy} onChange={(e) => set({ yy: Number(e.target.value) })} aria-label="Run year">
          {[...new Set([nowYY - 1, nowYY, nowYY + 1, p.yy])].sort().map((y) => <option key={y} value={y}>’{String(y).padStart(2, '0')}</option>)}</select></label>
    </div>);
}
