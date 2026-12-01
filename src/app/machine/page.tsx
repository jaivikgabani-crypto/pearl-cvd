'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useRouter } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import Checklist from '@/components/floor/Checklist';
import EndCycle from '@/components/floor/EndCycle';
import LoadBatch from '@/components/floor/LoadBatch';
import MachinePhotos from '@/components/floor/MachinePhotos';
import Overview, { type View } from '@/components/floor/Overview';
import ReadingForm from '@/components/floor/ReadingForm';
import StartCycle from '@/components/floor/StartCycle';
import { STATE_COLOR, STATE_LABEL, useFloor } from '@/lib/floor';

function MachineInner() {
  const params = useSearchParams(); const code = params.get('code') ?? ''; const doParam = params.get('do') as View | null;
  const router = useRouter();
  const { floor, pieces } = useFloor();
  const [view, setView] = useState<View>(doParam ?? 'overview');
  useEffect(() => { setView(doParam ?? 'overview'); window.scrollTo(0, 0); }, [code, doParam]);
  if (!floor) return <p className="p-6 text-slate-500">Loading…</p>;
  const m = floor.machines.find((x) => x.code === code);
  if (!m) return <p className="p-6">Machine {code} not found. <Link href="/" className="underline">Back</Link></p>;
  const back = () => { setView('overview'); if (doParam) router.replace(`/machine?code=${code}`); };
  return (
    <main className="mx-auto max-w-2xl p-3 sm:p-4">
      <div className="mb-3 flex items-center gap-3">
        <button onClick={() => (view === 'overview' ? history.back() : back())} className="h-12 rounded-xl bg-white px-4 text-slate-700 shadow-sm" aria-label="Back">←</button>
        <h1 className="text-2xl font-bold">{m.code}</h1>
        <span className={`rounded-full border px-3 py-1 text-sm font-semibold ${STATE_COLOR[m.state]}`}>{STATE_LABEL[m.state]}</span>
        <span className="ml-auto text-xs text-slate-500">{m.capacity_kw ? `${m.capacity_kw} kW` : ''}</span>
      </div>
      {view === 'overview' && <Overview m={m} floor={floor} go={setView} />}
      {view === 'checklist' && <Checklist m={m} floor={floor} done={back} />}
      {view === 'load' && <LoadBatch m={m} floor={floor} pieces={pieces} done={back} />}
      {view === 'start' && <StartCycle m={m} done={back} />}
      {(view === 'reading' || view === 'preprocess') && <ReadingForm key={`${m.id}-${view}`} m={m} floor={floor} type={view === 'preprocess' ? 'pre_process' : 'hourly'} done={back}
        goEnd={() => setView('end')} goNext={(next) => router.replace(`/machine?code=${next}&do=reading`)} />}
      {view === 'end' && <EndCycle m={m} floor={floor} done={back} />}
      {view === 'photos' && <MachinePhotos m={m} done={back} />}
    </main>
  );
}
export default function MachinePage() { return <Suspense fallback={<p className="p-6">Loading…</p>}><MachineInner /></Suspense>; }
