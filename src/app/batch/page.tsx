'use client';
import KodllinRecord from '@/components/KodllinRecord';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { avgHeight, LayoutDots } from '@/components/floor/GrowingBatches';
import PhotoView from '@/components/PhotoView';
import { Button, Card, Empty, List, Page, Pill, Row, Section, Stat } from '@/components/ui';
import { PolishReceive, PolishSend } from '@/components/floor/Polish';
import { type Batch, batchWhere, fmtHours, hoursSince, STATE_LABEL, useFloor } from '@/lib/floor';
import { photoUrl } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type Piece = { cell_no: number; type: 'seed' | 'block'; no: string | null; color: string | null; weight: number | null; start_height: number | null; height: number | null; held: boolean; from_seed?: string | null };
type Photo = { id: string; path: string; kind: string; cycle_no: number; taken_at: string };
type Detail = { batch_no: string | null; status: string; machine: string | null; seed_size: number | null; seed_make: string | null; recipe: string | null; pieces: Piece[]; photos: Photo[] };
const KIND: Record<string, string> = { plotting: 'Plotting', result: 'Result' };
const f2 = (v: number | null | undefined) => (v == null ? '—' : Number(v).toFixed(2));

/** Batch details (owner 02-12-2026): total pieces, height, colour and the photos of the batch. Opened from Growing batches. */
function BatchInner() {
  const id = useSearchParams().get('id') ?? '';
  const { floor } = useFloor(); const { online } = useSession();
  const m = floor?.machines.find((x) => x.batch?.id === id) ?? null;
  const wait = floor?.batches?.find((b) => b.id === id) ?? null;   // waiting for a machine (owner 03-12-2026)
  const bat = m?.batch ?? wait;
  const { can } = useSession();
  const free = (floor?.machines ?? []).filter((x) => x.state === 'available' && (!x.batch || x.batch.id === id)).sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  const [d, setD] = useState<Detail | null | undefined>(undefined); const [urls, setUrls] = useState<Record<string, string>>({}); const [all, setAll] = useState(false);
  const [signed, setSigned] = useState(false); const [bad, setBad] = useState<Set<string>>(new Set());
  const [view, setView] = useState<'polish-send' | 'polish-receive' | null>(null);

  useEffect(() => {
    if (!online || !id) return;
    let stop = false;
    void supabase().rpc('batch_detail', { p_batch_id: id }).then(async ({ data }) => {
      if (stop) return; const det = (data ?? null) as Detail | null; setD(det);
      const ph = det?.photos ?? []; const out: Record<string, string> = {}; const remote: Photo[] = [];
      for (const p of ph) { const local = await photoUrl(p.id); if (local) out[p.id] = local; else remote.push(p); }
      if (remote.length) {
        const { data: signed } = await supabase().storage.from('photos').createSignedUrls(remote.map((p) => p.path), 3600);
        for (const s of signed ?? []) { const p = remote.find((x) => x.path === s.path); if (p && s.signedUrl) out[p.id] = s.signedUrl; }
      }
      if (!stop) { setUrls(out); setSigned(true); }
    });
    return () => { stop = true; };
  }, [id, online]);

  // pieces: from the server when online (with colour and latest height), else from the board copy on this phone
  const pieces: Piece[] = useMemo(() => d?.pieces ?? (bat?.cells ?? []).map((c) => ({ cell_no: c.cell_no, type: c.piece_type, no: c.piece_no, color: null, weight: c.start_weight,
    start_height: c.start_height, height: m?.cycle?.start_heights?.[String(c.cell_no)] ?? bat?.last_cycle?.final_heights?.[String(c.cell_no)] ?? c.start_height, held: false })), [d, m, bat]);
  const inMachine = pieces.filter((p) => !p.held);
  const hs = inMachine.map((p) => p.height).filter((x): x is number => x != null).map(Number);
  const h = hs.length ? hs.reduce((s, x) => s + x, 0) / hs.length : (m ? avgHeight(m) : null);
  const colours = useMemo(() => { const c = new Map<string, number>(); for (const p of inMachine) c.set(p.color ?? 'Not set', (c.get(p.color ?? 'Not set') ?? 0) + 1); return [...c.entries()].sort((a, b) => b[1] - a[1]); }, [inMachine]);
  const weight = inMachine.reduce((s, p) => s + (p.weight != null ? Number(p.weight) : 0), 0);

  if (!floor && d === undefined) return <p className="p-6 text-slate-500">Loading…</p>;
  if (view && wait) return (
    <Page title={view === 'polish-send' ? `Send ${wait.batch_no} to polish` : `Receive ${wait.batch_no} from polish`} action={<Button kind="ghost" onClick={() => setView(null)}>Close</Button>}>
      {view === 'polish-send' ? <PolishSend batch={wait} done={() => setView(null)} /> : <PolishReceive batch={wait} done={() => setView(null)} />}
    </Page>);
  if (!bat && d === null) return <Page back title="Batch"><Empty>Batch not found.</Empty></Page>;
  const batchNo = d?.batch_no ?? bat?.batch_no ?? 'New batch';
  const run = m?.state === 'operational' && m.cycle;
  const photos = d?.photos ?? [];
  const shown = all ? inMachine : inMachine.slice(0, 8);

  return (
    <Page back title={batchNo} sub={m ? [m.code, STATE_LABEL[m.state]].join(' · ') : wait ? (wait.cycles_done ? `Waiting for cycle ${wait.cycles_done + 1}${wait.last_cycle?.machine ? ` · last on ${wait.last_cycle.machine}` : ''}` : 'New · waiting for a machine') : d?.status}>
      {wait && wait.cycles_done > 0 && <AfterCycle b={wait} can={can} open={setView} />}
      {wait && can('floor.start_cycle') && !batchWhere(wait).blocked && (
        <Section title="Start on a machine">
          {free.length ? <div className="flex flex-wrap gap-2">{free.map((x) => (
            <Button key={x.id} kind="secondary" href={`/machine?code=${x.code}&do=start&batch=${id}`}>{x.code}</Button>))}</div>
            : <Card><p className="text-sm text-slate-500">No cleaned machine free right now.</p></Card>}
        </Section>)}
      {/* photos first: the plotting photo is how people recognise a batch */}
      <Section title={`Photos${photos.length ? ` (${photos.length})` : ''}`}>
        {photos.length ? (
          <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1">
            {photos.map((p) => (
              <figure key={p.id} className="w-56 shrink-0 snap-start">
                {urls[p.id] && !bad.has(p.id) ? <PhotoView src={urls[p.id]} alt={`${KIND[p.kind] ?? p.kind} photo, cycle ${p.cycle_no}`} className="block aspect-[4/3] w-56 rounded-2xl" onError={() => setBad((b) => new Set(b).add(p.id))} />
                  : signed ? <div className="flex aspect-[4/3] w-56 items-center justify-center rounded-2xl bg-slate-100 p-4 text-center text-xs text-slate-500">Photo not uploaded yet — it uploads from the phone that took it</div>
                  : <div className="aspect-[4/3] w-56 animate-pulse rounded-2xl bg-slate-200" />}
                <figcaption className="mt-1 px-1 text-xs text-slate-500">{KIND[p.kind] ?? p.kind} · cycle {p.cycle_no}</figcaption>
              </figure>))}
          </div>
        ) : (
          <Card className="flex items-center gap-4">
            {bat ? <div className="h-24 w-24 shrink-0 rounded-xl bg-slate-100"><LayoutDots cells={bat.cells} /></div> : null}
            <p className="text-sm text-slate-500">{online ? 'No photo yet. The plotting photo is taken when the cycle starts.' : 'Photos need internet.'}</p>
          </Card>)}
      </Section>

      <div className="grid grid-cols-2 gap-3">
        <Stat label="Total pieces" value={inMachine.length || bat?.total_pieces || '—'} sub={pieces.length > inMachine.length ? `${pieces.length - inMachine.length} held` : undefined} />
        <Stat label="Height" value={h != null ? h.toFixed(2) : '—'} sub={hs.length > 1 ? `mm · ${Math.min(...hs).toFixed(2)} – ${Math.max(...hs).toFixed(2)}` : 'mm average'} />
        <Stat label="Weight" value={weight ? weight.toFixed(2) : '—'} sub="ct at loading" />
        <Stat label={run ? `Cycle ${m!.cycle!.cycle_no}` : 'Cycles done'} value={run ? fmtHours(hoursSince(m!.cycle!.start_at)) : String(bat?.cycles_done ?? '—')} sub={run ? 'growing' : undefined} />
      </div>

      <Section title="Colour">
        <Card>
          {online || d ? <div className="flex flex-wrap gap-2">{colours.map(([c, n]) => <Pill key={c} tone={c === 'Not set' ? 'neutral' : 'blue'}>{c} · {n}</Pill>)}{!colours.length && <span className="text-sm text-slate-500">No pieces.</span>}</div>
            : <p className="text-sm text-slate-500">Colour needs internet.</p>}
        </Card>
      </Section>

      {inMachine.length > 0 && (
        <Section title={`Pieces (${inMachine.length})`}>
          <List>{shown.map((p) => (
            <Row key={p.cell_no} lead={<span className="w-8 shrink-0 text-center text-sm font-semibold tabular-nums text-slate-400">{p.cell_no}</span>}
              title={<span className="font-mono text-sm">{p.no ?? '—'}</span>} sub={[p.type, p.from_seed && `from seed ${p.from_seed}`, p.color, p.weight != null && `${f2(p.weight)} ct`].filter(Boolean).join(' · ')}
              right={<span><b className="tabular-nums text-slate-900">{f2(p.height)}</b> mm</span>} />))}</List>
          {inMachine.length > 8 && <div className="mt-2"><Button kind="ghost" full onClick={() => setAll((x) => !x)}>{all ? 'Show fewer' : `Show all ${inMachine.length} pieces`}</Button></div>}
        </Section>)}

      <div className="grid grid-cols-2 gap-3">
        {batchNo !== 'New batch' && <Button kind="secondary" href={`/result?q=${encodeURIComponent(batchNo)}`}>Result sheet</Button>}
        {m && <Button kind="secondary" href={`/machine?code=${m.code}`}>Open machine</Button>}
      </div>
      <KodllinRecord type="batch" id={id} />
    </Page>
  );
}
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
/** After a cycle (owner 05-12-2026): where the batch is now, what was done since the cycle, and the next step. */
function AfterCycle({ b, can, open }: { b: Batch; can: (c: string) => boolean; open: (v: 'polish-send' | 'polish-receive') => void }) {
  const w = batchWhere(b); const r = b.route; const pieces = b.last_cycle?.output === 'pieces';
  const chocFree = !pieces && b.last_cycle?.chocolate?.status === 'available';
  return (
    <Section title={`After cycle ${b.cycles_done}`}>
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-2"><span className="text-sm text-slate-500">Now</span><Pill tone={w.tone}>{w.text}</Pill></div>
        <ol className="space-y-1.5 text-sm">
          <li className="flex justify-between gap-2"><span>✓ Cycle {b.cycles_done} ended · {pieces && !r?.steps.some((x) => x.mode === 'separate') ? 'separate pieces' : 'chocolate'}</span><span className="text-slate-500">{when(b.last_cycle?.end_at ?? null)}</span></li>
          {(r?.steps ?? []).map((x, k) => (
            <li key={k} className="flex justify-between gap-2"><span>{x.back_at ? '✓' : '…'} {x.dept === 'laser' ? `Laser · ${x.what}${x.mode === 'separate' ? ' · seeds became new blocks' : ''}` : `Polish · ${x.what}`}{x.back_at ? '' : ' · not back yet'}</span>
              <span className="shrink-0 text-slate-500">{when(x.back_at ?? x.out_at)}</span></li>))}
        </ol>
        {r?.at === 'polish' && can('polish.work') && <Button full onClick={() => open('polish-receive')}>Receive from polish</Button>}
        {r?.at !== 'polish' && pieces && can('polish.work') && <Button full kind={r?.steps.some((x) => x.dept === 'polish' && x.back_at) ? 'secondary' : 'primary'} onClick={() => open('polish-send')}>Send to polish</Button>}
        {chocFree && can('laser.issue') && <Button full kind="secondary" href={b.last_cycle?.chocolate?.id ? `/laser?issue=${b.last_cycle.chocolate.id}` : '/laser'}>Send chocolate to laser (separate, side DLC…)</Button>}
        {w.text === 'At laser' && <p className="text-sm text-slate-600">Receive it in <a className="font-semibold underline" href="/laser">Laser</a>: choose “Separated into pieces”: each seed becomes a new block (B…).</p>}
      </Card>
    </Section>);
}

export default function BatchPage() { return <Suspense fallback={<p className="p-6 text-slate-500">Loading…</p>}><BatchInner /></Suspense>; }
