// Seed Remove and Slice (owner 30-12-2026, PR #180): the cut in one small picture, once, over the first card. Before: the flat plate with the laser lines.
// After: what comes off it. Colours are palette classes, so it reads in both themes.
export default function CutPlan({ slices, um, main, avg }: { /** slices per block; 0 = Seed Remove */ slices: number; /** target µm of a seed */ um: number | null; /** the main block remains */ main?: boolean; avg?: number | null }) {
  const top = main ? 36 : 16; const h = slices ? Math.max(92, top + slices * 13) : 78; const ys = Array.from({ length: slices }, (_, k) => top + k * 13);
  const cuts = slices ? ys.map((_, k) => 72 - Math.round(((k + 1) * 560) / (slices + 1)) / 10) : [60]; const target = um ? `${um} µm` : '';
  // one path per colour keeps the drawing under 1 KiB
  const box = (x: number, y: number, w: number, tall: number) => `M${x} ${y}h${w}v${tall}h-${w}z`;
  return (
    <section aria-label="Cut plan" className="mx-auto rounded-2xl bg-white fill-slate-600 p-3 text-[10px] font-semibold shadow-sm">
      <svg viewBox={`0 0 320 ${h}`} role="img" aria-label={slices ? `Cut plan: each block into ${slices} slices${target && ` of ${target}`}${main ? ', the main block remains' : ''}` : `Cut plan: the seed${target && ` of ${target}`} comes off the block`} className="mx-auto w-full max-w-sm">
        <path d={box(4, 16, 112, 56) + (slices ? (main ? box(148, 16, 96, 17) : '') : box(148, 16, 96, 40))} className="fill-slate-200 stroke-slate-500" />
        <path d={cuts.map((y) => `M0 ${y}h120`).join('')} strokeDasharray="5 3" className="stroke-amber-500" />
        <path d="M123 44h18m-5-4 5 4-5 4" fill="none" className="stroke-slate-500" />
        <path d={slices ? ys.map((y) => box(148, y, 96, 11)).join('') : box(148, 62, 96, 12)} className="fill-emerald-200 stroke-emerald-600" />
        <text x="4" y="10">Before</text><text x="148" y="10">After</text>
        <g textAnchor="middle">
          {!slices && <text x="196" y="39">Block</text>}
          {main && slices > 0 && <text x="196" y="28">Main</text>}
          {ys.map((y, k) => <text key={k} x="196" y={y + 9}>{k + 1}</text>)}
          {slices > 0 && !!avg && <text x="60" y="86">avg {avg} µm</text>}
        </g>
        <text x="249" y={slices ? top + (slices * 13) / 2 + 3 : 71}>{slices ? target : `Seed ${target}`}</text>
      </svg>
    </section>);
}
