'use client';
import { batchCode } from '@/lib/peCode';
import { usePeNames } from '@/lib/peNames';
import { holdPlace } from '@/lib/hold';
import BoxMark, { type MarkBox } from '@/components/boxes/BoxMark';
import StandingFacts from '@/components/StandingFacts';
import { mayBoxes } from '@/lib/desk';
import { KindPill, kindOf, TINT } from '@/components/KindPill';
import { PeCode } from '@/components/PeCode';
import { FixPieces } from '@/components/AdminFix';
import { isOwner } from '@/lib/desk';
import { isPlainAdmin } from '@/lib/sop';
import { batchName } from '@/lib/batchName';
import { announce } from '@/lib/saved';
import KodllinRecord from '@/components/KodllinRecord';
import Passes from '@/components/Passes';
import RunHistory from '@/components/RunHistory';
import { usePinGate } from '@/components/SignOff';
import OpenJobCard, { useOpenJob } from '@/components/OpenJobCard';
import SeedStartOf from '@/components/SeedStart';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { openLabels } from '@/lib/labels';
import { normalizeScan } from '@/lib/shortcode';
import { useSession } from '@/lib/session';
import { keepPage, keptPage, seenRow } from '@/lib/pieceSeen';
import { supabase } from '@/lib/supabase';
import { BatchName, Loading, Pill, Swap } from '@/components/ui';
import { EV } from '@/lib/events';
import RouteLine from '@/components/RouteLine';
import { eventRoute } from '@/lib/route';
import PhotoInput from '@/components/PhotoInput';
import { PhotoStrip } from '@/components/Thumb';
import { photoCaption, stripOrder, useGallery } from '@/lib/thumbs';
import { type PhotoRef, photoLinks, photosUploaded, uploadPendingPhotos } from '@/lib/photos';

/* eslint-disable @typescript-eslint/no-explicit-any -- piece_history returns a different shape per piece type */
const t = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const dims = (p: any) => `${p.weight ?? p.current_weight ?? '—'} ct · ${p.length ?? '—'} × ${p.width ?? '—'} × ${p.height ?? '—'} mm`;
const link = (no: string) => `/piece?q=${encodeURIComponent(no)}`;

/** one line of the family tree: number (link) · where it grew · lot · weight */
/** the batch name (machine · run) on the piece page, same badge as everywhere else (owner 09-12 / 10-12-2026) */
function MachineBadge({ m, run }: { m?: string | null; run?: string | null }) {
  return m || run ? <span className="mx-1 align-middle"><BatchName machine={m} run={run} /></span> : null;
}
function LineageRow({ s, here }: { s: any; here?: boolean }) {
  const where = s.batch_no ?? s.lot;   // the code says the machine and run; the batch no. stays small (owner 23-12-2026)
  const how = s.type === 'seed' ? (s.kind === 'slice' ? 'sliced seed' : s.kind === 'purchased' ? s.text : s.kind === 'seed_removal' ? 'recovered seed' : 'seed')
    : s.type === 'chocolate' ? 'chocolate' : `block${s.grow_count ? ` · grown ${s.grow_count}×` : ''}`;
  const nm = s.name?.machine || s.name?.run ? s.name : { machine: s.machine, run: s.run ?? s.run_no };   // 0123: the batch it grew in, both ways
  return (<span className="flex min-h-11 items-center justify-between gap-2">
    <span><KindPill kind={kindOf(s.type)} />{' '}
      {here ? <PeCode no={s.no} hint={nm} /> : <Link href={link(s.code ?? s.no)} className="underline decoration-sky-700"><PeCode no={s.no} hint={nm} /></Link>}
      <span className="block text-xs text-slate-600">{[how, where, s.height != null && `h ${Number(s.height)} mm`].filter(Boolean).join(' · ')}</span>
      {s.packet?.id && <Link href={`/packet?id=${s.packet.id}`} className="block text-xs font-semibold text-slate-900 underline">in <PeCode no={s.packet.no} /></Link>}</span>
    <span className="shrink-0 text-xs tabular-nums text-slate-500">{s.weight != null ? `${Number(s.weight)} ct` : ''}</span></span>);
}

