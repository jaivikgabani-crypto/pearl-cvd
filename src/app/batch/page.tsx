'use client';
import { BatchBoxes } from '@/components/boxes/SendBox';
import FromPackets from '@/components/batch/FromPackets';
import { usePeNames, peShown } from '@/lib/peNames';
import { PeCode } from '@/components/PeCode';
import { FinalDecide } from '@/components/FinalApproval';
import { finalWarning } from '@/lib/finalCheck';
import { isPlainAdmin } from '@/lib/sop';
import Link from 'next/link';
import KodllinRecord from '@/components/KodllinRecord';
import Passes from '@/components/Passes';
import RunHistory from '@/components/RunHistory';
import LeakHistory from '@/components/floor/LeakHistory';
import BatchPieces, { type HeldPiece } from '@/components/floor/BatchPieces';
import { FixBatch } from '@/components/AdminFix';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { avgHeight } from '@/components/floor/GrowingBatches';
import { PhotoStrip } from '@/components/Thumb';
import { ResultFigure } from '@/components/ResultThumb';
import { Button, Card, Empty, Loading, Page, Pill, SeedBadge } from '@/components/ui';
import { useSeedState } from '@/lib/seedState';
import OpenJobCard, { useOpenJob } from '@/components/OpenJobCard';
import { SeedStartLine, useSeedStarts } from '@/components/SeedStart';
import { usePinGate } from '@/components/SignOff';
import { act, type Batch, batchWhere, depositionHours, type FormerNo, formerList, hhmm, hoursSince, type Machine, STATE_LABEL, useFloor, batchHint, batchTitle, lastCycleNo, nextCycleNo, canContinue } from '@/lib/floor';
import { batchTag } from '@/lib/batchName';
import { useDataVersion } from '@/lib/changed';
import { type Card as FlowCard, flowCards, STAGES, waitText } from '@/lib/flow';
import { ensurePhotosUploaded, photoLinks, photoUrl, savePhoto } from '@/lib/photos';
import BulkImages from '@/components/BulkImages';
import { standardName } from '@/lib/bulkImages';
import { useBatchMade } from '@/lib/batchMade';
import { galleryNow, photoCaption, stripOrder, warmGalleries } from '@/lib/thumbs';
import PieceThumb from '@/components/PieceThumb';
import StandingFacts from '@/components/StandingFacts';
import PieceOrigin, { useOriginFacts } from '@/components/batch/PieceOrigin';
import { originSteps } from '@/lib/pieceOrigin';
import { mayCrop, offerCrop, onCropsSaved } from '@/lib/cropJob';
import { isOwner } from '@/lib/desk';
import { useSession } from '@/lib/session';
import { memItem } from '@/lib/answer';
import { memGet } from '@/lib/db';
import { supabase } from '@/lib/supabase';

type Piece = { cell_no: number; type: 'seed' | 'block'; no: string | null; color: string | null; weight: number | null; start_height: number | null; height: number | null; held: boolean; piece_id?: string | null; from_seed?: string | null } & Omit<HeldPiece, 'no' | 'height'>;
type Photo = { id: string; path: string; kind: string; cycle_no: number | null; taken_at: string };
/** a batch photo (cycle_no null) is the layout taken at Make a batch (0127, owner 16-12-2026) */
const caption = (p: Photo) => photoCaption({ kind: p.kind, cycle_no: p.cycle_no, entity_type: p.cycle_no == null ? 'batch' : 'cycle' });
type Detail = { batch_no: string | null; ident_machine?: string | null; ident_run?: string | null; former_nos?: FormerNo[]; status: string; machine: string | null; seed_size: number | null; seed_make: string | null; recipe: string | null; /** what it weighs now, after laser and polish (0175) */ weight_now?: number | null; pieces: Piece[]; photos: Photo[] };
const f2 = (v: number | null | undefined) => (v == null ? '—' : Number(v).toFixed(2));

