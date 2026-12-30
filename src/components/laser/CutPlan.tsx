// Seed Remove and Slice (owner 30-12-2026, PR #180): the cut in one small picture, once, over the first card. Before: the flat plate with the laser lines.
// After: what comes off it. Colours are palette classes, so it reads in both themes.
export default function CutPlan({ slices, um, main, avg }: { /** slices per block; 0 = Seed Remove */ slices: number; /** target µm of a seed */ um: number | null; /** the main block remains */ main?: boolean; avg?: number | null }) {
  const top = main ? 36 : 16; const h = slices ? Math.max(92, top + slices * 13) : 78;
  const cuts = slices ? Array.from({ length: slices }, (_, k) => 72 - Math.round(((k + 1) * 560) / (slices + 1)) / 10) : [60];
  const green = 'fill-emerald-200 stroke-emerald-600'; const target = um ? `${um} µm` : '';
  return (
    <section aria-label="Cut plan" className="rounded-2xl bg-white p-3 shadow-sm">
      <svg viewBox={`0 0 320 ${h}`} role="img" aria-label={slices ? `Cut plan: each block into ${slices} slices${target && ` of ${target}`}${main ? ', the main block remains' : ''}` : `Cut plan: the seed${target && ` of ${target}`} comes off the block`} className="mx-auto block w-full max-w-sm fill-slate-600 text-[10px] font-semibold">
        <text x="4" y="10">Before</text><text x="148" y="10">After</text>
        <rect x="4" y="16" width="112" height="56" rx="2" className="fill-slate-200 stroke-slate-500" />
        <path d={cuts.map((y) => `M0 ${y}h120`).join('')} strokeDasharray="5 3" strokeWidth="1.5" className="stroke-amber-500" />
        <path d="M123 44h18m-5-4 5 4-5 4" fill="none" strokeWidth="1.5" className="stroke-slate-500" />
        {slices ? <>
          {main && <><rect x="148" y="16" width="104" height="17" rx="2" className="fill-slate-200 stroke-slate-500" /><text x="200" y="28" textAnchor="middle">Main</text></>}
          {cuts.map((_, k) => <g key={k}><rect x="148" y={top + k * 13} width="104" height="11" rx="1" className={green} /><text x="200" y={top + k * 13 + 9} textAnchor="middle" className="fill-emerald-900">{k + 1}</text></g>)}
          <text x="258" y={top + (slices * 13) / 2 + 3}>{target}</text>
          {!!avg && <text x="60" y="86" textAnchor="middle">avg {avg} µm</text>}
        </> : <>
          <rect x="148" y="16" width="104" height="40" rx="2" className="fill-slate-200 stroke-slate-500" /><text x="200" y="39" textAnchor="middle">Block</text>
          <rect x="148" y="62" width="104" height="12" rx="1" className={green} /><text x="258" y="71">Seed {target}</text>
        </>}
      </svg>
    </section>);
}
