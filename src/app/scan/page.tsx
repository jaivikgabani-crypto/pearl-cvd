'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import Scanner from '@/components/Scanner';

export default function Scan() {
  const router = useRouter(); const [q, setQ] = useState(''); const [found, setFound] = useState(false);
  return (
    <main className="mx-auto max-w-md space-y-4 p-4">
      <h1 className="text-xl font-bold">Scan a piece</h1>
      <Scanner paused={found} onCode={(c) => { setFound(true); router.push(`/piece?q=${encodeURIComponent(c)}`); }} />
      <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`/piece?q=${encodeURIComponent(q.trim())}`); }} className="flex gap-2">
        <input className="h-12 flex-1 rounded-xl border border-slate-300 px-3" placeholder="Code (S3684 / B3462 / C527), barcode or number" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="h-12 rounded-xl bg-slate-900 px-5 font-semibold text-white">Open</button>
      </form>
    </main>
  );
}
