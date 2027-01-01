'use client';
// Physical check of one box (28-12-2026, Admin and Owner): scan every chocolate and packet in it, see what matches, what is missing and what
// does not belong, and put each one right by hand with the box actions the Vault already has. Rules: lib/boxCheck.ts.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import BoxMark, { BoxPick } from '@/components/boxes/BoxMark';
import { PeCode } from '@/components/PeCode';
import ScanChoice, { type ScanReply } from '@/components/ScanChoice';
import { ScanSheet } from '@/components/Scanner';
import { Button, Empty, List, Page, Tabs } from '@/components/ui';
import { STATUS_WORD } from '@/lib/adminFix';
import { batchFacts, type BatchLot, batchLots, fetchBatchMembers, preferredLots } from '@/lib/batchLots';
import { addScan, boardIndex, buckets, type Check, keyOf, type Kind, KIND_WORD, loadCheck, lotKind, matchLabel, newCheck, openCount, type Ref, removeScan, resolve, type Row, rowMeta, saveCheck, type Seen, unknownKey, whereText } from '@/lib/boxCheck';
import { boxTitle, mayHold, piecesOnly } from '@/lib/boxRole';
import { type Box, type BoxLot, type Item, lotRule } from '@/lib/boxView';
import { useTouch } from '@/lib/device';
import { useGun } from '@/lib/gun';
import { fetchOpenJob } from '@/lib/openJob';
import type { PacketInfo } from '@/lib/packets';
import type { PlaceLot } from '@/lib/placeBox';
import { loadPeNames, peShown, usePeNames } from '@/lib/peNames';
import { readScan } from '@/lib/scanResolve';
import type { ScanHit } from '@/lib/scanRoute';
import { normalizeScan } from '@/lib/shortcode';
import { supabase } from '@/lib/supabase';

const TABLE = { chocolate: 'chocolates', block: 'blocks', seed: 'seeds' } as const;

