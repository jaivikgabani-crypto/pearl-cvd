'use client';
// The "taken" note for one-at-a-time entry (owner 05-12-2026): after Next, the value just entered stays in view with a drawn tick
// until the next one is saved, so the operator knows it was taken and a new piece is up. Many-box forms do not use it.
export default function StepSaved({ text, k }: { text: string; k: number }) {
  return (
    <span key={k} role="status" aria-live="polite"
      className="inline-flex animate-[slidein_.25s_ease-out] items-center gap-2 rounded-full bg-emerald-700 py-1 pl-1 pr-3 text-sm font-semibold text-white shadow-sm">
      <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="11" fill="white" />
        <path d="M7 12.5l3 3 7-7" fill="none" stroke="#059669" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="step-draw" />
      </svg>
      {text}
    </span>);
}
