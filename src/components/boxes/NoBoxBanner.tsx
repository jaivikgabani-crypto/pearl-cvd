'use client';
// Nothing stays untracked (owner 28-12-2026): what should be in a box and is not, said at the top of the Vault. Which that is: box_outside() (0194):
// taken out of a box, or made since the vault is in use and not waiting in "To put in box". Old stock that was never boxed is not listed.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PeCode } from '@/components/PeCode';
import { usePeNames } from '@/lib/peNames';
import { supabase } from '@/lib/supabase';

type Outside = { chocolates: number; pieces: number; packets?: number; rows: { id: string; type: string; no: string }[] };
const many = (n: number, w: string) => (n ? `${n} ${w}${n === 1 ? '' : 's'}` : null);

export default function NoBoxBanner() {
  const [out, setOut] = useState<Outside | null>(null);
  useEffect(() => { let live = true; const read = () => void supabase().rpc('box_outside').then(({ data, error }) => { if (live && !error && data) setOut(data as Outside); });
    read(); window.addEventListener('pearl-saved', read); return () => { live = false; window.removeEventListener('pearl-saved', read); }; }, []);
  usePeNames((out?.rows ?? []).map((r) => r.no));
  const what = [many(out?.packets ?? 0, 'packet'), many(out?.chocolates ?? 0, 'chocolate'), many(out?.pieces ?? 0, 'loose piece')].filter(Boolean);
  if (!what.length) return null;
  return <details role="alert" aria-label="In no box" className="rounded-2xl border-2 border-amber-500 bg-amber-50 px-3 text-amber-900">
    <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 py-2 text-sm font-semibold"><span>In no box: {what.join(' · ')}</span><span className="shrink-0 underline">Show</span></summary>
    <ul className="space-y-1 pb-3 text-sm">
      {(out?.rows ?? []).map((r) => <li key={r.id}><Link href={r.type === 'packet' ? `/packet?id=${r.id}` : `/piece?q=${encodeURIComponent(r.no)}`} className="inline-flex min-h-11 items-center underline"><PeCode no={r.no} /></Link></li>)}
    </ul>
  </details>;
}
