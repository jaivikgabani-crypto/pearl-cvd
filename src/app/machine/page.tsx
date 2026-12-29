'use client';
import OwnerLooks, { useIsOwner } from '@/components/OwnerLooks';
import { RecipeLockCard } from '@/components/RecipeLock';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useRouter } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import Checklist from '@/components/floor/Checklist';
import EndCycle from '@/components/floor/EndCycle';
import LoadBatch from '@/components/floor/LoadBatch';
import LiveTelemetry from '@/components/floor/LiveTelemetry';
import MachinePhotos from '@/components/floor/MachinePhotos';
import { type View } from '@/components/floor/Overview';
import DefectReport from '@/components/floor/DefectReport';
import { MachineHome, type PastBatch, RunFeedScreen } from '@/components/floor/OwnerMachine';
import RunningData from '@/components/floor/RunningData';
import ReadingForm from '@/components/floor/ReadingForm';
import StartCycle from '@/components/floor/StartCycle';
import { PhotoStrip } from '@/components/Thumb';
import { Loading, Pill, type Tone } from '@/components/ui';
import { useGallery } from '@/lib/thumbs';
import { machineStatus, machineStatusLabel, type MState, useFloor } from '@/lib/floor';

const TONE: Record<MState, Tone> = { operational: 'green', down: 'red', prep_needed: 'amber', cleaning: 'blue', available: 'neutral', loaded: 'violet' };
/** the header pill follows machineStatus() like the board tile (audit P1-6): shut down is blue, operational with no cycle is Available */
const STATUS_TONE: Partial<Record<ReturnType<typeof machineStatus>, Tone>> = { running: 'green', shut: 'blue', available: 'neutral', down: 'red' };

function MachineInner() {
  const params = useSearchParams(); const code = params.get('code') ?? ''; const doParam = params.get('do') as View | null;
  const router = useRouter();
  const { floor, pieces } = useFloor();
  const [view, setView] = useState<View>(doParam ?? 'overview');
  useEffect(() => { setView(doParam ?? 'overview'); window.scrollTo(0, 0); }, [code, doParam]);
  const m = floor?.machines.find((x) => x.code === code);
  const [past, setPast] = useState<PastBatch>(null);   // a past run is open: its photos, not the running batch's (owner 23-12-2026)
  const top = past ?? (m?.batch ? { id: m.batch.id, no: m.batch.batch_no } : null);
  // the photos of the batch on it, right under the title (owner 16-12-2026, photo-first): overview only, forms keep the room
  const gallery = useGallery('batch', view === 'overview' ? top?.id : null);
  const owner = useIsOwner();
  if (!floor) return <Loading text="Loading…" />;
  if (!m) return <p className="p-6">Machine {code} not found. <Link href="/machines" className="underline">Back</Link></p>;
  const back = () => { setView('overview'); if (doParam) router.replace(`/machine?code=${code}`); };
  const shut = owner && !['overview', 'photos', 'running', 'feed'].includes(view);   // forms the server refuses from the owner
  const down = view === 'start' && m.state === 'down';   // the server refuses a start on a machine in maintenance
  if (shut || down) return (
    <main className="mx-auto w-full max-w-2xl space-y-4 px-4 pb-6 pt-4 lg:pb-10"><h1 className="text-2xl font-bold tracking-tight">{m.code}</h1>
      {shut ? <OwnerLooks what="This form" back={back} /> : <section role="status" className="surface space-y-3 rounded-2xl p-5"><p className="text-lg font-semibold text-slate-900">{m.code} is in maintenance</p>
        <p className="text-sm text-slate-700">End the maintenance first, then start the cycle.</p>
        <Link href={`/maintenance?machine=${m.code}`} className="press flex min-h-12 items-center justify-center rounded-xl btn-liquid px-4 font-semibold">Open maintenance</Link>
        <button type="button" onClick={back} className="press min-h-12 w-full rounded-xl font-semibold text-slate-900 ring-1 ring-inset ring-slate-300">Back to {m.code}</button></section>}
    </main>);
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-6 pt-4 lg:pb-10">
      <div className="mb-4 flex items-center gap-3">
        <button onClick={() => (view === 'overview' ? (history.length > 1 ? history.back() : router.push('/machines')) : back())} aria-label="Back"
          className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-slate-600 hover:bg-slate-100">←</button>
        <h1 className="text-2xl font-bold tracking-tight">{m.code}</h1>
        <Pill tone={STATUS_TONE[machineStatus(m)] ?? TONE[m.state]}>{machineStatusLabel(m)}</Pill>
      </div>
      {/* owner 22-12-2026: no empty ~180 px grey box while the photos load or when there are none: the strip shows once there are photos */}
      {view === 'overview' && top?.id && !!gallery?.length && <div className="mb-4"><PhotoStrip photos={gallery?.map((g) => ({ src: g.src, full: g.full, caption: g.caption, taken_at: g.taken_at }))} label={top.no ?? m.code} /></div>}
      {(view === 'overview' || view === 'running' || view === 'feed') && <RecipeLockCard className="mb-4" />}
      {view === 'overview' && !past && <div className="mb-4 empty:hidden"><LiveTelemetry machineId={m.id} /></div>}
      {view === 'overview' && <MachineHome m={m} floor={floor} go={setView} onPast={setPast} />}
      {view === 'feed' && <RunFeedScreen m={m} />}
      {view === 'checklist' && <Checklist m={m} floor={floor} done={back} />}
      {view === 'load' && <LoadBatch m={m} floor={floor} pieces={pieces} done={back} />}
      {view === 'start' && <StartCycle m={m} done={back} pick={params.get('batch') ?? params.get('pick')} />}
      {(view === 'reading' || view === 'preprocess') && <ReadingForm key={`${m.id}-${view}`} m={m} floor={floor} type={view === 'preprocess' ? 'pre_process' : 'hourly'} done={back}
        goEnd={() => setView('end')} goNext={(next) => router.replace(`/machine?code=${next}&do=reading`)} />}
      {view === 'defect' && <DefectReport m={m} done={back} />}
      {view === 'end' && <EndCycle m={m} floor={floor} done={back} />}
      {view === 'photos' && <MachinePhotos m={m} done={back} />}
      {view === 'running' && <RunningData m={m} />}
    </main>
  );
}
export default function MachinePage() { return <Suspense fallback={<Loading text="Loading…" />}><MachineInner /></Suspense>; }
