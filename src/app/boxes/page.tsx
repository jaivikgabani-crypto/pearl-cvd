'use client';
// Storage boxes (owner 09-12-2026): chocolates are organised in boxes / holders (waiting for the laser, final chocolates, …). Each box has
// a number (BOX-1 …) and a label to stick on it; scanning that label opens the box and lists what is inside. Chocolates go
// in by scanning their labels (or typing C1004); a chocolate leaves its box by itself when it is issued to the laser.
// ?box=<id> or ?no=BOX-3 opens one box · &print=label | list prints the box label (50 × 30 mm) or the contents sheet (A4).
import { useRouter, useSearchParams } from 'next/navigation';
import QRCode from 'qrcode';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import { Button, Empty, List, Page, Row } from '@/components/ui';
import { kvGet, kvSet } from '@/lib/db';
import { act } from '@/lib/floor';
import { useLaser } from '@/lib/laser';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { fromShortCode, normalizeScan, parseLabel } from '@/lib/shortcode';
import { supabase } from '@/lib/supabase';
import { printDoc } from '@/lib/print';

type Item = { id: string; no: string; code: string | null; weight: number | null; pcs: number | null; height: number | null; color: string | null; run: string | null; machine: string | null; ended: string | null; final?: boolean; misfit?: string | null };
type Purpose = 'laser' | 'final' | 'any';
type Box = { id: string; box_no: string; name: string | null; location: string | null; location_id?: string | null; note: string | null; purpose?: Purpose; auto_fill?: boolean; items: Item[] };
// box rules (owner 09-12-2026): what may go in a box
const PURPOSE: Record<Purpose, { label: string; rule: string }> = {
  laser: { label: 'Hold for laser', rule: 'Only chocolates waiting for their laser job: cycle ended (intermediate) and final chocolates waiting for seed removal' },
  final: { label: 'Final chocolates', rule: 'Only final chocolates' },
  any: { label: 'Anything', rule: 'Any chocolate in stock' } };
const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
const ct = (items: Item[]) => items.reduce((t, i) => t + Number(i.weight ?? 0), 0);
const pcsOf = (items: Item[]) => items.reduce((t, i) => t + (i.pcs ?? 0), 0);
// organised by machine number (owner 09-12-2026): PE01, PE02 … then the chocolate number
const byMachine = (a: Item, b: Item) => (a.machine ?? '~').localeCompare(b.machine ?? '~', undefined, { numeric: true }) || a.no.localeCompare(b.no, undefined, { numeric: true });
const title = (b: Box) => `${b.box_no}${b.name ? ` · ${b.name}` : ''}`;

function useBoxes() {
  const [boxes, setBoxes] = useState<Box[] | null>(null); const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const c = await kvGet<Box[]>('boxes'); if (c) setBoxes(c);
    if (!navigator.onLine) { if (!c) setErr('Needs internet the first time.'); return; }
    const { data, error } = await supabase().rpc('box_board');
    if (error) { if (!c) setErr(/NOT_ALLOWED/.test(error.message) ? 'Could not load boxes: switch person once with internet.' : 'Could not load. Try again.'); return; }
    setBoxes(data as Box[]); setErr(''); await kvSet('boxes', data);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const local = useCallback((f: (b: Box[]) => Box[]) => { setBoxes((x) => f(x ?? [])); setTimeout(() => void load(), 4000); setTimeout(() => void load(), 12000); }, [load]);
  return { boxes, err, local };
}

