'use client';
// The Final Blocks label (owner 23-12-2026): Brother QL-820NWB, 62 × 28.9 mm, black on white. Left the faceted P with the company name, right the
// title, a thin line and "75 PCS | 547.055 CARATS". The printer cannot reach the edge of a die-cut label, so everything stays in the middle 58 × 22 mm.
// #fff / #000 on purpose: palette white / black turn over in dark mode, and a label is paper.
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { DEFAULT_TITLE, labelLine } from '@/lib/finalBlocks';

export const LABEL_MM = { w: 62, h: 28.9 };
const PT = 96 / 72;
/** text as large as fits its box: one line from `max` down to `min` pt, then (lines 2, 3) wrapped and smaller, down to `floor` pt, until it fits.
 *  One line past `min` keeps shrinking to `floor`. What still does not fit ends in "…": never a letter cut in half by the edge (PR 5B) */
export function Fit({ children, text, max, min, lines = 1, floor = 4, maxMm, className = '' }: { children?: ReactNode; text: string; max: number; min: number; lines?: 1 | 2 | 3; floor?: number; maxMm?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null); const cut = useRef<{ node: Text; was: string; now: string }[]>([]);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const fit = () => {
      const room = el.clientWidth; if (!room) return;
      for (const c of cut.current) if (c.node.data === c.now) c.node.data = c.was;   // a node React has since rewritten is left as it is
      cut.current = []; delete el.dataset.cut;
      const set = (pt: number, wrap: boolean) => { el.style.fontSize = `${pt}pt`; el.style.whiteSpace = wrap ? 'normal' : 'nowrap'; };
      set(max, false); const one = Math.floor(Math.min(max, max * (room / el.scrollWidth)) * 10) / 10;
      const tall = (maxMm ?? 99) * (96 / 25.4);
      let fits: () => boolean;
      if (one >= min || lines === 1) {
        fits = () => el.scrollWidth <= room;
        for (let pt = Math.max(one, floor); pt >= floor - 0.001; pt -= 0.1) { set(pt, false); if (fits()) return; }
        set(floor, false);
      } else {
        const ok = (pt: number) => el.scrollWidth <= room && el.scrollHeight <= Math.min(tall, pt * PT * 1.05 * lines + 1);
        for (let pt = lines === 3 ? min + 2 : min; pt >= floor; pt -= 0.25) { set(pt, true); if (ok(pt)) return; }
        set(floor, true); fits = () => ok(floor);
      }
      // too long at the smallest size: fewer letters and "…", as real letters (a CSS ellipsis or line-clamp is missing in the iPhone PDF)
      const nodes: Text[] = []; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) nodes.push(w.currentNode as Text);
      for (let k = nodes.length - 1; k >= 0 && !fits(); k--) {
        const node = nodes[k], was = node.data;
        for (let n = was.length - 1; n >= 0; n--) { node.data = `${was.slice(0, n).trimEnd()}…`; if (fits()) break; }
        if (!fits()) node.data = '';   // not even "…" fits: this part goes and the one before it ends in "…"
        cut.current.push({ node, was, now: node.data }); el.dataset.cut = '';
      }
    };
    fit(); void document.fonts?.ready.then(fit);
  }, [text, max, min, lines, floor, maxMm]);
  return <div ref={ref} className={`w-full [overflow-wrap:anywhere] ${className}`} style={{ lineHeight: 1.05 }}>{children ?? text}</div>;
}

/** `run`: the run and cycle of its blocks (owner 31-12-2026); a quick label has none */
export function PacketLabel({ title, pcs, carats, run }: { title: string; pcs: number | string; carats: string; run?: string | null }) {
  const t = (title.trim() || DEFAULT_TITLE).toUpperCase(); const [a, b] = labelLine(pcs, carats);
  return (
    <div className="label mx-auto box-border flex h-[28.9mm] w-[62mm] items-center gap-[1.6mm] overflow-hidden bg-[#fff] px-[2mm] py-[3.4mm] font-sans text-[#000]" aria-label={`Label: ${[t, run, a, b].filter(Boolean).join(', ')}`} role="img">
      <div className="flex h-full w-[19mm] shrink-0 flex-col items-center justify-between text-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- printed as is */}
        <img src="/logo-mark-print.svg" alt="" width={673} height={867} className="h-[15.4mm] w-auto" style={{ filter: 'none' }} data-label-logo />
        <div className="w-full"><Fit text="PEARL EXIM" max={8.2} min={5} className="font-extrabold" /><Fit text="LAB-GROWN DIAMONDS" max={5} min={3} className="mt-[0.4mm] font-bold" /></div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center text-center">
        <Fit text={t} max={20} min={11} lines={3} maxMm={run ? 10 : 12} className="font-black" />
        {run && <div data-run><Fit text={run} max={9} min={5} className="mt-[0.5mm] font-bold" /></div>}
        <div className={`${run ? 'my-[1mm]' : 'my-[1.8mm]'} h-0 w-full border-t-[0.3mm] border-[#000]`} data-divider />
        <Fit text={`${a} | ${b}`} max={12} min={5} className="font-extrabold tabular-nums">{a} <span className="font-normal">|</span> {b}</Fit>
      </div>
    </div>);
}
/** only the label goes to the printer, at its true size. The label is laid over the page and the page itself is cut to one label, so no
 *  leftover height (page padding, the room under the bottom bar) can push out a second, blank label. */
export const LABEL_PRINT_CSS = `@media print { header, nav, .no-print { display: none !important }
  html, body { margin: 0 !important; padding: 0 !important; width: ${LABEL_MM.w}mm; height: ${LABEL_MM.h - 0.2}mm !important; min-height: 0 !important; overflow: hidden !important; background: #fff !important }
  .label-paper { padding: 0 !important; margin: 0 !important; background: none !important; border-radius: 0 !important }
  .label, .label * { print-color-adjust: exact; -webkit-print-color-adjust: exact }
  .label { position: absolute; left: 0; top: 0; z-index: 1; background: #fff !important; margin: 0 !important; break-inside: avoid } [data-label-logo] { filter: none !important }
  @page { size: ${LABEL_MM.w}mm ${LABEL_MM.h}mm; margin: 0 } }`;
