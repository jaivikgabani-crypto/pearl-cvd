'use client';
// The words of a piece label on /labels (PR 5B): they are made smaller until every line is on the paper. Before, a long code with a batch
// badge, a packet and a size pushed the last lines (REJECT among them) off the label with no sign of it. What cannot be made to fit says so.
import { type ReactNode, useLayoutEffect, useRef } from 'react';

const SMALLEST = 0.6;

export default function FitColumn({ children, onFit }: { children: ReactNode; /** false = it does not fit even at the smallest: this label must not print */ onFit: (ok: boolean) => void }) {
  const outer = useRef<HTMLDivElement>(null); const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    let live = true;
    const fit = () => {
      const o = outer.current, el = inner.current; if (!live || !o || !el || !o.clientHeight) return;
      for (let k = 1; k >= SMALLEST - 0.001; k -= 0.05) {
        el.style.width = `${100 / k}%`; el.style.transform = k < 0.999 ? `scale(${k})` : '';
        if (el.offsetHeight * k <= o.clientHeight - 2 && el.scrollWidth <= el.clientWidth + 1) return onFit(true);
      }
      onFit(false);
    };
    fit(); void document.fonts?.ready.then(fit);
    return () => { live = false; };
  });
  return (
    <div ref={outer} className="flex min-w-0 flex-1 items-center self-stretch overflow-hidden">
      <div ref={inner} className="shrink-0 origin-left leading-tight">{children}</div>
    </div>);
}