const STATUS_TONE: Record<string, 'green' | 'red' | 'blue' | 'neutral'> = { available: 'green', finished: 'green', scrap: 'red', scrapped: 'red', in_batch: 'blue', at_laser: 'blue', at_polish: 'blue' };
/** A chocolate's blocks (owner 16-12-2026): "Separated into N blocks", each a link with weight, height and status, and the packets
 *  holding them as links to the packet. */
function Separated({ rows }: { rows: any[] }) {
  const packets = [...new Map(rows.filter((r) => r.packet?.id).map((r) => [r.packet.id, r.packet])).values()];
  const name = usePeNames(packets.map((k: any) => k.no));
  const inPkt = (id: string) => rows.filter((r) => r.packet?.id === id).length;
  return (<section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="Separated blocks">
    <h2 className="font-bold">Separated into {rows.length} block{rows.length === 1 ? '' : 's'}</h2>
    {packets.length > 0 && <div className="mt-1.5 flex flex-wrap gap-2" role="group" aria-label="Packets">{packets.map((k: any) => (
      <Link key={k.id} href={`/packet?id=${k.id}`} className={`inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-semibold ${TINT.packet}`}>
        {name(k.no).code}<span className="font-normal">· {inPkt(k.id)} block{inPkt(k.id) === 1 ? '' : 's'}</span></Link>))}</div>}
    <ul className="mt-2 divide-y divide-slate-100 text-sm">{rows.map((r) => (
      <li key={r.id} className="flex min-h-12 items-center justify-between gap-2 py-1.5">
        <span className="min-w-0"><Link href={link(r.no)} className="underline decoration-sky-700"><PeCode no={r.no} /></Link>
          <span className="block text-xs text-slate-600">{r.weight != null ? `${Number(r.weight)} ct` : '— ct'} · h {r.height != null ? `${Number(r.height)} mm` : '—'}
            {r.packet?.id && <> · <Link href={`/packet?id=${r.packet.id}`} className="font-semibold text-slate-900 underline">{name(r.packet.no).code}</Link></>}</span></span>
        <Pill tone={STATUS_TONE[r.status] ?? 'neutral'}>{String(r.status ?? '').replace(/_/g, ' ')}</Pill></li>))}</ul>
  </section>);
}

/** Where this piece came from (back to the purchased seed) and everything grown or sliced from it (owner 07-12-2026, G25) */
function Genealogy({ lin, type }: { lin: { back: any[]; forward: any[] }; type?: string }) {
  const back = [...lin.back].reverse();   // oldest first
  return (<section className="rounded-2xl bg-white p-4 shadow-sm" aria-label="Genealogy">
    <h2 className="mb-1 font-bold">Genealogy</h2>
    {back.length > 1 && <><p className="text-xs text-slate-500">Came from (oldest first)</p>
      <ol className="border-l-2 border-slate-200 pl-3 text-sm">{back.map((s, i) => <li key={s.id}><LineageRow s={s} here={i === back.length - 1} /></li>)}</ol></>}
    {lin.forward.length > 0 && <><p className="mt-3 text-xs text-slate-500">{type === 'chocolate' ? 'Grown or sliced from its blocks' : 'Grown or sliced from it'}</p>
      <ul className="text-sm">{lin.forward.map((s) => <li key={`${s.type}${s.id}`} style={{ marginLeft: `${(s.depth - 1) * 12}px` }} className="border-l-2 border-slate-200 pl-3"><LineageRow s={s} /></li>)}</ul></>}
  </section>);
}

