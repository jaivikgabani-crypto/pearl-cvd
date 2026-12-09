'use client';
// History of dept transfers and issues to the owner, newest first (owner 09-12-2026). Read only.
import { useEffect, useMemo, useState } from 'react';
import { List, Page, Row, Section } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/session';

type Kind = 'all' | 'transfer' | 'owner';
type Line = { no: string; code: string | null; weight: number | null };
type Item = { kind: 'transfer' | 'owner'; id: string; no: string; at: string; to: string; from: string | null; by: string | null; pcs: number; ct: number | null; cancelled: boolean; lines: Line[]; href: string };

const DAYS = [7, 30, 90, 365];
const pcs = (n: number) => `${n} ${n === 1 ? 'pc' : 'pcs'}`;
const ctx = (v: number | null) => (v == null ? '' : ` · ${v.toFixed(2)} ct`);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
// CH_1069 is printed as C1069, so both match
const keys = (l: Line) => [l.no, l.code ?? '', l.no.replace(/^CH_/i, 'C')].map(norm);
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function Transfers() {
  const { can } = useSession();
  const [days, setDays] = useState(30); const [kind, setKind] = useState<Kind>('all'); const [q, setQ] = useState('');
  const [items, setItems] = useState<Item[] | null>(null); const [err, setErr] = useState('');
  const allowed = can('reports.view') || can('admin.manage');

  useEffect(() => {
    if (!allowed) return;
    let gone = false;
    (async () => {
      setItems(null); setErr('');
      const sb = supabase(); const since = new Date(Date.now() - days * 86_400_000).toISOString();
      const [dt, oi] = await Promise.all([
        sb.from('dept_transfers').select('id, transfer_no, at, to_person, created_by, from_location_id, to_location_id').is('deleted_at', null).gte('at', since).order('at', { ascending: false }).limit(300),
        sb.from('owner_issues').select('id, issue_no, issued_at, status, party_id, issued_by, received_by, total_pieces, total_weight').gte('issued_at', since).order('issued_at', { ascending: false }).limit(300),
      ]);
      if (dt.error || oi.error) { if (!gone) setErr((dt.error ?? oi.error)!.message); return; }
      const T = dt.data ?? [], O = oi.data ?? [];
      const peopleIds = [...new Set([...T.flatMap((t) => [t.to_person, t.created_by]), ...O.map((o) => o.issued_by)].filter(Boolean) as string[])];
      const locIds = [...new Set(T.flatMap((t) => [t.from_location_id, t.to_location_id]).filter(Boolean) as string[])];
      const partyIds = [...new Set(O.map((o) => o.party_id).filter(Boolean) as string[])];
      const none = ['00000000-0000-0000-0000-000000000000'];
      const [tl, ol, pp, ll, pa] = await Promise.all([
        sb.from('dept_transfer_lines').select('transfer_id, piece_no, weight').in('transfer_id', T.length ? T.map((t) => t.id) : none),
        sb.from('owner_issue_pieces').select('issue_id, piece_no, code, weight').in('issue_id', O.length ? O.map((o) => o.id) : none),
        sb.from('people').select('id, name').in('id', peopleIds.length ? peopleIds : none),
        sb.from('stock_locations').select('id, name').in('id', locIds.length ? locIds : none),
        sb.from('parties').select('id, name').in('id', partyIds.length ? partyIds : none),
      ]);
      const name = (rows: { id: string; name: string }[] | null) => new Map((rows ?? []).map((r) => [r.id, r.name]));
      const P = name(pp.data), L = name(ll.data), PA = name(pa.data);
      const tLines = new Map<string, Line[]>(); for (const l of tl.data ?? []) tLines.set(l.transfer_id, [...(tLines.get(l.transfer_id) ?? []), { no: l.piece_no, code: null, weight: l.weight }]);
      const oLines = new Map<string, Line[]>(); for (const l of ol.data ?? []) oLines.set(l.issue_id, [...(oLines.get(l.issue_id) ?? []), { no: l.piece_no, code: l.code, weight: l.weight }]);
      const sum = (ls: Line[]) => (ls.some((l) => l.weight != null) ? ls.reduce((s, l) => s + Number(l.weight ?? 0), 0) : null);
      const out: Item[] = [
        ...T.map((t) => { const ls = tLines.get(t.id) ?? []; return { kind: 'transfer' as const, id: t.id, no: t.transfer_no ?? 'DT', at: t.at,
          to: [L.get(t.to_location_id), t.to_person ? P.get(t.to_person) : null].filter(Boolean).join(' · ') || '—', from: t.from_location_id ? L.get(t.from_location_id) ?? null : null,
          by: t.created_by ? P.get(t.created_by) ?? null : null, pcs: ls.length, ct: sum(ls), cancelled: false, lines: ls, href: `/challan?type=transfer&ids=${t.id}&back=/transfers` }; }),
        ...O.map((o) => { const ls = oLines.get(o.id) ?? []; return { kind: 'owner' as const, id: o.id, no: o.issue_no, at: o.issued_at,
          to: [PA.get(o.party_id), o.received_by ? `received by ${o.received_by}` : null].filter(Boolean).join(' · ') || 'Owner', from: 'Final',
          by: o.issued_by ? P.get(o.issued_by) ?? null : null, pcs: o.total_pieces ?? ls.length, ct: o.total_weight != null ? Number(o.total_weight) : sum(ls), cancelled: o.status === 'cancelled', lines: ls, href: `/issue?id=${o.id}` }; }),
      ].sort((a, b) => b.at.localeCompare(a.at));
      if (!gone) setItems(out);
    })();
    return () => { gone = true; };
  }, [days, allowed]);

  const shown = useMemo(() => {
    const n = norm(q);
    return (items ?? []).filter((i) => (kind === 'all' || i.kind === kind) && (!n || norm(i.no).includes(n) || i.lines.some((l) => keys(l).some((k) => k.includes(n)))));
  }, [items, kind, q]);

  if (!allowed) return <Page title="Transfers & issues"><p className="text-slate-600">Only the owner and admin can see this history.</p></Page>;
  const chip = (on: boolean) => `min-h-11 rounded-xl px-4 text-sm font-semibold ${on ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white'}`;
  const n = norm(q);
  return (
    <Page title="Transfers & issues" sub="Dept transfers and final pieces issued to the owner, newest first">
      <div className="under-bar lg-bar sticky z-30 mb-4 space-y-2 py-2">
        <input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" placeholder="Search slip no. or piece (C1069, B2001…)" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex flex-wrap gap-2" role="group" aria-label="Type">
          {([['all', 'All'], ['transfer', 'Dept transfers'], ['owner', 'Issued to owner']] as [Kind, string][]).map(([k, t]) => <button key={k} className={chip(kind === k)} aria-pressed={kind === k} onClick={() => setKind(k)}>{t}</button>)}
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
          {DAYS.map((d) => <button key={d} className={chip(days === d)} aria-pressed={days === d} onClick={() => setDays(d)}>{d === 365 ? '1 year' : `${d} days`}</button>)}
        </div>
      </div>
      {err && <p className="text-amber-800" role="status">Could not read the history: {err}</p>}
      {!items && !err && <p className="text-slate-500">Loading…</p>}
      {items && (
        <Section title={`${shown.length} ${shown.length === 1 ? 'slip' : 'slips'} · ${pcs(shown.filter((i) => !i.cancelled).reduce((s, i) => s + i.pcs, 0))}${ctx(shown.some((i) => i.ct != null) ? shown.filter((i) => !i.cancelled).reduce((s, i) => s + (i.ct ?? 0), 0) : null)}`}>
          {shown.length === 0 ? <p className="text-slate-600">{q ? 'No slip has this piece in this period.' : 'Nothing transferred or issued in this period.'}</p> : (
            <List>{shown.map((i) => {
              const hit = n ? i.lines.filter((l) => keys(l).some((k) => k.includes(n))).map((l) => l.code ?? l.no.replace(/^CH_/i, 'C')) : [];
              return (
                <Row key={i.kind + i.id} href={i.href} wrap
                  title={<span><span className={`mr-2 rounded-full px-2 py-0.5 text-xs font-semibold ${i.kind === 'owner' ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800'}`}>{i.kind === 'owner' ? 'To owner' : 'Dept transfer'}</span><b>{i.no}</b>{i.cancelled && <span className="ml-2 text-xs font-semibold text-red-700">cancelled</span>}</span>}
                  sub={<>{when(i.at)} · {i.from ? `${i.from} → ` : ''}{i.to}<br />{pcs(i.pcs)}{ctx(i.ct)}{i.by ? ` · by ${i.by}` : ''}{hit.length ? <><br /><b>Has {hit.join(', ')}</b></> : null}</>} />);
            })}</List>)}
        </Section>)}
    </Page>);
}
