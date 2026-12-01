'use client';
import { useEffect, useState } from 'react';
import { kvGet, kvSet } from '@/lib/db';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

interface Machine { id: string; code: string; capacity_kw: number | null; status: string; sort_order: number;
  site: { code: string; name: string } | null; area: { name: string; sort_order: number } | null }

export default function MachineBoard() {
  const { online, person } = useSession();
  const [machines, setMachines] = useState<Machine[] | null>(null);
  const [fromCache, setFromCache] = useState(false);
  useEffect(() => {
    (async () => {
      const cached = await kvGet<Machine[]>('machines');
      if (cached) { setMachines(cached); setFromCache(true); }
      if (!navigator.onLine) return;
      const { data, error } = await supabase().from('machines')
        .select('id, code, capacity_kw, status, sort_order, site:sites(code, name), area:areas(name, sort_order)')
        .is('deleted_at', null).order('sort_order');
      if (!error && data) { const m = data as unknown as Machine[]; setMachines(m); setFromCache(false); await kvSet('machines', m); }
    })();
  }, [online, person?.id]);

  if (!machines) return <p className="p-6 text-slate-500">Loading machines…</p>;
  const groups = new Map<string, Machine[]>();
  for (const m of [...machines].sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }))) {
    const k = `${m.site?.name ?? ''} · ${m.area?.name ?? 'No area'}`;
    groups.set(k, [...(groups.get(k) ?? []), m]);
  }
  return (
    <main className="p-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h1 className="text-xl font-bold">Machines <span className="text-base font-normal text-slate-500">({machines.length})</span></h1>
        {fromCache && <span className="text-xs text-slate-500">Saved copy (offline)</span>}
      </div>
      {[...groups.entries()].map(([g, ms]) => (
        <section key={g} className="mb-6">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{g}</h2>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-8">
            {ms.map((m) => (
              <div key={m.id} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
                <div className="text-lg font-bold">{m.code}</div>
                <div className="text-xs text-slate-500">{m.capacity_kw ? `${m.capacity_kw} kW` : 'kW not set'}</div>
                <div className="mt-2 rounded-lg bg-slate-100 px-2 py-1 text-center text-[11px] font-medium text-slate-600">State: Phase 2</div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
