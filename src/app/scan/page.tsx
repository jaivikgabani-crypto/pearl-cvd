'use client';
import { Page } from '@/components/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import Scanner from '@/components/Scanner';
import { useTouch } from '@/lib/device';
import { normalizeScan, parseLabel } from '@/lib/shortcode';

export default function Scan() {
  const router = useRouter(); const [q, setQ] = useState(''); const [found, setFound] = useState(false); const touchDevice = useTouch(); const [noCam, setNoCam] = useState(false); const touch = touchDevice === null ? null : touchDevice && !noCam;
  useEffect(() => { router.prefetch('/piece'); }, [router]);
  // the label QR already holds the number, carats and size: hand them on so the piece page shows them instantly
  const open = (code: string, raw: string) => {
    const l = parseLabel(raw); const qs = new URLSearchParams({ q: code });
    if (l?.no) qs.set('no', l.no); if (l?.ct) qs.set('ct', l.ct); if (l?.dims) qs.set('d', l.dims);
    router.push(`/piece?${qs}`);
  };
  return (
    <Page title="Scan a piece">
      {touch === null ? null : touch ? <Scanner paused={found} onNoCamera={() => setNoCam(true)} onCode={(c, raw) => { setFound(true); open(c, raw); }} />
        : <p className="rounded-2xl bg-white p-4 text-slate-600 shadow-sm">🔫 Scan the label with the <b>barcode gun</b>, or type the code and press Enter.</p>}
      <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) open(normalizeScan(q), q); }} className="flex gap-2">
        <input className="h-12 flex-1 rounded-xl border border-slate-300 px-3" placeholder="Scan or type code" value={q} onChange={(e) => setQ(e.target.value)}
          autoFocus={touch === false} onBlur={(e) => { if (touch === false) setTimeout(() => e.target.focus(), 0); }} aria-label="Code" />
        <button className="h-12 rounded-xl bg-slate-900 px-5 font-semibold text-white">Open</button>
      </form>
    </Page>
  );
}