/** Batch details (owner 02-12-2026): total pieces, height, colour and the photos of the batch. Opened from Growing batches. */
/** links used again only for 10 minutes: they live an hour and may come from the 50-minute link memory in photos.ts */
const keptUrls = (id: string | null) => { const k = memGet<{ at: number; out: Record<string, string> }>(`batch_urls:${id}`); return k && Date.now() - k.at < 10 * 60_000 ? k.out : undefined; };
function BatchInner() {
  const id = useSearchParams().get('id') ?? '';
  const { floor, pieces: stock } = useFloor(); const { online, boot } = useSession(); const [rev, setRev] = useState(0); const [fix, setFix] = useState(false); const router = useRouter();
  const m = floor?.machines.find((x) => x.batch?.id === id) ?? null;
  const wait = floor?.batches?.find((b) => b.id === id) ?? null;   // waiting for a machine (owner 03-12-2026)
  const bat = m?.batch ?? wait;
  const { can, person } = useSession(); const { made } = useBatchMade(id || null); const version = useDataVersion();
  const work = (code: string) => !isOwner(person, boot) && can(code);   // the owner only looks (0210): no work buttons; `can` still opens what is only read
  const free = (floor?.machines ?? []).filter((x) => x.state === 'available' && (!x.batch || x.batch.id === id)).sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  const [d, setD] = useState<Detail | null | undefined>(() => memGet<Detail>(`batch_detail:${id}`)); const [urls, setUrls] = useState<Record<string, string>>(() => keptUrls(id) ?? {}); const [all, setAll] = useState(false);
  const [signed, setSigned] = useState(() => !!keptUrls(id)); const ready = galleryNow(`batch:${id}`);   // the photos read ahead on the Batches / Machines board

  useEffect(() => {
    if (!online || !id) return;
    let stop = false;
    void supabase().rpc('batch_detail', { p_batch_id: id }).then(async ({ data }) => {
      if (stop) return; const det = (data ?? null) as Detail | null; setD(det); if (det) memItem(`batch_detail:${id}`, det);
      const ph = det?.photos ?? []; const out: Record<string, string> = {}; const remote: Photo[] = [];
      for (const p of ph) { const local = await photoUrl(p.id); if (local) out[p.id] = local; else remote.push(p); }
      if (remote.length) {
        const signed = await photoLinks(remote.map((p) => p.path));
        for (const p of remote) if (signed[p.path]) out[p.id] = signed[p.path];
      }
      if (!Object.values(out).some((u) => u.startsWith('blob:'))) memItem(`batch_urls:${id}`, { at: Date.now(), out });
      if (!stop) { setUrls(out); setSigned(true); }
    });
    return () => { stop = true; };
  }, [id, online, rev, version]);

  // pieces: from the server when online (with colour and latest height), else from the board copy on this phone
  const pieces: Piece[] = useMemo(() => d?.pieces ?? (bat?.cells ?? []).map((c) => ({ cell_no: c.cell_no, type: c.piece_type, no: c.piece_no, color: null, weight: c.start_weight,
    start_height: c.start_height, height: m?.cycle?.start_heights?.[String(c.cell_no)] ?? bat?.last_cycle?.final_heights?.[String(c.cell_no)] ?? c.start_height, held: false })), [d, m, bat]);
  // the piece behind each cell: from the board; a finished batch is not on it, so its pieces are read when the list is opened (24-12-2026)
  const [read, setRead] = useState<Record<number, string>>({}); const [crops, setCrops] = useState(0);
  useEffect(() => onCropsSaved((b) => { if (b === id) setCrops((n) => n + 1); }), [id]);
  useEffect(() => { if (!all || !online || !id || bat) return; let stop = false;
    void supabase().from('batch_cells').select('cell_no, seed_id, block_id, piece_type').eq('batch_id', id).is('deleted_at', null).then(({ data }) => { if (!stop) setRead(Object.fromEntries(((data ?? []) as { cell_no: number; seed_id: string | null; block_id: string | null; piece_type: string }[]).flatMap((c) => { const x = c.piece_type === 'seed' ? c.seed_id : c.block_id; return x ? [[c.cell_no, x]] : []; }))); });
    return () => { stop = true; }; }, [all, online, id, bat]);
  const inMachine = pieces.filter((p) => !p.held); const pname = usePeNames(pieces.flatMap((p) => [p.from_seed, p.no]));
  // seed badge per piece (owner 19-12-2026, PR #3): a seed that has grown carries it; a block from the server (seed_state)
  const cellId = useMemo(() => new Map((bat?.cells ?? []).map((c) => [c.cell_no, c.piece_id ?? null])), [bat]);
  const seeds = useSeedState([...cellId.values()]);
  const at = wait?.route?.at; const job = useOpenJob('batch', id && (at === 'laser' || at === 'polish') ? id : null); const seedStart = useSeedStarts([id])[id];   // 25-12-2026
  const pid = (p: Piece) => cellId.get(p.cell_no) ?? p.piece_id ?? read[p.cell_no] ?? null;
  // where each piece came from (02-01-2027), read once the list is open
  const origins = useOriginFacts(all ? inMachine.map((p) => `${p.type}:${pid(p) ?? ''}`).join() : '', online);
  // the photos of every piece in one read, only once the list is open
  const [, setWarm] = useState(0); const pkey = all ? inMachine.map((p) => `${p.type}:${pid(p) ?? ''}`).join() : '';
  useEffect(() => { if (!pkey || !online) return; let stop = false; const of = (k: 'seed' | 'block') => pkey.split(',').filter((x) => x.startsWith(`${k}:`) && x.length > k.length + 1).map((x) => x.slice(k.length + 1));
    void Promise.all([warmGalleries('seed', of('seed'), false), warmGalleries('block', of('block'), false)]).then(() => { if (!stop) setWarm((n) => n + 1); }, () => {}); return () => { stop = true; }; }, [pkey, online, crops]);
  const seedOf = (p: Piece): boolean | undefined => p.type === 'seed' ? ((bat?.cycles_done ?? 0) > 0 ? true : undefined) : seeds.get(cellId.get(p.cell_no) ?? '');
  const hs = inMachine.map((p) => p.height).filter((x): x is number => x != null).map(Number);
  const h = hs.length ? hs.reduce((s, x) => s + x, 0) / hs.length : (m ? avgHeight(m) : null);
  const colours = useMemo(() => { const c = new Map<string, number>(); for (const p of inMachine) c.set(p.color ?? 'Not set', (c.get(p.color ?? 'Not set') ?? 0) + 1); return [...c.entries()].sort((a, b) => b[1] - a[1]); }, [inMachine]);
  const weight = inMachine.reduce((s, p) => s + (p.weight != null ? Number(p.weight) : 0), 0);
  const live = d?.weight_now ?? bat?.weight_now ?? null; const ct = live != null && Number(live) > 0 ? Number(live) : weight;   // the loaded weight only when nothing newer is known (audit bug 6)
  const held = pieces.length - inMachine.length;
  // top photo strip (owner 16-12-2026, photo-first): newest first (a cycle's growth side, seed side, sheet in that order), whole photos; undefined while the server copy loads
  const strip = useMemo(() => (online && (d === undefined || (!signed && d?.photos?.length)) ? ready?.map((g) => ({ src: g.src, caption: g.caption, taken_at: g.taken_at })) : stripOrder((d?.photos ?? []).filter((p) => urls[p.id]))
    .map((p) => ({ src: urls[p.id], caption: caption(p), taken_at: p.taken_at }))), [d, online, signed, urls, ready]);

  if (!floor && d === undefined) return <Loading text="Loading…" />;
  if (!bat && d === null) return <Page back title="Batch"><Empty>Batch not found.</Empty></Page>;
  const batchNo = d?.batch_no ?? bat?.batch_no ?? 'New batch';
  const former = formerList(d?.former_nos ?? bat?.former_nos);
  const wasText = former.length ? `was ${former.map((f) => `${f.no}${f.to_cycle == null ? '' : f.from_cycle == null || f.from_cycle === f.to_cycle ? ` (cycle ${f.to_cycle})` : ` (cycles ${f.from_cycle}–${f.to_cycle})`}`).join(', ')}` : null;
  const run = m?.state === 'operational' && m.cycle; const still = wait ?? (run ? null : m?.batch ?? null);   // waits for its next cycle
  // the batch's own name (owner 10-12-2026: first machine + run, the machine it is on now in front) when saved, else the cycle's run
  const named = bat?.ident_run ? bat : d?.ident_run ? d : null;
  const mc = m?.code ?? bat?.last_cycle?.machine ?? d?.machine ?? named?.ident_machine ?? null;
  const runNo = batchTag(named, mc)?.run ?? ((run ? m!.cycle!.run_no : bat?.last_cycle?.run_no) || null);

  // the next cycle once saved in Make a batch is the one staged: the title says C2, not the C1 that ended (31-12-2026)
  const title = bat ? { ...batchHint(bat, m), ...(bat.continued && !run ? { cycle: nextCycleNo(bat) } : {}) } : null;
  const card = floor ? flowCards(floor).find((c) => c.batch.id === id) ?? null : null;
  const stage = card ? STAGES.find((x) => x.k === card.stage) : null;
  const waitH = hoursSince(card?.since ?? null);
  const cropable = (d?.photos ?? []).filter((p) => p.kind === 'plotting' || p.kind === 'result_growth').sort((a, b) => b.taken_at.localeCompare(a.taken_at));

  return (
    <Page back title={bat ? <PeCode no={bat.batch_no} hint={title!} now serial={false} /> : <PeCode no={batchNo} hint={{ kind: 'batch', machine: named?.ident_machine ?? mc, run: named?.ident_run ?? runNo, on: mc }} now serial={false} />} sub={[batchNo, wasText].filter(Boolean).join(' · ')}
      meta={<div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">{(stage?.label ?? d?.status) && <Pill tone="blue">{stage?.label ?? d?.status}</Pill>}
        <span className="text-xs tabular-nums text-slate-600">{[`${inMachine.length || bat?.total_pieces || 0} pcs`, h != null && `h ${h.toFixed(2)} mm`, ct > 0 && `${ct.toFixed(2)} ct`].filter(Boolean).join(' · ')}</span></div>}>
      {/* 0. the photos first (owner 16-12-2026, photo-first): whole, never cropped again; none → no strip */}
      <PhotoStrip photos={strip} label={peShown(batchNo, bat ? batchHint(bat, m) : { kind: 'batch', machine: mc, run: runNo }).code} />
      {/* the latest cycle result photo of this lot (owner 20-12-2026) */}
      <ResultFigure kind="batch" id={id} label={peShown(batchNo, bat ? batchHint(bat, m) : { kind: 'batch', machine: mc, run: runNo }).code} />
      {/* one picture per block from a plotting or growth photo (owner 24-12-2026); the seed side is mirrored, so it is not offered */}
      {online && mayCrop(can) && !isOwner(person, boot) && cropable.length > 0 && <button type="button" className="press min-h-11 w-full rounded-xl bg-white px-4 text-sm font-semibold text-slate-800 ring-1 ring-slate-300"
        onClick={() => offerCrop({ batchId: id, batchNo: d?.batch_no ?? null, hint: bat ? batchHint(bat, m) : { kind: 'batch', machine: named?.ident_machine ?? mc, run: named?.ident_run ?? runNo }, machine: named?.ident_machine ?? mc, run: named?.ident_run ?? runNo, photos: cropable })}>
        ✂ Crop blocks from a photo</button>}
      {/* 1. where it is and the one next step (owner 05-12-2026: simple, not cluttered) */}
      <NextStep b={bat} m={m} wait={wait} card={card} waitH={waitH} free={free} id={id} can={work} laserJob={job?.dept === 'laser' ? job.id : null} />

      {/* at the laser or polish: machine, processes, target height, remarks (owner 25-12-2026) */}
      {job && <OpenJobCard j={job} seed={id} />}

      {/* 2. one compact summary instead of four tiles + a colour section */}
      <Card className="space-y-3">
        {/* only the numbers that are known (owner 09-12-2026: no empty "—" tiles) */}
        <div className="flex justify-around gap-2 text-center">
          <Mini label="Pieces" value={inMachine.length || bat?.total_pieces || '—'} sub={held > 0 ? `${held} held` : 'pcs'} />
          {h != null && <Mini label="Height" value={h.toFixed(2)} sub={hs.length > 1 ? `${Math.min(...hs).toFixed(2)}–${Math.max(...hs).toFixed(2)}` : 'mm avg'} />}
          {ct > 0 && <Mini label="Weight" value={ct.toFixed(2)} sub={ct === weight || run ? 'ct loaded' : 'ct now'} />}
          <Mini label={run ? `Cycle ${m!.cycle!.cycle_no}` : 'Last cycle'} value={run ? hhmm(depositionHours(m!.cycle)) : bat ? String(lastCycleNo(bat)) : '—'} sub={run ? 'growing' : 'done'} />
        </div>
        {colours.some(([c]) => c !== 'Not set') && <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3"><span className="mr-1 text-xs font-medium text-slate-600">Colour</span>
          {colours.map(([c, n]) => <Pill key={c} tone={c === 'Not set' ? 'neutral' : 'blue'}>{c} · {n}</Pill>)}</div>}
        {bat && bat.cycles_done > 0 && seedStart !== undefined && job?.dept !== 'laser' && <div className="border-t border-slate-100 pt-3"><SeedStartLine s={seedStart} /></div>}
        {bat && <div className="border-t border-slate-100 pt-3"><StandingFacts batch={bat.id} weight={ct > 0 ? ct : null} cycle={run ? m!.cycle!.cycle_no : lastCycleNo(bat) || null}
          dept={run ? m!.code : { lab: 'Lab', laser: 'Laser', polish: 'Polish' }[bat.route?.at ?? 'lab']} /></div>}
        {made?.made_by && <p className="border-t border-slate-100 pt-3 text-sm text-slate-600" aria-label="Made by">Made by <b>{made.made_by}</b></p>}
        {/* labels (owner 21-12-2026): the start label of the running cycle; the packet label of the last result */}
        {(run || (bat?.cycles_done ?? 0) > 0) && <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3 print:hidden">
          {run && <Link href={`/labels/start?code=${encodeURIComponent(m!.code)}`} className="press inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-slate-800 ring-1 ring-slate-900/10">🏷 Print start label</Link>}
          {bat && bat.cycles_done > 0 && <Link href={`/labels/packet?batch=${bat.id}`} className="press inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-slate-800 ring-1 ring-slate-900/10">{bat.last_cycle?.output === 'pieces' ? 'Print packet label' : 'Print chocolate label'}</Link>}
        </div>}
      </Card>

      {/* 3. the pieces can change only here and in Make a batch, before the cycle starts (owner 24-12-2026) */}
      {/* one tap into the next cycle: Make a batch opens with these same pieces on their places */}
      {still && canContinue(still) && !still.continued && can('floor.load_batch') && !isOwner(person, boot) && <Button kind="secondary" full href={`/batches?make=1&continue=${still.id}`}>Cycle {nextCycleNo(still)}: same pieces ({(still.cells ?? []).length})</Button>}
      {still && can('floor.start_cycle') && !isOwner(person, boot) && <BatchPieces b={still} held={pieces.filter((p) => p.held)} pieces={stock} saved={() => setRev((n) => n + 1)} />}

      {/* 4. pieces folded: open when needed */}
      {inMachine.length > 0 && (
        <details className="group rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/5" open={all} onToggle={(e) => setAll((e.target as HTMLDetailsElement).open)}>
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between px-4 font-semibold">
            <span>Pieces ({inMachine.length})</span><span className="text-slate-500 group-open:rotate-90">›</span></summary>
          {/* Bulk Import Images (owner 20-12-2026): 1.jpg … go on piece #1 … as B-PE04-MAY01-26-01.jpg, saved on each piece (piece_add_photos) */}
          {online && work('stock.purchase') && inMachine.some((p) => cellId.get(p.cell_no)) && <div className="border-t border-slate-100 px-4 py-3">
            <BulkImages hint="Each photo is saved on its piece (piece page)."
              targets={inMachine.filter((p) => cellId.get(p.cell_no)).map((p) => ({ key: String(p.cell_no), no: p.cell_no, code: p.no ?? String(p.cell_no), label: p.no ?? undefined,
                name: mc || runNo ? standardName('B', mc, runNo?.replace(/^.*\//, ''), String(p.cell_no).padStart(2, '0')) : standardName(batchNo, String(p.cell_no).padStart(2, '0')) }))}
              onImport={async (items) => {
                const site = boot?.site.code ?? 'SITE'; let n = 0;
                for (const it of items) {
                  const pc = inMachine.find((p) => String(p.cell_no) === it.target.key)!; const ref = await savePhoto(it.file, site, 'piece', it.name);
                  if (!(await ensurePhotosUploaded([ref.id]))) throw new Error(`${n} saved. ${it.name} couldn't upload — check Wi-Fi and import the rest again.`);
                  const { error } = await supabase().rpc('piece_add_photos', { p_type: pc.type, p_id: cellId.get(pc.cell_no), p_photos: [ref] });
                  if (error) throw new Error(`${n} saved. #${pc.cell_no}: ${error.message.replace(/_/g, ' ')}`);
                  n++;
                }
                return `${n} photo(s) saved on their pieces.`;
              }} /></div>}
          <ul className="divide-y divide-slate-100 border-t border-slate-100">{inMachine.map((p) => (
            <li key={p.cell_no} className="flex items-center gap-3 px-3 py-2.5">
              <span className="w-5 shrink-0 text-center text-sm font-semibold tabular-nums text-slate-500">{p.cell_no}</span>
              <PieceThumb kind={p.type} id={pid(p)} label={pname(p.no).code} gallery={galleryNow(`${p.type}:${pid(p)}`)} />
              <span className="min-w-0 flex-1"><span className="flex items-start justify-between gap-2">{p.no ? <PeCode no={p.no} className="text-sm" /> : '—'}<span className="shrink-0 text-sm"><b className="tabular-nums text-slate-900">{f2(p.height)}</b> mm</span></span>
                <span className="block truncate text-xs text-slate-500">{[p.type, p.from_seed && `from seed ${pname(p.from_seed).code}`, p.color, p.weight != null && `${f2(p.weight)} ct`].filter(Boolean).join(' · ')}</span>
                {origins && pid(p) && <PieceOrigin steps={originSteps(pid(p)!, origins, { batchId: id, done: bat ? lastCycleNo(bat) : 0 })} />}
                <span className="mt-1 flex flex-wrap gap-1">{(run || stage) && <Pill tone={run ? 'green' : 'blue'}>{run ? 'Growing' : stage!.label}</Pill>}{seedOf(p) != null && <SeedBadge attached={seedOf(p)!} />}</span></span></li>))}</ul>
        </details>)}

      {id && <FromPackets id={id} online={online} />}
      {id && online && <BatchBoxes batchId={id} />}

      {/* 5. every cycle of this run: Kodllin, paper sheet and this app (owner 24-12-2026) */}
      <RunHistory type="batch" id={id} pieces={inMachine.length || bat?.total_pieces} canLink={work('floor.load_batch')} canSheet={person?.role === 'admin'} />

      {/* every laser and polish pass with ct and height off (0173) */}
      <Passes type="batch" id={id} folded />

      {/* 6. more: records */}
      {bat && online && isPlainAdmin(person, boot) && <button type="button" onClick={() => setFix(true)} className="press flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl bg-white px-4 text-left shadow-sm ring-1 ring-slate-900/5"><span><span className="block font-semibold text-slate-900">Correct this batch</span><span className="block text-sm text-slate-600">Wrong name, moly or cycle number, started or made by mistake · Admin</span></span><span aria-hidden className="text-slate-500">›</span></button>}
      {fix && bat && <FixBatch b={bat} close={() => setFix(false)} done={(gone) => { setFix(false); if (gone) router.replace('/batches'); else setRev((n) => n + 1); }} />}
      <div className="flex flex-wrap gap-x-5 gap-y-1 px-1 text-sm">
        {batchNo !== 'New batch' && <a className="flex min-h-11 items-center font-medium text-slate-600 underline" href={`/result?q=${encodeURIComponent(batchNo)}`}>Result sheet</a>}
        {m && !run && <a className="flex min-h-11 items-center font-medium text-slate-600 underline" href={`/machine?code=${m.code}`}>Open machine {m.code}</a>}
        {/* only when this batch has pieces in the hold box (owner 16-12-2026); /hold itself stays under More */}
        {held > 0 && can('admin.manage') && <a className="flex min-h-11 items-center font-medium text-slate-600 underline" href="/hold">Hold: {held} held / {pieces.length} total ›</a>}
        {held > 0 && (can('admin.manage') || work('floor.start_cycle')) && <a className="flex min-h-11 items-center font-medium text-slate-600 underline" href="/hold/custody">Hand over held pieces</a>}
        {wait && wait.cycles_done > 0 && !wait.last_cycle?.is_final && !wait.last_cycle?.final_pending && (wait.route?.at ?? 'lab') === 'lab' && work('final.record') && <FinishBatch b={wait} />}
      </div>
      <LeakHistory batchId={id} title="Leak tests · this batch" />
      <KodllinRecord type="batch" id={id} />
    </Page>
  );
}
const Mini = ({ label, value, sub }: { label: string; value: React.ReactNode; sub: string }) => (
  <div className="min-w-0"><div className="truncate text-[11px] font-medium text-slate-600">{label}</div>
    <div className="text-xl font-bold tabular-nums text-slate-900">{value}</div><div className="truncate text-[11px] text-slate-500">{sub}</div></div>);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

/** The top card: where the batch is now, what was done since the last cycle, and one clear next step (others as small links). */
function NextStep({ b, m, wait, card, waitH, free, id, can, laserJob }: { b: Batch | null; m: Machine | null; wait: Batch | null; card: FlowCard | null; waitH: number | null; free: Machine[]; id: string; can: (c: string) => boolean; /** the open laser job of this batch */ laserJob?: string | null }) {
  const lc = wait?.last_cycle; const pieces = lc?.output === 'pieces'; const choc = !pieces ? lc?.chocolate : null;
  const chocNo = choc?.chocolate_no ?? lc?.chocolate?.chocolate_no ?? null; const cname = usePeNames([chocNo]);
  if (!b) return null;
  const run = m?.state === 'operational' && m.cycle;
  const fin = !!(b.final || wait?.final);   // Final (status completed, 0130): no next cycle (owner 19-12-2026)
  const w = fin ? { tone: 'violet' as const, text: 'Final · ready for Laser / Issue' } : wait && wait.cycles_done > 0 ? batchWhere(wait) : null; const r = wait?.route;
  const chint = { ...(batchTag(b, lc?.machine) ?? { machine: lc?.machine, run: lc?.run_no }), cycle: lc?.cycle_no }; const chocName = chocNo ? cname(chocNo, chint).code : 'chocolate';
  const laserBack = !!r?.steps.some((x) => x.dept === 'laser' && x.back_at); const polishBack = !!r?.steps.some((x) => x.dept === 'polish' && x.back_at);
  // the next steps, most likely first
  const acts: { label: string; href: string }[] = [];
  if (run) acts.push({ label: `Open machine ${m!.code}`, href: `/machine?code=${m!.code}` });
  else if (m && card?.action) acts.push(card.action);
  if (wait) {
    if (r?.acid && can('polish.work')) acts.push({ label: 'Acid boiling', href: '/polish' });   // first of all (0173): the server refuses the next cycle, laser and polish before it
    if (r?.at === 'polish' && can('polish.work')) acts.push({ label: 'Open the polish job', href: `/polish?job=${r.polish_job?.id ?? ''}` });
    if (choc?.status === 'available' && !lc?.is_final && can('laser.issue')) acts.push({ label: laserBack
      ? `Send ${chocName} to laser to separate` : `Send ${chocName} to laser`, href: choc.id ? `/laser?issue=${choc.id}` : '/laser' });
    if (r?.at === 'laser' && pieces && can('laser.receive')) acts.push({ label: 'Open the laser job', href: laserJob ? `/laser?job=${laserJob}` : '/laser' });
    if (r?.at !== 'polish' && pieces && !polishBack && can('polish.work')) acts.push({ label: 'Send to polish', href: `/polish?batch=${wait.id}` });   // separate pieces only (server: SEPARATE_FIRST)
    // one more pass, with its reason; the first one keeps its own heights and ct (0173)
    if (r?.at === 'lab' && !r.acid && pieces && polishBack && !lc?.is_final && can('polish.work')) acts.push({ label: 'Polish again', href: `/polish?batch=${wait.id}` });
    // short cycle: the loose blocks can go to the laser too (optional, owner 06-12-2026); they come back to this batch
    // separated pieces can go to the laser again (side DLC, facing…) after a first laser trip (owner 09-12-2026: "not able to issue to laser")
    if (pieces && r?.at === 'lab' && !r.acid && !lc?.is_final && (wait.cells ?? []).some((c) => c.piece_type === 'block' && c.piece_id) && can('laser.issue'))
      acts.push({ label: laserBack ? 'Send pieces to laser again' : 'Send pieces to laser (optional)', href: `/laser?pieces=${wait.id}` });
    if (lc?.is_final && (can('final.record') || can('owner.issue'))) acts.push({ label: 'Final details · issue', href: '/final' });
  }
  const canStart = !fin && !!wait && can('floor.start_cycle') && !batchWhere(wait).blocked;
  const [first, ...rest] = acts;
  const late = card && waitH != null && waitH > (STAGES.find((x) => x.k === card.stage)?.lateH ?? Infinity);
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {w ? <Pill tone={w.tone}>{w.text}</Pill> : run ? <Pill tone="green">Growing · cycle {m!.cycle!.cycle_no}</Pill> : wait ? <Pill tone="violet">New · not started</Pill> : m ? <Pill tone="blue">{STATE_LABEL[m.state]}</Pill> : null}
        {!w && card?.done.map((x) => <span key={x} className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">✓ {x}</span>)}
        {waitH != null && card && !card.running && <span className={`ml-auto text-xs tabular-nums ${late ? 'font-semibold text-red-700' : 'text-slate-500'}`}>waiting {waitText(waitH)}</span>}
      </div>
      {wait && wait.cycles_done > 0 && (
        <div><p className="mb-1 text-xs font-medium text-slate-600">After cycle {lastCycleNo(wait)}</p>
          <ol className="space-y-1 text-sm">
            <li className="flex justify-between gap-2"><span>✓ Cycle {lastCycleNo(wait)} ended · {pieces && !r?.steps.some((x) => x.mode === 'separate') ? 'separate pieces' : chocNo ? <PeCode no={chocNo} hint={chint} /> : pieces ? 'chocolate' : 'chocolate (no. on sync)'}</span><span className="shrink-0 text-slate-500">{when(lc?.end_at ?? null)}</span></li>
            {(r?.steps ?? []).map((x, k) => (
              <li key={k} className="flex justify-between gap-2"><span>{x.back_at ? '✓' : '…'} {x.dept === 'laser' ? `Laser · ${x.what}${x.mode === 'separate' ? ' · seeds became new blocks' : ''}` : `Polish · ${x.what}`}{x.back_at ? '' : ' · not back yet'}</span>
                <span className="shrink-0 text-slate-500">{when(x.back_at ?? x.out_at)}</span></li>))}
          </ol></div>)}
      {lc?.final_pending && lc.cycle_id && <FinalDecide cycleId={lc.cycle_id} avg={lc.avg_final} cycleNo={lc.cycle_no} />}
      {first && <Button full href={first.href}>{first.label}</Button>}
      {rest.map((a) => <Button key={a.href} full kind="secondary" href={a.href}>{a.label}</Button>)}
      {w?.text === 'At laser' && <p className="text-sm text-slate-600">Receive it in <a className="font-semibold underline" href="/laser">Laser</a>: each seed becomes a new block (B…).</p>}
      {canStart && (
        free.length ? <div><p className="mb-1.5 text-sm font-semibold text-slate-700">{first ? 'Or start the next cycle on' : 'Start on'}</p>
          <div className="flex flex-wrap gap-2">{free.map((x) => <Button key={x.id} kind={first ? 'secondary' : 'primary'} href={`/machine?code=${x.code}&do=start&batch=${id}`}>{x.code}</Button>)}</div></div>
          : <p className="text-sm text-slate-500">No cleaned machine free to start the next cycle.</p>)}
    </Card>);
}

/** The last cycle ended without the "Final" tick (owner 09-12-2026, Doc74): mark the batch finished afterwards.
 *  Separated pieces become finished pieces (final details → owner, or the laser to be cut); a chocolate becomes a final chocolate. */
function FinishBatch({ b }: { b: Batch }) {
  const { person, boot } = useSession(); const { gate, pinEl } = usePinGate(); const [ask, setAsk] = useState(false);
  if (!person) return null;
  const admin = isPlainAdmin(person, boot); const warn = finalWarning(b.last_cycle?.avg_final ?? b.last_cycle?.chocolate?.height, lastCycleNo(b));
  if (!ask) return <button type="button" onClick={() => setAsk(true)} className="flex min-h-11 items-center text-sm font-medium text-slate-600 underline">Mark batch finished</button>;
  return (
    <div className="w-full rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
      <p>Mark <b>{batchTitle(b, 'this batch')}</b>{b.batch_no && <span className="text-slate-500"> ({b.batch_no})</span>} finished after cycle {lastCycleNo(b)}? No more cycles can be started on it.
        {b.last_cycle?.output === 'pieces' ? ' Its pieces become finished pieces.' : ' Its chocolate becomes a final chocolate (the laser separates it into finished pieces).'}</p>
      {warn && <p role="alert" className="mt-2 font-semibold">⚠ {warn}</p>}
      {!admin && <p className="mt-2">Only an Admin locks it: this asks them, and nothing is locked until they approve.</p>}
      <div className="mt-2 flex gap-2">
        <Button onClick={() => gate(`Mark ${b.batch_no ?? 'batch'} finished`, async () => { await act('batch.finish', { batch_id: b.id, final_pending: !admin }, person.id); setAsk(false); })}>{admin ? 'Mark finished' : 'Ask the Admin'} · PIN</Button>
        <Button kind="secondary" onClick={() => setAsk(false)}>Cancel</Button>
      </div>
      {pinEl}
    </div>);
}

export default function BatchPage() { return <Suspense fallback={<Loading text="Loading…" />}><BatchInner /></Suspense>; }