function PieceInner() {
  const sp = useSearchParams(); const q = normalizeScan(sp.get('q') ?? ''); const router = useRouter();
  const quick = { no: sp.get('no'), ct: sp.get('ct'), d: sp.get('d') };   // from the label QR: shown at once, before the server answers
  const { person, online, can, boot } = useSession(); const [fix, setFix] = useState(false); const { gate, pinEl } = usePinGate();
  const who = person?.id ?? ''; const row = useMemo(() => seenRow(q), [q]);   // the list row it was tapped on, and the last answer for it
  const [data, setData] = useState<any>(() => keptPage<any>(who, q)?.data); const [urls, setUrls] = useState<Record<string, string>>(() => keptPage<any>(who, q)?.urls ?? {}); const [full, setFull] = useState<Record<string, string>>({});
  const [looking, setLooking] = useState(false);   // the purchase photo is still being looked for: its place is kept
  const pname = usePeNames([]); const job = useOpenJob('piece', data?.piece?.id);   // at the laser / polish now
  const [grown, setGrown] = useState<{ machine: string | null; run: string | null } | null>(null);
  const [growth, setGrowth] = useState<any[]>([]); const [story, setStory] = useState(0); const [lin, setLin] = useState<{ back: any[]; forward: any[] } | null>(null);
  const [reason, setReason] = useState(''); const [msg, setMsg] = useState<string | null>(null);
  const [newPh, setNewPh] = useState<PhotoRef[]>([]); const [phBusy, setPhBusy] = useState(false);
  // a chocolate has no photos of its own: its cycle's result / its batch's layout photo heads the page (owner 16-12-2026)
  const chocGallery = useGallery('chocolate', data?.type === 'chocolate' && !(data?.photos ?? []).length ? data?.piece?.id : null);
  const load = useCallback(async () => {
    // the list row gives type and id: the purchase photo is then asked for side by side with the history, not after it
    const row = seenRow(q); const purchase = (type: string, id: string) => supabase().rpc('piece_purchase_photos', { p_type: type, p_id: id }).then(({ data: pp }) => (pp as any[]) ?? []);
    const early = row && row.type !== 'chocolate' ? purchase(row.type, row.id) : null;
    if (early) void Promise.resolve(early).then((pp) => photoLinks(pp.map((x) => x.path))).catch(() => {});   // its links are ready (kept in memory) when the history is
    const { data: d0, error } = await supabase().rpc('piece_history', { p_query: q }); let d = d0;
    if (error) { setMsg(error.message); setData(null); return; }
    // photo of the purchase this piece (or the piece its line started from) came in (owner 08-12-2026)
    if (d?.piece?.id && (d?.type === 'seed' || d?.type === 'block')) {
      if (!keptPage(who, q)) { setLooking(true); setData(d); }   // the page now, its photo when that is found
      const pp = await (early && row!.id === d.piece.id ? early : purchase(d.type, d.piece.id));
      const have = new Set((d.photos ?? []).map((x: any) => x.path));
      d = { ...d, photos: [...pp.filter((x) => !have.has(x.path)).map((x) => ({ ...x, purchase: true })), ...(d.photos ?? [])] };
    }
    setLooking(false); setData(d); keepPage(who, q, { data: d, urls: keptPage<any>(who, q)?.urls ?? {} });
    // the machine it grew on, the same way the label finds it (chocolates have no batch line of their own)
    const key = d?.piece?.chocolate_no ?? d?.piece?.block_no ?? d?.piece?.seed_no ?? d?.piece?.no;
    if (key) void supabase().rpc('piece_label_info', { p_keys: [key] }).then(({ data: m }) => setGrown(((m as any) ?? {})[key] ?? null));
    if (d?.piece?.id && d?.type !== 'chocolate') void supabase().rpc('piece_growth', { p_id: d.piece.id }).then(({ data: g }) => setGrowth((g ?? []) as any[]));
    if (d?.type === 'seed' || d?.type === 'block' || d?.type === 'chocolate') void supabase().rpc('piece_lineage', { p_query: q }).then(({ data: l }) => setLin((l as any) ?? null));
    const paths: string[] = (d?.photos ?? []).map((p: any) => p.path);
    if (paths.length) {
      const small = await photoLinks(paths); setUrls(small); keepPage(who, q, { data: d, urls: small });   // previews do not wait for the originals' links
      setFull(await photoLinks(paths, 'original'));
    }
  }, [q, who]);
  useEffect(() => { if (online) void load(); }, [load, online, person?.id]);   // again after a person switch (a refused lookup can now succeed)

  if (!online && !quick.no) return <p className="p-6">Piece history needs internet.</p>;
  if (data === undefined || (!online && quick.no)) return quick.no ? (
    <main className="mx-auto w-full max-w-2xl space-y-4 px-4 pb-6 pt-4">
      <div><Pill tone="neutral">scanned</Pill>
        <h1 className="mt-2 break-all text-2xl font-bold tracking-tight">{quick.no}</h1>
        <p className="mt-1 text-lg font-semibold tabular-nums">{[quick.ct && `${quick.ct} ct`, quick.d && `${quick.d.replace(/x/g, ' × ')} mm`].filter(Boolean).join(' · ')}</p>
        <p className="text-sm text-slate-500">{q} · {online ? 'loading status and history…' : 'status and history need internet'}</p></div>
    </main>) : row ? (
    <main className="mx-auto w-full max-w-2xl space-y-4 px-4 pb-6 pt-4" aria-busy="true">
      <div className="surface px-3.5 py-2.5"><div className="flex items-center gap-2"><KindPill kind={kindOf(row.type)} />
          <Pill tone={row.status === 'available' ? 'green' : row.status === 'scrap' ? 'red' : 'neutral'}>{row.status}</Pill></div>
        <h1 className="mt-1.5 flex text-2xl tracking-tight"><PeCode no={row.no} hint={{ machine: row.machine, run: row.run, size: row.length }} serial={false} now /></h1>
        <p className="mt-1 break-all text-sm text-slate-500">{[...new Set([row.code, row.no])].filter(Boolean).join(' · ')}</p>
        <p className="text-sm text-slate-600">{[row.barcode, row.weight != null && dims(row), row.color].filter(Boolean).join(' · ')}</p></div>
      <PhotoStrip photos={undefined} label={row.code ?? row.no} />
    </main>) : <p className="p-6 text-slate-500">Looking up {q}…</p>;
  // a refused or failed lookup is not "nothing found" (replay Doc74 09-12-2026: a person signed in without internet saw "Nothing found")
  if (data === null) return <main className="p-6">{msg
    ? <p className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-800" role="alert">{/NOT_ALLOWED/.test(msg) ? `Could not look up ${q}: switch person once with internet, then try again.` : `Could not look up ${q}: ${msg}`}</p>
    : <p className="mb-3">Nothing found for <b>{q}</b>.</p>}<Link href="/scan" className="underline">Scan again</Link></main>;
  const p = data.piece; const no = p.seed_no ?? p.block_no ?? p.chocolate_no;
  const canScrap = !!person && !isOwner(person, boot) && can('stock.scrap') && data.type !== 'chocolate'; const fixer = online && isPlainAdmin(person, boot) && !!p.id;
  return (
    <main className="mx-auto w-full max-w-2xl space-y-4 px-4 pb-6 pt-4"
      data-tab-title={[p.short_code, (grown?.machine || grown?.run) ? batchName(grown.machine, grown.run) : p.batch ? batchName(p.batch.machine, p.batch.run ?? p.batch.run_no) : null].filter(Boolean).join(' · ')}>
      <div className="surface px-3.5 py-2.5" data-hero>
        <div className="min-w-0">
        <div className="flex items-center gap-2"><KindPill kind={kindOf(data.type)} />
          {data.hold ? <Pill tone="amber">On hold · {holdPlace(data.hold)}</Pill> : <Pill tone={p.status === 'available' ? 'green' : p.status === 'scrap' ? 'red' : 'neutral'}>{p.status}</Pill>}</div>
        {/* the Pearl Exim code is the title, the DB numbers small under it (owner 23-12-2026) */}
        {(() => { const bn = grown?.machine || grown?.run ? grown : p.batch ? { machine: p.batch.machine, run: p.batch.run ?? p.batch.run_no } : null;
          return <><h1 className="mt-1.5 flex text-2xl tracking-tight"><PeCode no={no} hint={{ machine: bn?.machine, run: bn?.run, size: p.length }} serial={false} now /></h1>
            <p className="mt-1 break-all text-sm text-slate-500">{[...new Set([p.short_code, no])].filter(Boolean).join(' · ')}</p></>; })()}
        <p className="text-sm text-slate-600">{p.barcode} · {dims(p)}{p.size_band ? ` · ${p.size_band}` : ''}{p.color ? ` · ${p.color}` : ''}{p.stress ? ` · ${p.stress}` : ''}</p>
        {(data.type === 'seed' || data.type === 'block') && <StandingFacts piece={{ type: data.type, id: p.id }} weight={Number(p.weight ?? p.current_weight) || null} cycle={data.cycles?.length ? Math.max(...data.cycles.map((c: any) => c.cycle_no)) : null} />}
        {(data.type === 'chocolate' || data.type === 'block') && job?.dept !== 'laser' && <SeedStartOf id={p.id} />}
        {/* held out of its batch (0165): the reason, since when */}
        {data.hold && <p className="mt-1.5 rounded-lg bg-amber-400/15 px-2.5 py-1.5 text-sm text-amber-900" role="status"><b>On hold</b>{data.hold.reason ? ` · ${data.hold.reason}` : ''}{data.hold.cycle ? ` · before cycle ${data.hold.cycle}` : ''}{data.hold.at ? ` · ${new Date(data.hold.at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}` : ''}</p>}
        </div>
      </div>
      {job && <OpenJobCard j={job} seed={data.type === 'chocolate' || data.type === 'block' ? p.id : null} />}
      {/* photos right under the title (owner 16-12-2026, photo-first): whole, never cropped again; none → no strip */}
      {(() => { const own = stripOrder<any>((data.photos ?? []).filter((ph: any) => urls[ph.path]))
          .map((ph: any) => ({ src: urls[ph.path], full: full[ph.path] ?? null, caption: ph.purchase ? 'Purchase' : photoCaption({ kind: ph.kind, cycle_no: ph.cycle_no ?? null }), taken_at: ph.taken_at ?? null }));
        const loading = looking || (data.photos ?? []).length > 0 && !Object.keys(urls).length;
        return <PhotoStrip photos={loading ? undefined : own.length ? own : data.type === 'chocolate' ? chocGallery : []} label={pname(no).code} />; })()}

      <section className="grid grid-cols-1 gap-2 rounded-2xl bg-white p-4 text-sm shadow-sm ring-1 ring-slate-900/5">
        {p.origin?.lab && <div>Came from: <b>Lab</b> · {p.origin.block_no
          ? <>Sliced from block <Link className="font-semibold text-slate-900 underline" href={link(p.origin.block_no)}><PeCode no={p.origin.block_no} /></Link>{p.origin.batch_no ? <> · {p.origin.text.split(' · ').slice(1).join(' · ')}</> : null}</>
          : p.origin.text}</div>}
        {grown?.machine && <div>{data.type === 'seed' ? 'Grown on' : pname(no).info?.now ? 'Now in' : 'Grown on'}: <MachineBadge m={grown.machine} run={grown.run} /></div>}
        {p.purchase && <div>Purchase (from outside): <b>{p.purchase.purchase_no}</b> · {p.purchase.date} · {p.purchase.party ?? ''}</div>}
        {data.type === 'chocolate' && <BoxLine no={no} />}
        {p.batch && <div>Batch: <PeCode no={p.batch.batch_no} hint={{ kind: 'batch', machine: p.batch.machine, run: p.batch.run ?? p.batch.run_no }} /> · <Link href={`/result?q=${encodeURIComponent(p.batch.batch_no)}`} className="font-medium text-slate-900 underline">Result sheet</Link></div>}
        {p.parent && <div>Parent block: <Link className="font-semibold text-slate-900 underline" href={link(p.parent.no)}><PeCode no={p.parent.no} /></Link></div>}
        {p.seed && <div>Seed: <Link className="font-semibold text-slate-900 underline" href={link(p.seed.no)}><PeCode no={p.seed.no} /></Link> ({p.seed.status}){p.seed_separated ? ' · separated' : ''}</div>}
        {p.chocolate && <div>From chocolate: <Link className="font-semibold text-slate-900 underline" href={link(p.chocolate.no)}><PeCode no={p.chocolate.no} /></Link></div>}
        {p.grow_count != null && data.type !== 'chocolate' && <div>Grown {p.grow_count} time{p.grow_count === 1 ? '' : 's'}</div>}
        {p.scrap_reason && <div className="text-red-700">Scrap reason: {p.scrap_reason}</div>}
        {(data.children ?? []).length > 0 && <div>{data.type === 'seed' ? 'Blocks grown on it' : 'Child pieces'}: {data.children.map((c: any) => (
          <Link key={c.no} href={link(c.no)} className="mr-2 inline-block font-semibold text-slate-900 underline"><PeCode no={c.no} /></Link>))}</div>}
        <button onClick={() => openLabels([{ no, barcode: p.barcode, line2: `${p.weight ?? p.current_weight ?? ''} ct`, code: p.short_code, weight: p.weight ?? p.current_weight, pcs: data.type === 'chocolate' ? p.total_pieces ?? null : null, color: p.color ?? null, length: p.length, width: p.width, height: p.height }], router)} className="mt-1 h-11 rounded-xl border border-slate-300">Print label</button>
      </section>

      {lin && data.type === 'chocolate' && lin.forward.some((x) => x.depth === 1) && <Separated rows={lin.forward.filter((x) => x.depth === 1)} />}
      {lin && (data.type === 'chocolate' ? lin.forward.some((x) => x.depth > 1)
        : lin.back.length > 1 || lin.forward.length > 0) && <Genealogy lin={data.type === 'chocolate' ? { back: [], forward: lin.forward.filter((x) => x.depth > 1) } : lin} type={data.type} />}

      {(data.batches ?? []).length > 0 && <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-2 font-bold">Batches</h2>
        <ul className="text-sm">{data.batches.map((b: any, i: number) => <li key={i}><Link href={`/result?q=${encodeURIComponent(b.batch_no)}`} className="underline decoration-sky-700"><PeCode no={b.batch_no} hint={{ kind: 'batch', machine: b.machine, run: b.run ?? b.run_no }} /></Link> · cell {b.cell_no} · {b.status}</li>)}</ul>
      </section>}

      {/* every cycle it grew in: Kodllin, paper sheet and this app (owner 24-12-2026); the two short lists stay for when there is no internet */}
      <RunHistory type={data.type} id={p.id} onStory={setStory} />
      <Passes type={data.type} id={p.id} folded />
      {!story && (data.cycles ?? []).length > 0 && <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-2 font-bold">Cycles</h2>
        <ul className="divide-y divide-slate-100 text-sm">{data.cycles.map((c: any) => (
          <li key={c.cycle_no} className="py-1.5">C{c.cycle_no} {batchCode(c.machine ?? null, c.run_no)} · {c.avg_growth_rate ?? '—'} µm/h · MKB {c.mkb_pct ?? '—'} · net {c.net_weight ?? '—'} ct{c.is_final ? ' · final' : ''}</li>))}</ul>
      </section>}

      {!story && growth.length > 0 && <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-2 font-bold">Growth per cycle</h2>
        <ul className="divide-y divide-slate-100 text-sm">{growth.map((g: any, i: number) => (
          <li key={i} className="flex items-baseline justify-between gap-2 py-1.5">
            <span><Link href={`/batch?id=${g.batch_id}`} className="underline decoration-sky-700"><PeCode no={g.batch_no} hint={{ kind: 'batch', machine: g.machine, run: g.run ?? g.run_no, cycle: g.cycle_no }} /></Link> · cell {g.cell_no}<span className="block text-xs text-slate-500">{g.hours ? `${Number(g.hours).toFixed(0)} h` : ''}{g.status === 'running' ? ' · growing' : ''}{g.is_final ? ' · final' : ''}</span></span>
            <span className="text-right tabular-nums">{g.start != null ? Number(g.start).toFixed(2) : '—'} → <b>{g.final != null ? Number(g.final).toFixed(2) : '—'}</b> mm<span className="block text-xs text-slate-500">{g.rate != null ? `${Number(g.rate).toFixed(2)} µm/h` : ''}</span></span>
          </li>))}</ul>
      </section>}


      {(data.type === 'seed' || data.type === 'block') && !!person && !isOwner(person, boot) && can('stock.purchase') && <section className="rounded-2xl bg-white p-4 shadow-sm">
        <PhotoInput label={`Add a photo of this ${data.type}`} kind="piece" value={newPh} onChange={setNewPh} />
        {newPh.length > 0 && <button disabled={phBusy} className="mt-2 h-12 w-full rounded-xl btn-liquid font-semibold disabled:opacity-50" onClick={async () => {
          setPhBusy(true); setMsg(null);
          await uploadPendingPhotos().catch(() => 0);
          if (!(await photosUploaded(newPh.map((x) => x.id)))) { setPhBusy(false); return setMsg('The photo could not be uploaded. Check the internet and try again.'); }
          const { error } = await supabase().rpc('piece_add_photos', { p_type: data.type, p_id: p.id, p_photos: newPh });
          setPhBusy(false);
          if (error) return setMsg(error.message.replace(/_/g, ' '));
          setNewPh([]); announce({ level: 'small', title: 'Photo saved' }); void load();
        }}><Swap on={phBusy} busy="Saving…">{`Save ${newPh.length} photo${newPh.length > 1 ? 's' : ''}`}</Swap></button>}
      </section>}

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="mb-2 font-bold">History</h2>
        <ol className="relative space-y-3 border-l-2 border-slate-200 pl-4">
          {data.events.map((e: any) => (
            <li key={e.id} className="text-sm">
              <span className="absolute -left-[7px] mt-1.5 h-3 w-3 rounded-full bg-slate-400" />
              <div className="font-semibold">{EV[e.event_type] ?? e.event_type}<span className="ml-2 font-normal text-slate-500">{t(e.at)}</span></div>
              <div className="text-slate-600">{e.weight != null ? `${Number(e.weight)} ct` : ''}{e.height != null ? ` · h ${e.height}` : ''}{e.to_status ? ` · ${e.to_status}` : ''}{e.note ? ` · ${e.note}` : ''}</div>
              {eventRoute(e) && <RouteLine r={eventRoute(e)!} />}
            </li>))}
        </ol>
      </section>

      {fixer && <button type="button" onClick={() => setFix(true)} className="press flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl bg-white px-4 text-left shadow-sm ring-1 ring-slate-900/5"><span><span className="block font-semibold text-slate-900">Correct this piece</span><span className="block text-sm text-slate-600">Wrong status, weight, size or colour · Admin</span></span><span aria-hidden className="text-slate-500">›</span></button>}
      {fix && <FixPieces type={data.type} rows={[{ id: p.id, no, status: p.status, weight: p.current_weight ?? p.weight, length: p.length, width: p.width, height: p.height, color: p.color }]} close={() => setFix(false)} done={() => { setFix(false); void load(); }} />}

      {canScrap && <section className="rounded-2xl border border-red-200 bg-red-50 p-4">
        {p.status === 'scrapped'
          ? <button className="h-12 w-full rounded-xl border border-emerald-600 bg-white font-semibold text-emerald-700" onClick={() => gate('Undo scrap', async () => {
              const { error } = await supabase().rpc('scrap_piece', { p_type: data.type, p_id: p.id, p_reason: null, p_undo: true });
              if (!error) { await load(); announce({ level: 'big', title: 'Scrap undone', sub: no }); } setMsg(error ? error.message : 'Scrap undone.'); })}>Undo scrap</button>
          : <div className="flex gap-2"><input className="h-12 min-w-0 flex-1 rounded-xl border border-red-300 px-3" placeholder="Scrap reason" value={reason} onChange={(e) => setReason(e.target.value)} />
              <button disabled={!reason.trim()} className="h-12 rounded-xl bg-red-600 px-4 font-semibold text-white disabled:opacity-40" onClick={() => gate(`Scrap ${no}`, async () => {
                const { error } = await supabase().rpc('scrap_piece', { p_type: data.type, p_id: p.id, p_reason: reason.trim() });
                if (!error) { setReason(''); await load(); announce({ level: 'big', title: 'Piece scrapped', sub: no }); } setMsg(error ? error.message.replace(/_/g, ' ') : 'Scrapped.'); })}>Scrap</button></div>}
      </section>}
      {msg && <p className="text-sm font-medium" role="status">{msg}</p>}
      {pinEl}
      <KodllinRecord type={data.type} id={p.id} />
    </main>
  );
}
/** which storage box a chocolate is kept in (owner 09-12-2026) */
function BoxLine({ no }: { no: string }) {
  const { person, boot } = useSession(); const [b, setB] = useState<(MarkBox & { id: string; box_role?: MarkBox['role'] }) | null>(null);
  useEffect(() => { if (!navigator.onLine) return;
    void supabase().from('chocolates').select('box:storage_boxes!chocolates_box_id_fkey(id, box_no, name, box_role)').eq('chocolate_no', no).maybeSingle()
      .then(({ data }) => setB((data?.box as unknown as typeof b) ?? null)); }, [no]);
  if (!b) return null;
  const mark = <BoxMark b={{ ...b, role: b.box_role }} />;
  return <div className="flex flex-wrap items-center gap-x-2">In box: {mayBoxes(person, boot) ? <Link href={`/boxes?box=${b.id}`} className="underline decoration-sky-700">{mark}</Link> : mark}</div>;
}

/** one page per piece: a link to another piece starts from that piece's own copy, not from the last one's */
function PieceOf() { return <PieceInner key={useSearchParams().get('q') ?? ''} />; }
export default function PiecePage() { return <Suspense fallback={<Loading text="Loading…" />}><PieceOf /></Suspense>; }
