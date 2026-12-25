'use client';
import { Button, Page } from '@/components/ui';
import OpenJobCard from '@/components/OpenJobCard';
import { PeCode } from '@/components/PeCode';
import { fetchOpenJob, type OpenJob } from '@/lib/openJob';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import Scanner from '@/components/Scanner';
import { useTouch } from '@/lib/device';
import { challanHref, labelBatch, normalizeScan, parseChallan, parseLabel, unwrapScanUrl } from '@/lib/shortcode';
import { supabase } from '@/lib/supabase';
import { isOwner } from '@/lib/desk';
import { type ScanHit, scanRoute, withBatch } from '@/lib/scanRoute';
import { type PeInfo, peName } from '@/lib/peCode';
import { useHandovers } from '@/lib/handover';
import { usePeNames } from '@/lib/peNames';
import { infoOf } from '@/lib/scanAsk';
import { findHandovers, OLD_HALF, type PeParts, readScan } from '@/lib/scanResolve';
import { useSession } from '@/lib/session';

export default function Scan() {
  const { person, boot } = useSession();
  const router = useRouter(); const [q, setQ] = useState(''); const [found, setFound] = useState(false); const touchDevice = useTouch(); const [noCam, setNoCam] = useState(false); const touch = touchDevice === null ? null : touchDevice && !noCam;
  useEffect(() => { router.prefetch('/piece'); }, [router]);
  // the label QR already holds the number, carats and size: hand them on so the piece page shows them instantly
  const [msg, setMsg] = useState(''); const [note, setNote] = useState(''); const [pickFrom, setPickFrom] = useState<PeInfo[] | null>(null); const [atJob, setAtJob] = useState<{ j: OpenJob; to: string; no: string } | null>(null);
  const { mine } = useHandovers(); usePeNames(mine.flatMap((h) => (h.pieces ?? []).map((p) => p.no)));
  const open = (code: string, scanned: string, batch = labelBatch(scanned)) => {
    setPickFrom(null); setAtJob(null); setNote(''); const raw = unwrapScanUrl(scanned);   // a label QR that is a /scan?c= link (box stock labels, owner 20-12-2026)
    const s = readScan(scanned);
    // a lot that waits for my signature is opened first, also by the slip of the chocolate its pieces came from (owner 23-12-2026)
    const wait = findHandovers(s, mine, infoOf); if (wait.sure) { router.push(`/receive?h=${wait.ids[0]}`); return; }
    // the old label of an issued half names the packet that STAYED: never opened by itself, the person sees what the code can mean
    if (s.oldHalf) { setMsg('Opening…'); void openHalf(s.said, s.pe); return; }
    // the new one names its job: the job while it is out, else its challan with the pieces
    if (s.job?.kind && s.job.id && s.pe) { void openJob(s.job.kind as 'laser' | 'polish', s.job.id, s.said); return; }
    // a storage box label (PEARLBOX|id|BOX-3) or a typed box number: open the box and its list (owner 09-12-2026)
    const bx = raw.trim().match(/^PEARLBOX[^A-Za-z0-9]+([0-9a-f-]{36})/i); const bn = raw.trim().match(/^(BOX|PKT)[^A-Za-z0-9]?(\d{1,6})$/i);
    if (bx || bn) { router.push(bx ? `/boxes?box=${bx[1].toLowerCase()}` : `/boxes?no=${bn![1].toUpperCase()}-${bn![2]}`); return; }
    // a challan: open the job to receive it (owner 09-12-2026)
    const ch = parseChallan(raw);
    if (ch) {
      setMsg(`Opening ${ch.no || 'the challan'}…`);
      void supabase().rpc('challan_lookup', { p_code: ch.no || 'none' }).then(({ data }) => {
        const r = data as { type: 'laser' | 'polish' | 'transfer' | 'cylinder'; id: string; open: boolean } | null;
        if (r) router.push(challanHref(r.type, r.id, r.open));
        else if (ch.kind && ch.id) router.push(challanHref(ch.kind, ch.id, true));   // offline or not yet on the server: try the job itself
        else { setMsg(`No job found for ${ch.no}.`); setFound(false); }
      });
      return;
    }
    // universal scan (owner 19-12-2026): ask the server where this label belongs for me (handover to accept, my job, batch, machine)
    if (navigator.onLine) {
      setMsg('Opening…');
      void supabase().rpc('scan_lookup', { p_code: code }).then(({ data }) => {
        const hit = data as ScanHit | null;
        if (hit?.type === 'choose') { setPickFrom(hit.options ?? []); setMsg(''); return; }
        const to = hit ? scanRoute(hit, person?.role, isOwner(person, boot)) : null;
        // a packet at the laser or at polish: its job first, the packet is one tap further (25-12-2026). A piece shows its job on its own page
        if (hit?.type === 'packet' && to && !hit.handover_id) { void fetchOpenJob('packet', hit.id).then((j) => { if (j) { setAtJob({ j, to, no: hit.no }); setMsg(''); } else router.push(to); }); return; }
        // a plain piece keeps the label's own number / ct / size on the piece page (shown at once)
        if (to && !to.startsWith('/piece')) router.push(withBatch(to, batch)); else toPiece(hit && !parseLabel(raw) ? hit.no : code, raw);   // a Pearl Exim code (CH · PE04-DEC01 · C2) opens by the number it stands for
      });
      return;
    }
    toPiece(code, raw);
  };
  const openHalf = async (said: string, pe: PeParts | null) => {
    const { data } = navigator.onLine && pe ? await supabase().rpc('pe_lookup', { p_q: `PK · ${pe.machine}-${pe.key}${pe.yy ? `-${pe.yy}` : ''}${pe.cycle ? ` · C${pe.cycle}` : ''}` }) : { data: null };
    setMsg(''); setNote(OLD_HALF); setPickFrom((data as PeInfo[] | null) ?? []); setQ(said);
  };
  const openJob = async (kind: 'laser' | 'polish', id: string, said: string) => {
    setMsg(`Opening ${said}…`); if (!navigator.onLine) { router.push(challanHref(kind, id, true)); return; }
    const { data } = await supabase().rpc('process_challan', { p_type: kind, p_ids: [id] }); const no = (data as { jobs?: { job_no: string | null }[] } | null)?.jobs?.[0]?.job_no;
    const { data: at } = no ? await supabase().rpc('challan_lookup', { p_code: no }) : { data: null };
    router.push(challanHref(kind, id, (at as { open: boolean } | null)?.open ?? true));
  };
  const toPiece = (code: string, raw: string) => {
    const l = parseLabel(raw); const qs = new URLSearchParams({ q: code });
    if (l?.no) qs.set('no', l.no); if (l?.ct) qs.set('ct', l.ct); if (l?.dims) qs.set('d', l.dims);
    router.push(`/piece?${qs}`);
  };
  // opened from a label's QR link with a phone camera: /scan?c=CH_1008 or /scan?c=PEARLBOX|<id>|PKT-5 (owner 20-12-2026)
  const linked = useRef(false);
  useEffect(() => {
    if (linked.current || !person) return; const c = new URLSearchParams(location.search).get('c'); if (!c) return;
    const t = setTimeout(() => { linked.current = true; open(normalizeScan(c), c, labelBatch(location.pathname + location.search)); }, 0);
    return () => clearTimeout(t);
  });
  return (
    <Page title="Scan any label" sub="Batch, chocolate, packet, block, seed, machine or challan">
      {touch === null ? null : touch ? <Scanner paused={found} onNoCamera={() => setNoCam(true)} onCode={(c, raw) => { setFound(true); open(c, raw); }} />
        : <p className="rounded-2xl bg-white p-4 text-slate-600 shadow-sm">🔫 Scan the label with the <b>barcode gun</b>, or type the code and press Enter.</p>}
      {msg && <p className="rounded-xl bg-sky-50 p-3 text-sky-900" role="status">{msg}</p>}
      {atJob && <section aria-label="Scanned packet" className="space-y-2">
        <h2 className="text-lg"><PeCode no={atJob.no} /></h2><OpenJobCard j={atJob.j} />
        <Button kind="secondary" full href={atJob.to}>Open the packet</Button>
        <button type="button" onClick={() => { setAtJob(null); setFound(false); }} className="h-11 text-sm font-medium text-slate-600 underline">Scan again</button>
      </section>}
      {pickFrom && <section aria-label="Which one?" className="rounded-2xl bg-white p-4 shadow-sm">
        {note && <p role="alert" className="mb-2 rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-900">{note}</p>}
        <h2 className="font-semibold text-slate-900">{!pickFrom.length ? 'No packet of this run is in stock now.' : note ? 'Packets of this run now' : `${pickFrom.length} share this code. Which one?`}</h2>
        <ul className="mt-1 divide-y divide-slate-100">{pickFrom.map((o) => (
          <li key={o.id}><button type="button" onClick={() => open(o.no, o.no)} className="flex min-h-14 w-full items-center justify-between gap-3 py-2 text-left">
            <span className="min-w-0"><b className="block text-slate-900">{peName(o) ?? o.no}</b><span className="text-sm text-slate-600">{[...new Set([o.serial, o.no])].filter(Boolean).join(' · ')}</span></span>
            <span className="shrink-0 text-sm text-slate-600">{(o.status ?? '').replace(/_/g, ' ')} ›</span></button></li>))}</ul>
        <button type="button" onClick={() => { setPickFrom(null); setFound(false); }} className="mt-2 h-11 text-sm font-medium text-slate-600 underline">Scan again</button>
      </section>}
      <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) open(normalizeScan(q), q); }} className="flex gap-2">
        <input className="h-12 flex-1 rounded-xl border border-slate-300 px-3" placeholder="Scan or type code" value={q} onChange={(e) => setQ(e.target.value)}
          autoFocus={touch === false} onBlur={(e) => { if (touch === false) setTimeout(() => e.target.focus(), 0); }} aria-label="Code" />
        <button className="h-12 rounded-xl bg-slate-900 px-5 font-semibold text-white">Open</button>
      </form>
    </Page>
  );
}
