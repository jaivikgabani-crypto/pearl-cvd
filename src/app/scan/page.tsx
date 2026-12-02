'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import Scanner from '@/components/Scanner';
import { useTouch } from '@/lib/device';
import { normalizeScan } from '@/lib/shortcode';

export default function Scan() {
  const router = useRouter(); const [q, setQ] = useState(''); const [found, setFound] = useState(false); const touchDevice = useTouch(); const [noCam, setNoCam] = useState(false); const touch = touchDevice === null ? null : touchDevice && !noCam;
  return (
    <main className="mx-auto max-w-md space-y-4 p-4">
      <h1 className="text-xl font-bold">Scan a piece</h1>
      {touch === null ? null : touch ? <Scanner paused={found} onNoCamera={() => setNoCam(true)} onCode={(c) => { setFound(true); router.push(`/piece?q=${encodeURIComponent(c)}`); }} />
        : <p className="rounded-2xl bg-white p-4 text-slate-600 shadow-sm">🔫 Scan the label with the <b>barcode gun</b>, or type the code and press Enter.</p>}
      <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`/piece?q=${encodeURIComponent(normalizeScan(q))}`); }} className="flex gap-2">
        <input className="h-12 flex-1 rounded-xl border border-slate-300 px-3" placeholder="Scan or type code" value={q} onChange={(e) => setQ(e.target.value)}
          autoFocus={touch === false} onBlur={(e) => { if (touch === false) setTimeout(() => e.target.focus(), 0); }} aria-label="Code" />
        <button className="h-12 rounded-xl bg-slate-900 px-5 font-semibold text-white">Open</button>
      </form>
    </main>
  );
}