export default function PhysicalCheck({ box, boxes, lots, codes, store, by, canAct, onPlace, onTake, onLeave, onSign }: { box: Box; boxes: Box[]; /** the chocolates, packets and loose pieces the app has in this box */ lots: BoxLot[]; codes: Record<string, PacketInfo>;
  /** the storage boxes, to move to */ store: Box[]; by: string; /** an Admin can sign the moves here */ canAct: boolean;
  onPlace: (lots: PlaceLot[], to: string, done: () => void) => void; onTake: (i: Item, done: () => void) => void; onLeave: () => void; /** the signed record of this check (0190): an Admin's PIN, the owner only reads */ onSign?: (c: { matched: number; missing: number; unexpected: number; note: string }, done: () => void) => void }) {
  const touch = useTouch(); const input = useRef<HTMLInputElement>(null); useGun(input, touch === false);
  const [text, setText] = useState(''); const [last, setLast] = useState<ScanReply | null>(null); const [cam, setCam] = useState(false);
  const [tab, setTab] = useState<'matched' | 'missing' | 'unexpected'>('missing'); const [moving, setMoving] = useState<string | null>(null); const [ask, setAsk] = useState<'reset' | 'finish' | null>(null);
  const [note, setNote] = useState(''); const [signed, setSigned] = useState(false);
  const [check, setCheck] = useState<Check>(() => loadCheck(box.id) ?? newCheck(by)); const now = useRef(check);
  const change = (f: (c: Check) => Check) => { const next = f(now.current); now.current = next; setCheck(next); saveCheck(box.id, next); };

  const ix = useMemo(() => boardIndex(boxes), [boxes]);
  const hints = useMemo(() => new Map([...ix.refs.values()].map((r) => [r.no, r.hint])), [ix]);
  const infoOf = (no: string) => peShown(no, hints.get(no)).info; const nameOf = (no: string) => peShown(no, hints.get(no)).code;
  const expected = useMemo(() => lots.map((l) => ({ key: keyOf(lotKind(l), l.id), type: lotKind(l), id: l.id, no: l.no })), [lots]);
  const title = boxTitle(box); const b = buckets(expected, check, title);
  // the codes are needed to read a label that carries only its Pearl Exim code
  const names = useRef<Promise<void>>(Promise.resolve()); const all = useMemo(() => [...ix.refs.values()].map((r) => r.no), [ix]);
  useEffect(() => { names.current = loadPeNames(all); }, [all]);
  usePeNames([...b.matched, ...b.missing, ...b.unexpected].filter((r) => r.type !== 'unknown').map((r) => r.no));

  /** one thing is in the hand */
  const count = (type: Kind, id: string, no: string, where: string | null, cannot: string | null, /** the batch label it was found by */ label?: string): ScanReply => {
    const key = keyOf(type, id); const here = expected.some((e) => e.key === key); const name = label ? `${nameOf(no)} (${nameOf(no) === no ? '' : `${no} · `}label ${label})` : nameOf(no);
    const s: Seen = { key, type, id, no, at: new Date().toISOString(), where: here ? title : where ?? 'Not in any box', ...(here || !cannot ? {} : { cannot }) };
    const { check: next, dup } = addScan(now.current, s); if (dup) return { ok: false, text: `Already scanned: ${name}` };
    change(() => next);
    return here ? { ok: true, text: `Matched: ${name}` } : { ok: false, text: `Not in this box: ${name}. The app has it: ${s.where}.` };
  };
  const onBoard = (r: Ref, label?: string): ScanReply => {
    const where = whereText(r, ix, nameOf);
    if (r.packetId && r.boxId === box.id) return { ok: false, text: `${nameOf(r.no)} is inside a packet of this box: scan the packet’s own label. (${where})` };
    return count(r.type, r.id, r.no, where, r.packetId ? 'It is inside a packet: check that packet' : (r.type === 'block' || r.type === 'seed') && !piecesOnly(box) ? 'Loose pieces go into this box with their packet'
      : r.type === 'chocolate' && piecesOnly(box) ? 'This box takes separated blocks and seeds only' : null, label);
  };
  /** not in any box on this phone: the server says what it is and where */
  const lookUp = async (raw: string, code: string): Promise<ScanReply> => {
    const unknown = (where: string): ScanReply => {
      const { check: next, dup } = addScan(now.current, { key: unknownKey(code), type: 'unknown', id: null, no: code, at: new Date().toISOString(), where });
      if (dup && navigator.onLine) return { ok: false, text: `Already scanned: ${code}` };
      change(() => next); return { ok: false, text: `${code}: ${where}` };
    };
    if (!navigator.onLine) return unknown('Not looked up (no internet): scan it again later');
    const { data, error } = await supabase().rpc('scan_lookup', { p_code: normalizeScan(raw) });
    if (error) return { ok: false, text: `${code}: could not look it up. Scan it again.` };
    const hit = data as ScanHit | null;
    if (!hit) return unknown('Unknown code');
    if (hit.type === 'choose') return { ok: false, text: `${code} fits more than one thing. Scan the lot’s own label.` };
    if (hit.type === 'batch') return fromBatch(hit.id, hit.no);
    if (hit.type === 'machine') return { ok: false, text: `${code} is a machine label.` };
    if (hit.type === 'packet') { const r = ix.refs.get(keyOf('packet', hit.id)); return r ? onBoard(r) : count('packet', hit.id, hit.no, 'Not on the list of packets', 'Open the packet to see where it is'); }
    const known = ix.refs.get(keyOf(hit.type, hit.id)); if (known) return onBoard(known);
    const o = await offList(hit.type, hit.id);
    return count(hit.type, hit.id, hit.no, o.where, o.cannot);
  };
  /** not on the list of the boxes: where the server has it now, and why it cannot simply be put in this box */
  const offList = async (type: keyof typeof TABLE, id: string): Promise<{ where: string; cannot: string | null }> => {
    const [{ data: row }, job] = await Promise.all([supabase().from(TABLE[type]).select('status').eq('id', id).maybeSingle(), fetchOpenJob('piece', id).catch(() => null)]);
    const status = (row as { status?: string } | null)?.status ?? null;
    const where = job ? `At ${job.dept === 'laser' ? 'the laser' : 'polish'}${job.job_no ? ` (${job.job_no}${job.to ? `, ${job.to}` : ''})` : ''}`
      : !status ? 'Where it is could not be read' : status === 'available' ? 'In stock, in no box' : `${STATUS_WORD[status] ?? status.replace(/_/g, ' ')}`;
    return { where, cannot: status !== 'available' ? 'It is not in stock: receive it first' : type !== 'chocolate' && !piecesOnly(box) ? 'Loose pieces go into this box with their packet'
      : type === 'chocolate' && piecesOnly(box) ? 'This box takes separated blocks and seeds only' : null };
  };
  /** a batch label (29-12-2026): the chocolate or packet of that batch, taken by itself when there is one, asked when there are several */
  const fromBatch = async (id: string, batch: string): Promise<ScanReply> => {
    const m = await fetchBatchMembers(id, batch); if (!m) return { ok: false, text: `${batch}: could not look it up. Scan it again.` };
    const found = preferredLots(batchLots(m, boxes), box.id);
    if (!found.length) return { ok: false, text: `${batch}: no chocolate or packet of this batch is in a box or in stock.` };
    await Promise.race([loadPeNames(found.map((l) => l.no)), new Promise((r) => setTimeout(r, 3000))]);
    // what the boxes do not list is asked about first, so a tap answers at once
    const off = new Map(await Promise.all(found.filter((l) => !ix.refs.has(l.key)).map(async (l) => [l.key, l.type === 'packet' ? { where: 'Not on the list of packets', cannot: 'Open the packet to see where it is' } : await offList(l.type, l.id)] as const)));
    const pick = (l: BatchLot): ScanReply => { const r = ix.refs.get(l.key), o = off.get(l.key); return r ? onBoard(r, batch) : count(l.type, l.id, l.no, o!.where, o!.cannot, batch); };
    if (found.length === 1) return pick(found[0]);
    return { ok: false, text: `${batch} is on ${found.length} lots. Which one is in your hand?`, choose: found.map((l) => ({ key: l.key, no: l.no,
      facts: [l.no, batchFacts(l, codes[l.id]?.cycle ?? peShown(l.no, hints.get(l.no)).info?.cycle), ix.refs.has(l.key) ? whereText(ix.refs.get(l.key)!, ix, nameOf) ?? 'Not in any box' : off.get(l.key)!.where, now.current.scans[l.key] ? 'already scanned' : null].filter(Boolean).join(' · '),
      pick: () => pick(l) })) };
  };
  const scan = async (raw: string): Promise<ScanReply> => {
    if (readScan(raw).pe) await Promise.race([names.current, new Promise((r) => setTimeout(r, 3000))]);
    const m = matchLabel(raw, ix, codes, infoOf);
    if (m.kind === 'box') return m.boxId === box.id ? { ok: true, text: 'That is this box’s own label. Scan what is in it.' } : { ok: false, text: `That is the label of another box (${m.no}), not of something in it.` };
    if (m.kind === 'hit') return onBoard(m.ref);
    if (m.kind === 'choose') return { ok: false, text: 'This label fits more than one. Which one is in your hand?', choose: m.refs.map((r) => ({ key: r.key, no: r.no, facts: whereText(r, ix, nameOf) ?? 'Not in any box', pick: () => onBoard(r) })) };
    return lookUp(m.raw, m.code);
  };
  // one label after the other: a fast scanner never loses one while the last is still being looked up
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const take = (raw: string) => { const next = queue.current.then(() => scan(raw)).catch((): ScanReply => ({ ok: false, text: 'Could not read that. Scan it again.' })).then((r) => { setLast(r); return r; }); queue.current = next; return next; };

  const report = async () => {
    if (typeof window === 'undefined') return;   // phone / computer only: kept out of the server bundle
    const x = await import('@/lib/boxExport'); await loadPeNames([...b.matched, ...b.missing, ...b.unexpected].filter((r) => r.type !== 'unknown').map((r) => r.no));
    x.download(x.fileName(`Check ${title}`), x.checkWorkbook({ box: title, by: check.by, started: check.started, now: new Date().toISOString(), buckets: b, name: nameOf }));
  };
  const seenOf = (r: Row): Seen => check.scans[r.key] ?? { key: r.key, type: r.type, id: r.id, no: r.no, at: new Date().toISOString(), where: r.where };
  const done = (r: Row, bucket: 'missing' | 'unexpected', how: string) => () => { change((c) => resolve(c, seenOf(r), bucket, how)); setMoving(null); };
  const moveHere = (r: Row) => onPlace([{ type: r.type as Kind, id: r.id! }], box.id, done(r, 'unexpected', `Moved into ${title}${r.where ? ` from: ${r.where}` : ''}`));
  const takeOut = (r: Row) => {
    if (r.type === 'packet') return onPlace([{ type: 'packet', id: r.id! }], 'out', done(r, 'missing', 'Taken out of the box'));
    const item = lots.find((l) => l.id === r.id)?.item; if (item) onTake(item, done(r, 'missing', 'Taken out of the box'));
  };
  const link = 'press min-h-11 rounded-xl px-3 text-sm font-semibold text-slate-900 ring-1 ring-inset ring-slate-300';
  const rows = b[tab]; const scanned = Object.keys(check.scans).length;

  return (
    <Page back={`/boxes?box=${box.id}`} title={<BoxMark b={box} />} sub={`Physical check · by ${check.by}`}>
      <div className="space-y-3">
        <form onSubmit={(e) => { e.preventDefault(); const raw = text.trim(); if (!raw) return; setText(''); void take(raw); }} className="flex gap-2">
          <input ref={input} className="h-14 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-lg" value={text} onChange={(e) => setText(e.target.value)} aria-label="Scan each chocolate and packet" placeholder="Scan each label" autoComplete="off" />
          {touch ? <button type="button" onClick={() => setCam(true)} className="h-14 shrink-0 rounded-xl btn-liquid px-4 font-semibold">📷 Scan</button> : <Button type="submit" big>Count</Button>}
        </form>
        <p role="status" className={`break-words rounded-xl p-3 text-sm font-semibold ${!last ? 'bg-slate-500/10 text-slate-700' : last.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}>{last?.text ?? `${expected.length} in this box in the app. ${scanned ? `${scanned} scanned so far.` : 'Scan each one you find.'}`}</p>
        {last?.choose && !cam && <ScanChoice options={last.choose} onPick={(o) => setLast(o.pick())} onClose={() => setLast(null)} />}
        {cam && <ScanSheet title={`Check ${title}`} count={scanned} onCode={take} onClose={() => setCam(false)} />}

        <Tabs value={tab} onChange={(v) => { setTab(v); setMoving(null); }} items={[['matched', `Matched ${b.matched.length}`], ['missing', `Missing ${openCount(b.missing)}`], ['unexpected', `Unexpected ${b.unexpected.length}`]]} />
        {!canAct && tab !== 'matched' && rows.length > 0 && <p className="text-sm text-slate-600">An Admin moves or takes out with their PIN.</p>}
        {!rows.length ? <Empty>{tab === 'matched' ? 'Nothing matched yet.' : tab === 'missing' ? (expected.length ? 'Nothing is missing.' : 'The app has nothing in this box.') : 'Nothing unexpected.'}</Empty> : <List>{rows.map((r) => (
          <li key={r.key} className="space-y-2 px-4 py-3" data-row={tab}>
            <p>{r.type === 'unknown' ? <span className="break-all font-semibold text-slate-900">{r.no}</span> : <PeCode no={r.no} hint={hints.get(r.no)} />}
              <span className="block text-sm text-slate-600" data-meta>{r.type === 'unknown' ? r.where : [KIND_WORD[r.type], ...rowMeta(ix.refs.get(r.key))].map((m, i) => <Fragment key={i}>{i > 0 && ' · '}<span className="whitespace-nowrap">{m}</span></Fragment>)}</span>
              {r.type !== 'unknown' && tab === 'unexpected' && <span className="block text-sm text-slate-600">App has it: {r.where}</span>}
              {r.resolution && <span className="block text-sm font-semibold text-emerald-800">{r.resolution}</span>}
              {tab === 'unexpected' && !r.resolution && check.scans[r.key]?.cannot && <span className="block text-sm text-amber-800">{check.scans[r.key].cannot}</span>}</p>
            {tab === 'unexpected' && !r.resolution && <div className="flex flex-wrap gap-2">
              {canAct && r.type !== 'unknown' && !check.scans[r.key]?.cannot && <button type="button" className={link} onClick={() => moveHere(r)}>Move to this box</button>}
              <button type="button" className={link} onClick={() => change((c) => removeScan(c, r.key))}>Remove from count</button></div>}
            {tab === 'matched' && <button type="button" className={link} onClick={() => change((c) => removeScan(c, r.key))}>Undo scan</button>}
            {tab === 'missing' && !r.closed && canAct && <div className="flex flex-wrap gap-2">
              <button type="button" className={link} onClick={() => takeOut(r)}>Take out</button>
              <button type="button" className={link} aria-expanded={moving === r.key} onClick={() => setMoving(moving === r.key ? null : r.key)}>Move to another box</button></div>}
            {tab === 'missing' && moving === r.key && <BoxPick boxes={store.filter((x) => x.id !== box.id && mayHold(x, lotRule(lots.find((l) => l.id === r.id))))} value="" onChange={(to) => onPlace([{ type: r.type as Kind, id: r.id! }], to, done(r, 'missing', `Moved to ${boxTitle(store.find((x) => x.id === to)!)}`))} />}
          </li>))}</List>}

        {onSign && <section className="surface space-y-2 rounded-2xl p-3" aria-label="Sign off">
          <p className="text-sm text-slate-800">{b.matched.length} matched · {openCount(b.missing)} missing · {openCount(b.unexpected)} unexpected</p>
          <input className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Check note (optional)" placeholder="Note (optional)" maxLength={200} />
          <Button full disabled={signed || (!scanned && expected.length > 0)} onClick={() => onSign({ matched: b.matched.length, missing: openCount(b.missing), unexpected: openCount(b.unexpected), note }, () => setSigned(true))}>{signed ? 'Signed off' : 'Save check sign-off · Admin PIN'}</Button>
        </section>}
        <Button kind="secondary" full onClick={() => void report()} disabled={!scanned && !Object.keys(check.resolved).length}>Export check report (.xlsx)</Button>
        {ask ? <div className="surface space-y-2 rounded-2xl p-3" role="group" aria-label={ask === 'reset' ? 'Reset the check' : 'Finish the check'}>
          <p className="text-sm text-slate-800">{ask === 'reset' ? `Forget the ${scanned} scanned and start again?` : 'Finish and clear this check from the phone? Export the report first if you need it.'}</p>
          <div className="grid grid-cols-2 gap-2"><Button kind="ghost" full onClick={() => setAsk(null)}>Cancel</Button>
            <Button kind="danger" full onClick={() => { if (ask === 'reset') { change(() => newCheck(by)); setLast(null); setAsk(null); } else { saveCheck(box.id, null); onLeave(); } }}>{ask === 'reset' ? 'Reset' : 'Finish'}</Button></div>
        </div> : <div className="grid grid-cols-2 gap-2">
          <Button kind="secondary" full onClick={() => setAsk('reset')}>Reset check</Button>
          <Button kind="secondary" full onClick={() => setAsk('finish')}>Finish check</Button></div>}
      </div>
    </Page>);
}
