'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useRouter } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import Checklist from '@/components/floor/Checklist';
import EndCycle from '@/components/floor/EndCycle';
import LoadBatch from '@/components/floor/LoadBatch';
import MachinePhotos from '@/components/floor/MachinePhotos';
import { type View } from '@/components/floor/Overview';
import DefectReport from '@/components/floor/DefectReport';
import { MachineHome } from '@/components/floor/OwnerMachine';
import RunningData from '@/components/floor/RunningData';
import ReadingForm from '@/components/floor/ReadingForm';
import StartCycle from '@/components/floor/StartCycle';
import { avgHeight } from '@/components/floor/GrowingBatches';
import { HeroThumb } from '@/components/Thumb';
import { BatchName, Loading, Pill, type Tone } from '@/components/ui';
import { useGallery } from '@/lib/thumbs';
import { type MState, STATE_LABEL, useFloor } from '@/lib/floor';

const TONE: Record<MState, Tone> = { operational: 'green', down: 'red', prep_needed: 'amber', cleaning: 'blue', available: 'neutral', loaded: 'violet' };

function MachineInner() {
  const params = useSearchParams(); const code = params.get('code') ?? ''; const doParam = params.get('do') as View | null;
  const router = useRouter();
  const { floor, pieces } = useFloor();
  const [view, setView] = useState<View>(doParam ?? 'overview');
  useEffect(() => { setView(doParam ?? 'overview'); window.scrollTo(0, 0); }, [code, doParam]);
  const m = floor?.machines.find((x) => x.code === code);
  // the batch on it heads the page with its newest photo (owner 16-12-2026, image-first): overview only, forms keep the room
  const gallery = useGallery('batch', view === 'overview' ? m?.batch?.id : null);
  if (!floor) return <Loading text="Loading…" />;
  if (!m) return <p className="p-6">Machine {code} not found. <Link href="/machines" className="underline">Back</Link></p>;
  const back = () => { setView('overview'); if (doParam) router.replace(`/machine?code=${code}`); };
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-6 pt-4 lg:pb-10">
      <div className="mb-4 flex items-center gap-3">
        <button onClick={() => (view === 'overview' ? (history.length > 1 ? history.back() : router.push('/machines')) : back())} aria-label="Back"
          className="-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl text-slate-600 hover:bg-slate-100">←</button>
        {view === 'overview' && m.batch ? (() => { const b = m.batch; const h = avgHeight(m);
          return <div className="surface flex min-w-0 flex-1 items-center gap-3 p-2.5" data-hero>
            <HeroThumb photos={gallery} kind="batch" label={b.batch_no ?? m.code} />
            <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h1 className="text-2xl font-bold tracking-tight">{m.code}</h1><Pill tone={TONE[m.state]}>{STATE_LABEL[m.state]}</Pill></div>
              {(b.ident_run || b.batch_no) && <p className="mt-0.5 flex min-w-0 text-sm">{b.ident_run ? <BatchName machine={m.code} run={b.ident_run} /> : <span className="truncate font-semibold text-slate-700">{b.batch_no}</span>}</p>}
              <p className="mt-0.5 text-xs tabular-nums text-slate-600">{[`${b.total_pieces} pcs`, h != null && `h ${h.toFixed(2)} mm`, b.total_weight > 0 && `${Number(b.total_weight).toFixed(2)} ct`].filter(Boolean).join(' · ')}</p></div></div>; })()
          : <><h1 className="text-2xl font-bold tracking-tight">{m.code}</h1>
        <Pill tone={TONE[m.state]}>{STATE_LABEL[m.state]}</Pill></>}
      </div>
      {view === 'overview' && <MachineHome m={m} floor={floor} go={setView} />}
      {view === 'checklist' && <Checklist m={m} floor={floor} done={back} />}
      {view === 'load' && <LoadBatch m={m} floor={floor} pieces={pieces} done={back} />}
      {view === 'start' && <StartCycle m={m} done={back} pick={params.get('batch')} />}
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
