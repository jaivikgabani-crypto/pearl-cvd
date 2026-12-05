'use client';
// Shows the save confirmations (see lib/saved.ts):
//  · big: a full-screen card with a drawn tick, title and what was saved; closes by itself or on tap
//  · small: a toast above the bottom bar
//  · field tick: when a typed box is left with a new value, a small green ✓ appears at its right edge
import { useEffect, useState } from 'react';
import { ACK_KEY, type Ack } from '@/lib/saved';

const SKIP = new Set(['checkbox', 'radio', 'file', 'range', 'search', 'button', 'submit', 'hidden', 'color']);

function tickField(el: HTMLElement) {
  const r = el.getBoundingClientRect(); if (!r.width || !r.height) return;
  el.classList.remove('field-ok'); void el.offsetWidth; el.classList.add('field-ok');
  const t = document.createElement('span'); t.className = 'field-tick'; t.textContent = '✓'; t.setAttribute('aria-hidden', 'true');
  const box = el.closest('span,div') as HTMLElement | null; const rr = box && box.getBoundingClientRect().width - r.width < 120 ? box.getBoundingClientRect() : r;
  t.style.left = `${rr.right - 14 + window.scrollX}px`; t.style.top = `${rr.top - 9 + window.scrollY}px`;   // a badge on the top-right corner of the box
  document.body.appendChild(t); setTimeout(() => { t.remove(); el.classList.remove('field-ok'); }, 1400);
}

export default function SavedAck() {
  const [big, setBig] = useState<(Ack & { k: number; online: boolean }) | null>(null);
  const [small, setSmall] = useState<(Ack & { k: number }) | null>(null);

  useEffect(() => {
    const onSaved = (e: Event) => {
      const a = (e as CustomEvent<Ack>).detail;
      try { navigator.vibrate?.(a.level === 'big' ? [40, 60, 40] : 30); } catch { /* not supported */ }
      if (a.level === 'big') { setSmall(null); setBig({ ...a, k: Date.now(), online: navigator.onLine }); }
      else setSmall({ ...a, k: Date.now() });
    };
    const onChange = (e: Event) => {
      const t = e.target as HTMLElement;
      if (!(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement)) return;
      if (t.closest('[data-no-ack]') || (t instanceof HTMLInputElement && SKIP.has(t.type))) return;
      const hint = `${t.getAttribute('placeholder') ?? ''} ${t.getAttribute('aria-label') ?? ''}`.toLowerCase();
      if (hint.includes('search') || hint.includes('find') || !t.value) return;
      tickField(t);
    };
    try {   // a card saved just before a page reload (offline navigation)
      const kept = JSON.parse(sessionStorage.getItem(ACK_KEY) ?? 'null') as (Ack & { at: number }) | null;
      if (kept && Date.now() - kept.at < 4000) setBig({ ...kept, k: kept.at, online: navigator.onLine }); else sessionStorage.removeItem(ACK_KEY);
    } catch { /* storage blocked */ }
    window.addEventListener('pearl-saved', onSaved); document.addEventListener('change', onChange, true);
    return () => { window.removeEventListener('pearl-saved', onSaved); document.removeEventListener('change', onChange, true); };
  }, []);
  const close = () => { setBig(null); try { sessionStorage.removeItem(ACK_KEY); } catch { /* storage blocked */ } };
  useEffect(() => { if (!big) return; const t = setTimeout(close, Math.max(1200, 2600 - (Date.now() - big.k))); return () => clearTimeout(t); }, [big]);
  useEffect(() => { if (!small) return; const t = setTimeout(() => setSmall(null), 2000); return () => clearTimeout(t); }, [small]);

  return (<>
    {small && <div key={small.k} role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center px-4 lg:bottom-8">
      <span className="inline-flex animate-[slidein_.25s_ease-out] items-center gap-2 rounded-full bg-emerald-700 px-4 py-2.5 font-semibold text-white shadow-lg">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-sm text-emerald-700">✓</span>{small.title}{small.sub && <span className="font-normal opacity-90">· {small.sub}</span>}</span>
    </div>}
    {big && <div key={big.k} role="alertdialog" aria-live="assertive" aria-label={`${big.title} · saved`} onClick={close}
      className="fixed inset-0 z-[70] flex animate-[fadein_.2s_ease-out] items-center justify-center bg-slate-900/50 p-6 backdrop-blur-sm">
      <div className="w-full max-w-sm animate-[popin_.35s_cubic-bezier(.2,1.4,.4,1)] rounded-3xl bg-white p-7 text-center shadow-2xl">
        <svg viewBox="0 0 52 52" className="mx-auto h-24 w-24" aria-hidden="true">
          <circle cx="26" cy="26" r="24" fill="#059669" className="origin-center animate-[popin_.4s_ease-out]" />
          <path d="M15 27 l7 7 l15 -16" fill="none" stroke="white" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" className="ack-draw" />
        </svg>
        <p className="mt-4 text-2xl font-bold text-slate-900">{big.title}</p>
        {big.sub && <p className="mt-1 text-slate-600">{big.sub}</p>}
        <p className="mt-4 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
          {big.online ? 'Saved · sending to the server now' : 'Saved on this phone · it will send when internet is back'}</p>
        <p className="mt-3 text-xs text-slate-400">Tap anywhere to close</p>
      </div>
    </div>}
  </>);
}
