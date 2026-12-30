'use client';
// Seed Remove and Slice (owner 30-12-2026, PR #180): what is on the bench, in a header that gets out of the way. Scrolling down takes it off the screen,
// a deliberate scroll up brings it back, and while a box is being filled it stays off (no pop, no bounce, as in PR #179). Only transform moves; its
// place in the page never changes. It replaces the pinned work bar on these jobs.
import { useEffect, useRef } from 'react';
import { PeCode } from '@/components/PeCode';
import LotTitle, { laserLot } from '@/components/LotTitle';
import { go, emptyBox } from '@/components/laser/BlockCards';
import type { LaserInput, LaserJob } from '@/lib/laser';
import { cardDone } from '@/lib/laserCard';
import { type LotForm, type LotPiece, rowOf } from '@/lib/laserLot';
import { aimsOf, inOrder } from '@/lib/laserRules';
import { hRange } from '@/lib/polishSend';

/** how far up, in one go, brings the header back */
const REVEAL = 24;
const BOX = 'input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, select';
const typing = () => document.documentElement.hasAttribute('data-kb') || !!document.activeElement?.matches(BOX);

/** marks the header `data-stuck` (the page has scrolled past its place) and `data-gone` (off the screen); globals.css moves it */
function useScrollAway() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let last = window.scrollY, up = 0, back = false, quiet = 0, raf = 0, timer = 0;
    const apply = () => {
      const el = ref.current, home = el?.parentElement; if (!el || !home) return;
      const top = parseFloat(getComputedStyle(el).top) || 0, at = home.getBoundingClientRect().top, busy = typing();
      const past = at + el.offsetHeight < top; if (!past) back = false;
      const gone = busy ? at < top : past && !back;
      el.toggleAttribute('data-stuck', at < top); el.toggleAttribute('data-still', busy); el.toggleAttribute('data-gone', gone); el.inert = gone;
    };
    const onScroll = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => {
      // the rubber band at the ends of the page is not a scroll
      const y = Math.max(0, Math.min(window.scrollY, document.documentElement.scrollHeight - window.innerHeight)); const d = y - last; last = y;
      if (typing() || performance.now() < quiet) { up = 0; back = false; }   // the page moving for a box or the keyboard is not the person asking
      else if (d < 0) { up -= d; if (up >= REVEAL) back = true; }
      else if (d > 2) { up = 0; back = false; }
      apply(); }); };
    // a box only: a button takes the focus too when pressed, and the header must not leave from under the finger
    const onIn = () => { if (!typing()) return; up = 0; back = false; apply(); };
    const onOut = (e: FocusEvent) => { if (!(e.target as Element).matches(BOX)) return; quiet = performance.now() + 600; clearTimeout(timer); timer = window.setTimeout(apply, 150); };
    apply();
    window.addEventListener('scroll', onScroll, { passive: true }); document.addEventListener('focusin', onIn); document.addEventListener('focusout', onOut);
    return () => { window.removeEventListener('scroll', onScroll); document.removeEventListener('focusin', onIn); document.removeEventListener('focusout', onOut); cancelAnimationFrame(raf); clearTimeout(timer); };
  }, []);
  return ref;
}

interface Props { job: LaserJob; /** the lot */ pieces: LaserInput[]; f: LotForm; /** the pieces that go now */ list: LotPiece[]; /** ct issued for them */ ct: number | null; last: { current: string } }
export default function LotHeader({ job, pieces, f, list, ct, last }: Props) {
  const ref = useScrollAway();
  const done = list.filter((p) => cardDone(job, p, rowOf(f, p))).length; const all = done === list.length;
  const choc = pieces.find((i) => i.piece_type === 'chocolate');
  const ht = hRange(list.map((p) => p.before ?? 0).filter(Boolean))?.avg;
  const { face, seed, slices } = aimsOf(job);
  const aims = [face ? `To ${face} µm` : '', seed ? `Seed ${seed} µm` : '', slices ? `${slices} slices` : ''].filter(Boolean);
  const next = () => {
    const at = list.findIndex((p) => last.current.startsWith(`${p.key}:`));
    const p = [...list.slice(at + 1), ...list.slice(0, at + 1)].find((x) => !cardDone(job, x, rowOf(f, x))); if (p) go(emptyBox(job, p, rowOf(f, p)));
  };
  return (
    <div ref={ref} role="region" aria-label="Required work" className="lot-head lg-bar ui-hair sticky z-30 rounded-2xl border px-3 py-2 text-sm print:static">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-base">{choc ? <PeCode no={choc.piece_no} hint={choc} /> : <LotTitle lot={laserLot(job, pieces)} />}</p>
          <p className="text-slate-600 tabular-nums">{list.length} pcs{ct != null ? ` · ${Number(ct).toFixed(2)} ct` : ''}{ht ? ` · avg ${Math.round(ht * 1000)} µm` : ''}</p>
        </div>
        <button type="button" onClick={next} disabled={all} aria-label={`${done} of ${list.length} done${all ? '' : ': go to the next block'}`} className="press h-11 shrink-0 whitespace-nowrap rounded-xl px-3 font-bold tabular-nums ring-1 ring-inset ring-slate-300">
          {done}/{list.length} {all ? '✓' : '· Next'}</button>
      </div>
      <p className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 border-t border-slate-200 pt-1"><b>{inOrder(job.processes ?? []).join(' + ')}</b>
        <span className="flex flex-wrap gap-x-3 font-semibold tabular-nums">{aims.map((a) => <span key={a} className="whitespace-nowrap">{a}</span>)}</span></p>
    </div>);
}