function Qr({ value, className }: { value: string; className: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => { void QRCode.toString(value, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 }).then(setSvg); }, [value]);
  return <div className={`${className} [&_svg]:h-full [&_svg]:w-full`} style={{ shapeRendering: 'crispEdges' }} aria-label={`QR code ${value}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** the label stuck on the box (50 × 30 mm): scan it to see what is inside */
function BoxLabel({ b }: { b: Box }) {
  return (
    <div className="label mx-auto flex h-[30mm] w-[50mm] items-center gap-[1.5mm] overflow-hidden rounded border border-slate-300 bg-white px-[1.5mm]">
      <Qr value={`PEARLBOX|${b.id}|${b.box_no}`} className="h-[26mm] w-[26mm] shrink-0" />
      <div className="min-w-0 flex-1 leading-tight">
        <div className="mb-[0.8mm] flex items-center gap-[0.8mm]"><img src="/logo-mark-print.svg" alt="" width={673} height={867} className="h-[3.4mm] w-auto" /><span className="text-[6.5pt] font-bold tracking-[0.06em]">PEARL EXIM</span></div>
        <div className="text-[13pt] font-black leading-none">{b.box_no}</div>
        {b.name && <div className="mt-[0.6mm] line-clamp-2 text-[8pt] font-bold leading-tight">{b.name}</div>}
        <div className="mt-[0.6mm] text-[7pt]">Scan to see the pieces inside</div>
      </div>
    </div>);
}

/** A4 sheet of what is in the box, to keep with it */
function ContentsSheet({ b }: { b: Box }) {
  return (
    <div className="sheet mx-auto max-w-[190mm] bg-white p-4 text-[10pt] text-black">
      <div className="mb-3 flex items-center gap-3 border-b border-black pb-2">
        <Qr value={`PEARLBOX|${b.id}|${b.box_no}`} className="h-[22mm] w-[22mm] shrink-0" />
        <div className="flex-1"><div className="text-[16pt] font-black">{title(b)}</div>
          <div>{b.items.length} chocolate{b.items.length === 1 ? '' : 's'} · {b.items.reduce((t, i) => t + (i.pcs ?? 0), 0)} pcs · {ct(b.items).toFixed(2)} ct{b.location ? ` · ${b.location}` : ''}</div>
          <div className="text-[8pt]">Printed {new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} · scan the code for the latest list</div></div>
        <img src="/logo-mark.svg" alt="" width={653} height={847} className="h-[14mm] w-auto" />
      </div>
      <table className="w-full border-collapse text-left">
        <thead><tr className="border-b border-black">{['#', 'Chocolate', 'Machine', 'Run', 'Pcs', 'Weight ct', 'H mm', 'Colour'].map((h) => <th key={h} className="py-1 pr-2">{h}</th>)}</tr></thead>
        <tbody>{[...b.items].sort(byMachine).map((i, k) => (
          <tr key={i.id} className="border-b border-slate-300">
            <td className="py-1 pr-2">{k + 1}</td><td className="py-1 pr-2 font-bold">{i.code ?? i.no}</td><td className="pr-2">{i.machine ?? ''}</td><td className="pr-2">{i.run ?? ''}</td>
            <td className="pr-2">{i.pcs ?? ''}</td><td className="pr-2">{i.weight != null ? Number(i.weight).toFixed(2) : ''}</td><td className="pr-2">{i.height != null ? Number(i.height).toFixed(2) : ''}</td>
            <td>{i.color && i.color !== 'WHITE' ? i.color : ''}</td></tr>))}
          <tr className="border-t-2 border-black font-bold"><td className="py-1" colSpan={4}>Total {b.items.length} chocolates</td><td>{pcsOf(b.items)}</td><td>{ct(b.items).toFixed(2)}</td><td colSpan={2} /></tr></tbody>
      </table>
    </div>);
}

function Boxes() {
  const sp = useSearchParams(); const router = useRouter();
  const { person, can } = useSession(); const { laser } = useLaser(); const { gate, pinEl } = usePinGate();
  const { boxes, err, local } = useBoxes();
  const [adding, setAdding] = useState<string[]>([]); const [scan, setScan] = useState(''); const [msg, setMsg] = useState('');
  const [newBox, setNewBox] = useState<{ name: string; location: string; purpose: Purpose; auto: boolean } | null>(null);
  const [rules, setRules] = useState<{ name: string; purpose: Purpose; auto: boolean } | null>(null);
  const boxParam = sp.get('box'); const noParam = (sp.get('no') ?? '').toUpperCase().replace(/^BOX[^0-9]?/, 'BOX-'); const print = sp.get('print');
  const box = boxes?.find((b) => b.id === boxParam || (noParam && b.box_no === noParam)) ?? null;
  const edit = can('stock.view');
  const where = useMemo(() => new Map((boxes ?? []).flatMap((b) => b.items.map((i) => [i.id, b] as const))), [boxes]);
  useEffect(() => { setAdding([]); setMsg(''); setRules(null); }, [box?.id]);

  if (print && box) return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-6 pt-4">
      <style>{`@media print { header, nav, .no-print { display: none !important } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important }
        .min-h-dvh { min-height: 0 !important } main { padding: 0 !important; margin: 0 !important } .label { border: none !important; border-radius: 0 !important }
        ${print === 'label' ? '@page { size: 50mm 30mm; margin: 0 } .label { height: 29mm !important }' : '@page { size: A4; margin: 10mm }'} }`}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold">{print === 'label' ? 'Box label' : 'Box contents'} · {box.box_no}</h1>
        <Button kind="ghost" onClick={() => router.replace(`/boxes?box=${box.id}`)}>Back</Button>
        <button onClick={() => void printDoc(print === 'label' ? { name: `Box label ${box.box_no}`, w: 50, h: 30, pages: '.label' } : { name: `Box ${box.box_no}`, w: 210, h: 297, margin: 10 })} className="h-12 rounded-xl bg-slate-900 px-5 font-semibold text-white">Print</button>
      </div>
      {print === 'label' && <p className="no-print mb-3 text-xs text-slate-500">Print dialog: paper 50 × 30 mm · margins None · scale 100%</p>}
      {print === 'label' ? <BoxLabel b={box} /> : <ContentsSheet b={box} />}
    </main>);

  // a scanned / typed chocolate (label QR, barcode, C1004 or CH_1004) → its id among the chocolates in stock
  const find = (raw: string) => {
    const v = fromShortCode(normalizeScan(raw)).toUpperCase(); const no = parseLabel(raw)?.no?.toUpperCase();
    return laser?.chocolates.find((c) => c[0] === v.toLowerCase() || c[1] === v || c[2] === v || (c[9] ?? '').toUpperCase() === v || (!!no && c[1] === no));
  };
  const addCodes = (raw: string) => {
    const parts = /^PEARL/i.test(raw.trim()) ? [raw.trim()] : raw.split(/[\s,]+/).filter(Boolean); const miss: string[] = []; const ids: string[] = [];
    const misfit: string[] = [];
    for (const p of parts) { const c = find(p); if (!c) { miss.push(p); continue; }
      const why = box?.purpose === 'laser' && c[13] === false ? 'laser job already done' : box?.purpose === 'final' && !c[7] ? 'not final' : null;
      if (why) misfit.push(`${c[9] ?? c[1]} (${why})`); else ids.push(c[0]); }
    setAdding((a) => [...a, ...ids.filter((id) => !a.includes(id) && !box?.items.some((i) => i.id === id))]);
    setMsg([miss.length && `Not in stock (or already issued): ${miss.join(', ')}`, misfit.length && `Does not fit this box: ${misfit.join(', ')}`].filter(Boolean).join(' · ')); setScan('');
  };
  const chocOf = (id: string) => laser?.chocolates.find((c) => c[0] === id);
  const itemOf = (id: string): Item => { const c = chocOf(id); return { id, no: c?.[1] ?? id, code: c?.[9] ?? null, weight: c?.[3] ?? null, pcs: null, height: c?.[6] ?? null, color: null, run: null, machine: c?.[11] ?? null, ended: c?.[10] ?? null }; };

  const save = () => box && person && adding.length && gate(`Put ${adding.length} chocolate${adding.length === 1 ? '' : 's'} in ${box.box_no}`, async () => {
    await act('box.put', { box_id: box.id, chocolate_ids: adding }, person.id);
    const moved = new Set(adding);
    local((bs) => bs.map((b) => (b.id === box.id ? { ...b, items: [...b.items, ...adding.map((id) => b.items.find((i) => i.id === id) ?? where.get(id)?.items.find((i) => i.id === id) ?? itemOf(id))] }
      : { ...b, items: b.items.filter((i) => !moved.has(i.id)) })));
    setAdding([]);
  });
  const take = (i: Item) => box && person && gate(`Take ${i.code ?? i.no} out of ${box.box_no}`, async () => {
    await act('box.take', { chocolate_ids: [i.id] }, person.id);
    local((bs) => bs.map((b) => (b.id === box.id ? { ...b, items: b.items.filter((x) => x.id !== i.id) } : b)));
  });
  const create = () => newBox && person && gate('New box', async () => {
    const id = uuid(); await act('box.create', { box_id: id, name: newBox.name.trim() || null, location_id: newBox.location || null, purpose: newBox.purpose, auto_fill: newBox.auto }, person.id);
    local((bs) => [...bs, { id, box_no: 'BOX (no. on sync)', name: newBox.name.trim() || null, location: laser?.locations.find((l) => l.id === newBox.location)?.name ?? null, note: null, purpose: newBox.purpose, auto_fill: newBox.auto, items: [] }]);
    setNewBox(null); router.replace(`/boxes?box=${id}`);
  });

  const saveRules = () => box && rules && person && gate(`Box rules · ${box.box_no}`, async () => {
    await act('box.edit', { box_id: box.id, name: rules.name.trim() || null, purpose: rules.purpose, auto_fill: rules.auto }, person.id);
    local((bs) => bs.map((b) => (b.id === box.id ? { ...b, name: rules.name.trim() || null, purpose: rules.purpose, auto_fill: rules.auto } : b))); setRules(null);
  });
  const p = PURPOSE[box?.purpose ?? 'any'];
  const groups: [string, Item[]][] = box?.purpose === 'laser'
    ? [['Cycle ended · waiting for laser (intermediate)', box.items.filter((i) => !i.final).sort(byMachine)], ['Final · waiting for seed removal', box.items.filter((i) => i.final).sort(byMachine)]]
    : [['', [...(box?.items ?? [])].sort(byMachine)]];
  const machines = (xs: Item[]) => [...new Set(xs.map((i) => i.machine ?? 'No machine'))].map((m) => [m, xs.filter((i) => (i.machine ?? 'No machine') === m)] as const);
  const serial = new Map(groups.flatMap(([, xs]) => xs).map((i, k) => [i.id, k + 1]));
  const itemRow = (i: Item) => (
    <Row key={i.id} href={`/piece?q=${encodeURIComponent(i.no)}`} tone={i.misfit ? 'red' : undefined}
      lead={<span className="w-7 shrink-0 text-right text-sm font-semibold tabular-nums text-slate-500" aria-label="Serial number">{serial.get(i.id)}.</span>}
      title={`${i.code ?? i.no} · ${i.weight != null ? `${Number(i.weight).toFixed(2)} ct` : ''}`}
      sub={[i.misfit && `⚠ does not fit: ${i.misfit}`, i.run, i.pcs != null && `${i.pcs} pcs`, i.color && i.color !== 'WHITE' && i.color].filter(Boolean).join(' · ')}
      right={edit ? <button className="h-10 px-2 text-sm font-semibold text-slate-600 underline" onClick={(e) => { e.preventDefault(); e.stopPropagation(); take(i); }}>Take out</button> : undefined} />);

  if (box) return (
    <Page back title={title(box)} sub={box.location ?? undefined}>
      <div className="grid grid-cols-3 gap-2 text-center" aria-label="Box totals">
        {([['Chocolates', String(box.items.length)], ['Pieces', String(pcsOf(box.items))], ['Total ct', ct(box.items).toFixed(2)]] as const).map(([k, v]) => (
          <div key={k} className="surface rounded-2xl p-2"><div className="text-xl font-bold tabular-nums">{v}</div><div className="text-xs text-slate-500">{k}</div></div>))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button kind="secondary" full onClick={() => router.push(`/boxes?box=${box.id}&print=label`)}>Print box label</Button>
        <Button kind="secondary" full onClick={() => router.push(`/boxes?box=${box.id}&print=list`)}>Print contents list</Button>
      </div>
      <section className="rounded-2xl bg-sky-50 p-3 text-sm text-sky-950" aria-label="Box rule">
        <div className="flex items-center justify-between gap-2"><b>{p.label}</b>{edit && !rules && <button className="text-sm font-semibold text-sky-700 underline" onClick={() => setRules({ name: box.name ?? '', purpose: box.purpose ?? 'any', auto: !!box.auto_fill })}>Change rules</button>}</div>
        <p>{p.rule}.</p>
        <p className="mt-1 text-xs">{box.auto_fill ? 'New chocolates go in by themselves when a cycle ends (or old stock is added).' : 'Chocolates go in when scanned here.'} Issued to the laser → out of the box; a cancelled laser job puts it back.</p>
        {rules && <div className="mt-2 space-y-2">
          <input className={input} value={rules.name} onChange={(e) => setRules({ ...rules, name: e.target.value })} aria-label="Box name" placeholder="Box name" />
          <select className={input} value={rules.purpose} onChange={(e) => setRules({ ...rules, purpose: e.target.value as Purpose })} aria-label="What goes in this box">
            {(Object.keys(PURPOSE) as Purpose[]).map((k) => <option key={k} value={k}>{PURPOSE[k].label}</option>)}</select>
          <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={rules.auto} onChange={(e) => setRules({ ...rules, auto: e.target.checked })} aria-label="Fill by itself" />
            <span>New chocolates go in by themselves</span></label>
          <div className="grid grid-cols-2 gap-2"><Button kind="ghost" full onClick={() => setRules(null)}>Cancel</Button><Button full onClick={saveRules}>Save · sign with PIN</Button></div>
        </div>}
      </section>
      {edit && <section className="surface space-y-2 rounded-2xl p-4" aria-label="Put chocolates in this box">
        <h2 className="font-semibold">Put chocolates in this box</h2>
        <form onSubmit={(e) => { e.preventDefault(); if (scan.trim()) addCodes(scan); }} className="flex gap-2">
          <input className={input} value={scan} onChange={(e) => setScan(e.target.value)} aria-label="Scan or type chocolate" placeholder="Scan label or type C1004, C1005 …" autoFocus />
          <Button type="submit">Add</Button></form>
        {msg && <p role="alert" className="text-sm text-amber-800">{msg}</p>}
        {adding.length > 0 && <>
          <List>{adding.map((id) => { const c = chocOf(id); const from = where.get(id);
            return <Row key={id} chevron={false} title={`${c?.[9] ?? c?.[1] ?? id}${c?.[3] != null ? ` · ${Number(c[3]).toFixed(2)} ct` : ''}`} sub={from ? `now in ${from.box_no}: will move here` : c?.[11] ?? ''}
              right={<button className="h-10 px-3 text-sm font-semibold text-red-700" onClick={() => setAdding((a) => a.filter((x) => x !== id))}>Remove</button>} />; })}</List>
          <Button big full onClick={save}>Put {adding.length} in {box.box_no} · sign with PIN</Button></>}
      </section>}
      {box.items.length === 0 ? <Empty>Box is empty.</Empty> : groups.filter(([, xs]) => xs.length).map(([h, xs]) => (
        <section key={h || 'all'} aria-label={h || 'In this box'}>
          {h && <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-600">{h} ({xs.length} · {ct(xs).toFixed(2)} ct)</h2>}
          <div className="space-y-2">{machines(xs).map(([m, ms]) => (
            <div key={m} aria-label={`Machine ${m}`}>
              <div className="flex justify-between px-1 pb-1 text-sm font-semibold text-slate-700"><span>{m}</span><span className="tabular-nums">{ms.length} · {ct(ms).toFixed(2)} ct</span></div>
              <List>{ms.map(itemRow)}</List></div>))}</div></section>))}
      {pinEl}
    </Page>);

  return (
    <Page back title="Boxes" sub="Where the chocolates are kept">
      {err && <p role="alert" className="text-sm text-amber-800">{err}</p>}
      {noParam && boxes && !box && <p role="alert" className="text-sm text-amber-800">{noParam} not found.</p>}
      {edit && (newBox ? (
        <section className="surface space-y-2 rounded-2xl p-4" aria-label="New box">
          <input className={input} value={newBox.name} onChange={(e) => setNewBox({ ...newBox, name: e.target.value })} aria-label="Box name" placeholder="Name (e.g. Laser holder 1, shelf 2)" />
          <select className={input} value={newBox.purpose} onChange={(e) => setNewBox({ ...newBox, purpose: e.target.value as Purpose })} aria-label="What goes in this box">
            {(Object.keys(PURPOSE) as Purpose[]).map((k) => <option key={k} value={k}>{PURPOSE[k].label}</option>)}</select>
          <p className="text-xs text-slate-500">{PURPOSE[newBox.purpose].rule}.</p>
          <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={newBox.auto} onChange={(e) => setNewBox({ ...newBox, auto: e.target.checked })} aria-label="Fill by itself" />
            <span>New chocolates go in by themselves</span></label>
          <select className={input} value={newBox.location} onChange={(e) => setNewBox({ ...newBox, location: e.target.value })} aria-label="Where is the box">
            <option value="">Where is the box…</option>{(laser?.locations ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
          <div className="grid grid-cols-2 gap-2"><Button kind="ghost" full onClick={() => setNewBox(null)}>Cancel</Button><Button full onClick={create}>Create · sign with PIN</Button></div>
        </section>) : <Button full onClick={() => setNewBox({ name: '', purpose: 'any', auto: false, location: laser?.locations.find((l) => /laser/i.test(l.name))?.id ?? '' })}>+ New box</Button>)}
      {boxes && boxes.length === 0 && <Empty>No boxes yet.</Empty>}
      {boxes && boxes.length > 0 && <List>{boxes.map((b) => (
        <Row key={b.id} href={`/boxes?box=${b.id}`} title={title(b)} sub={`${PURPOSE[b.purpose ?? 'any'].label}${b.auto_fill ? ' (fills by itself)' : ''} · ${b.items.length} chocolate${b.items.length === 1 ? '' : 's'} · ${ct(b.items).toFixed(2)} ct${b.location ? ` · ${b.location}` : ''}`} />))}</List>}
      {pinEl}
    </Page>);
}

export default function BoxesPage() { return <Suspense><Boxes /></Suspense>; }
