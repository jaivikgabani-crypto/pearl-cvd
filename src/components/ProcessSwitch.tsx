'use client';
// Laser and Polish share one place in the phone's bottom bar (owner 09-12-2026 "combine laser and polish"):
// this switch at the top of each page moves between the two. Shown only to people who may open both.
// Smooth (owner 09-12-2026 "very jerky"): one white pill slides on a spring the moment you tap, then the page swaps in place
// (no page fade, data drawn from memory), so the switch never jumps.
import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSession } from '@/lib/session';

export const PROC_KEY = 'pearl-proc';
type K = 'laser' | 'polish';
let carry: number | null = null; let carryAt = 0;   // where the pill was (px) when the old page went away, so the new page continues the slide

export default function ProcessSwitch({ on }: { on: K }) {
  const { can } = useSession(); const router = useRouter();
  const [at, setAt] = useState<K>(on); const pill = useRef<HTMLSpanElement>(null);
  // leaving: remember the pill's place mid-slide; arriving: start there and spring on to the right side (no jump)
  useLayoutEffect(() => {
    const el = pill.current;
    if (el && carry !== null && Date.now() - carryAt < 1200) {
      const to = el.style.transform; el.style.transition = 'none'; el.style.transform = `translateX(${carry}px)`;
      void el.offsetWidth; el.style.transition = ''; el.style.transform = to;
    }
    carry = null;
    return () => { if (el && document.documentElement.hasAttribute('data-proc-swap')) { carry = new DOMMatrix(getComputedStyle(el).transform).m41; carryAt = Date.now(); } };
  }, []);
  useEffect(() => { setAt(on); }, [on]);
  const both = can('laser.view') && can('polish.work');
  useEffect(() => { if (both) router.prefetch(on === 'laser' ? '/polish' : '/laser'); }, [both, on, router]);
  if (!both) return null;
  const go = (k: K) => {
    if (k === at) return;
    setAt(k); document.documentElement.setAttribute('data-proc-swap', ''); try { localStorage.setItem(PROC_KEY, k); } catch { /* private mode */ }
    // let the pill start its slide, then swap the page under it
    setTimeout(() => router.push(`/${k}`, { scroll: false }), 140);
  };
  const item = (k: K, label: string) => (
    <a href={`/${k}`} aria-current={on === k ? 'page' : undefined} onClick={(e) => { e.preventDefault(); go(k); }}
      className={`relative z-10 flex h-10 flex-1 items-center justify-center rounded-full text-sm font-semibold transition-colors duration-200 ${at === k ? 'text-slate-900' : 'text-slate-600'}`}>{label}</a>);
  return (
    <nav aria-label="Laser or polish" className="no-print relative flex rounded-full bg-slate-900/5 p-1 lg:hidden">
      <span ref={pill} aria-hidden className="proc-pill absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-full bg-white shadow-sm ring-1 ring-slate-900/5"
        style={{ transform: at === 'polish' ? 'translateX(100%)' : 'none' }} />
      {item('laser', 'Laser')}{item('polish', 'Polish')}
    </nav>);
}
