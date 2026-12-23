'use client';
import { Page } from '@/components/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import Scanner from '@/components/Scanner';
import { useTouch } from '@/lib/device';
import { challanHref, labelBatch, normalizeScan, parseChallan, parseLabel, unwrapScanUrl } from '@/lib/shortcode';
import { supabase } from '@/lib/supabase';
import { isOwner } from '@/lib/desk';
import { type ScanHit, scanRoute, withBatch } from '@/lib/scanRoute';
import { type PeInfo, peName } from '@/lib/peCode';
import { useSession } from '@/lib/session';

export default function Scan() {
  const { person, boot } = useSession();
  const router = useRouter(); const [q, setQ] = useState(''); const [found, setFound] = useState(false); const touchDevice = useTouch(); const [noCam, setNoCam] = useState(false); const touch = touchDevice === null ? null : touchDevice && !noCam;
  useEffect(() => { router.prefetch('/piece'); }, [router]);
  // the label QR already holds the number, carats and size: hand them on so the piece page shows them instantly
  const [msg, setMsg] = useState(''); const [pickFrom, setPickFrom] = useState<PeInfo[] | null>(null);
  const open = (code: string, scanned: string, batch = labelBatch(scanned)) => {
    setPickFrom(null); const raw = unwrapScanUrl(scanned);   // a label QR that is a /scan?c= link (box stock labels, owner 20-12-2026)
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
        // a plain piece keeps the label's own number / ct / size on the piece page (shown at once)
        if (to && !to.startsWith('/piece')) router.push(withBatch(to, batch)); else toPiece(hit && !parseLabel(raw) ? hit.no : code, raw);   // a Pearl Exim code (CH · PE04-DEC01 · C2) opens by the number it stands for
      });
      return;
    }
    toPiece(code, raw);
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
      {pickFrom && <section aria-label="Which one?" className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold text-slate-900">{pickFrom.length} share this code. Which one?</h2>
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
