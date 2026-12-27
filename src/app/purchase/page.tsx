'use client';
import OwnerLooks, { useIsOwner } from '@/components/OwnerLooks';
import { PeCode } from '@/components/PeCode';
import { clearDraft, useDraftState } from '@/lib/drafts';
import DraftBar from '@/components/DraftBar';
import { announce } from '@/lib/saved';
import { useNumKeys } from '@/lib/numkeys';
import { Busy, Loading, Page } from '@/components/ui';
import { usePinGate } from '@/components/SignOff';
import PhotoInput from '@/components/PhotoInput';
import BulkImages from '@/components/BulkImages';
import { ensurePhotosUploaded, type PhotoRef, savePhoto } from '@/lib/photos';
import { standardName } from '@/lib/bulkImages';
import { cleanIds, purchaseRows } from '@/lib/purchase';
import { lotCode } from '@/lib/pieceSearch';
import { PURCHASE_COLS, purchaseTemplate } from '@/lib/templates';
import { downloadTemplate, parseSheetDate, parseSizeGroup, readTableFile, rowsByHeader } from '@/lib/xlsx';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type SizeBand, sizeBandForHeight } from '@/lib/ids';
import { openLabels } from '@/lib/labels';
import { shortCode } from '@/lib/shortcode';
import { useSession } from '@/lib/session';
import { kvSaveSoon, memLoad, memSet } from '@/lib/db';
import { supabase } from '@/lib/supabase';

/** imp = came from Upload Excel / Paste (shown compact on a big lot); edit = opened for editing (owner 20-12-2026) */
interface SeedRow { size_band_id: string; color_id: string; stress_id: string; weight: string; length: string; width: string; height: string; lot_no: string; photos?: PhotoRef[]; imp?: boolean; edit?: boolean }
interface Band { id: string; label: string; length: number; width: number; thickness_min: number | null; thickness_max: number | null }
const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
const cellIn = 'h-10 w-full min-w-0 rounded-lg border border-slate-300 px-2';
/** row columns on a wide screen: # · ct · L · W · H · size band · color · stress · photo · ✕ (phone: 6 columns, 2 lines) */
const COLS = 'sm:grid-cols-[2.25rem_4.5rem_4rem_4rem_4rem_minmax(7rem,1fr)_5.5rem_5rem_3.5rem_3rem]';
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

export default function Purchase() {
  const owner = useIsOwner(); const DK = 'purchase';   // form draft on this phone (owner 16-12-2026)
  const nk = useNumKeys(); const nkInt = useNumKeys('numeric');
  const { person, boot, online, can } = useSession(); const router = useRouter(); const { gate, pinEl } = usePinGate();
  const [kind, setKind] = useDraftState<'seed' | 'block' | 'moly' | 'consumable'>(DK, 'kind', 'seed');
  const pieceKind = kind === 'seed' || kind === 'block';
  const [date, setDate] = useDraftState(DK, 'date', today()); const [party, setParty] = useDraftState(DK, 'party', ''); const [price, setPrice] = useDraftState(DK, 'price', ''); const [notes, setNotes] = useDraftState(DK, 'notes', '');
  type Masters = { bands: Band[]; colors: { id: string; code: string }[]; stress: { id: string; code: string }[]; parties: { id: string; name: string }[];
    molyTypes: { id: string; code: string }[]; sites: { id: string; name: string }[] };
  const [masters, setMasters] = useState<Masters | null>(null);
  const [site, setSite] = useDraftState(DK, 'site', ''); const [family, setFamily] = useDraftState(DK, 'family', '10/10');
  const [rows, setRows] = useDraftState<SeedRow[]>(DK, 'rows', []); const [paste, setPaste] = useState('');
  // default colour / stress for new and imported rows (owner 20-12-2026); '' = WHITE / T2. editAll opens every compact row; photoRow = the row whose photos are open
  const [defColor, setDefColor] = useDraftState(DK, 'defColor', ''); const [defStress, setDefStress] = useDraftState(DK, 'defStress', '');
  const [editAll, setEditAll] = useState(false); const [photoRow, setPhotoRow] = useState<number | null>(null);
  const [molyType, setMolyType] = useDraftState(DK, 'molyType', ''); const [molyQ, setMolyQ] = useState(''); const [qty, setQty] = useDraftState(DK, 'qty', '1');
  const [lines, setLines] = useDraftState(DK, 'lines', [{ item: '', qty: '', unit: '', rate: '' }]);
  const [photos, setPhotos] = useDraftState<PhotoRef[]>(DK, 'photos', []);   // seed / block purchase: photo of the pieces (owner 08-12-2026)
  const [result, setResult] = useState<{ purchase_no: string; items: { no: string; barcode?: string; weight?: number }[] } | null>(null);
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const xlsRef = useRef<HTMLInputElement>(null); const [fileInfo, setFileInfo] = useState<string | null>(null);

  useEffect(() => {
    if (!online) return;
    let gone = false;
    (async () => {
      const show = (x: Masters, first: boolean) => { if (gone) return; setMasters(x); if (first) { setSite(boot?.site.id ?? x.sites[0]?.id ?? ''); setParty(x.parties[0]?.id ?? ''); } };
      // the lists of the last time at once (owner 23-12-2026); the fresh ones never change a supplier or site already picked
      const kept = await memLoad<Masters>('purchase_lists').catch(() => undefined); if (kept) show(kept, true);
      const sb = supabase();
      const [b, c, s, p, m, si] = await Promise.all([
        sb.from('size_bands').select('id, label, length, width, thickness_min, thickness_max').eq('active', true).order('label'),
        sb.from('colors').select('id, code').order('sort_order'), sb.from('stress_types').select('id, code').order('sort_order'),
        sb.from('parties').select('id, name').eq('kind', 'supplier').eq('active', true).order('name'),
        sb.from('moly_types').select('id, code').eq('active', true).order('code'), sb.from('sites').select('id, name').eq('active', true).order('code')]);
      const bad = [b, c, s, p, m, si].some((r) => r.error); if (bad && kept) return;
      const x: Masters = { bands: (b.data ?? []) as Band[], colors: c.data ?? [], stress: s.data ?? [], parties: p.data ?? [], molyTypes: m.data ?? [], sites: si.data ?? [] };
      show(x, !kept); if (!bad) { memSet('purchase_lists', x); kvSaveSoon({ purchase_lists: x }); }
    })();
    return () => { gone = true; };
  }, [online, boot?.site.id]);

  const blank = useMemo<SeedRow>(() => ({ size_band_id: '', color_id: defColor || (masters?.colors.find((c) => c.code === 'WHITE')?.id ?? ''),
    stress_id: defStress || (masters?.stress.find((s) => s.code === 'T2')?.id ?? ''), weight: '', length: '', width: '', height: '', lot_no: '' }), [masters, defColor, defStress]);
  useEffect(() => { if (masters && !rows.length) setRows([blank]); }, [masters, blank, rows.length]);

  if (!online) return <p className="p-6">Purchases need internet (numbers and barcodes are given by the server).</p>;
  if (!person || !can('stock.purchase')) return <p className="p-6">You do not have the right to enter purchases. Ask the admin.</p>;
  if (!masters) return <Loading text="Loading…" />;

  const fam = family.split('/').map(Number);
  const sbands: SizeBand[] = masters.bands.map((b) => ({ label: b.label, length: Number(b.length), width: Number(b.width), thicknessMin: b.thickness_min == null ? null : Number(b.thickness_min), thicknessMax: b.thickness_max == null ? null : Number(b.thickness_max) }));
  const bandFor = (h: string, f: number[] = fam) => { const sbd = h ? sizeBandForHeight(Number(h), sbands, { length: f[0], width: f[1] }) : undefined; return masters.bands.find((b) => b.label === sbd?.label)?.id ?? ''; };
  const setRow = (i: number, k: keyof SeedRow, v: string) => setRows((rs) => rs.map((r, j) => {
    if (j !== i) return r;
    const n = { ...r, [k]: k === 'lot_no' || k.endsWith('_id') ? v : v.replace(',', '.').replace(/[^0-9.]/g, '') };
    if (k === 'height' && (!r.size_band_id || r.size_band_id === bandFor(r.height))) n.size_band_id = bandFor(n.height);   // band follows height unless changed by hand
    return n;
  }));
  const applyPaste = () => {
    const parsed = paste.trim().split(/\r?\n/).map((l) => l.split(/\t|;|,(?=\s*\d)/).map((x) => x.trim())).filter((c) => c[0]);
    const add = parsed.map((c) => ({ ...blank, imp: true, weight: c[0] ?? '', length: c[1] ?? '', width: c[2] ?? '', height: c[3] ?? '', size_band_id: bandFor(c[3] ?? ''), lot_no: c[4] ?? '' }));
    setRows((rs) => [...rs.filter((r) => r.weight), ...add]); setPaste('');
  };
  // Upload Excel (owner 20-12-2026): the template's columns, matched by header (src/lib/templates.ts)
  const applyFile = async (file: File) => {
    setErr(null); setFileInfo(null);
    let table: string[][];
    try { table = await readTableFile(file); } catch { return setErr(`Could not read ${file.name}. Save it as .xlsx or .csv from the template.`); }
    const { records, missing } = rowsByHeader(table, PURCHASE_COLS);
    if (missing.length) return setErr(`${file.name}: column ${missing.join(', ')} not found. Use Download Template (.xlsx).`);
    const num = (v: string) => v.replace(',', '.').replace(/[^0-9.]/g, '');
    const code = (list: { id: string; code: string }[], v: string, def: string) => (v ? list.find((x) => x.code.toLowerCase() === v.toLowerCase())?.id : undefined) ?? def;
    const bad: string[] = [];
    const add = records.filter((r) => num(r.weight ?? '')).map((r) => {
      const g = r.group ? parseSizeGroup(r.group) : null; if (r.group && !g) bad.push(`row ${r._row}: size group "${r.group}"`);
      if (r.color && !masters.colors.some((c) => c.code.toLowerCase() === r.color.toLowerCase())) bad.push(`row ${r._row}: colour "${r.color}"`);
      if (r.stress && !masters.stress.some((c) => c.code.toLowerCase() === r.stress.toLowerCase())) bad.push(`row ${r._row}: stress "${r.stress}"`);
      const height = num(r.height ?? '');
      return { ...blank, imp: true, weight: num(r.weight), length: num(r.length ?? ''), width: num(r.width ?? ''), height, size_band_id: bandFor(height, g ?? fam), lot_no: r.lot ?? '',
        color_id: code(masters.colors, r.color ?? '', blank.color_id), stress_id: code(masters.stress, r.stress ?? '', blank.stress_id) };
    });
    if (!add.length) return setErr(`${file.name}: no rows with a weight.`);
    const d = records.map((r) => (r.date ? parseSheetDate(r.date) : null)).find(Boolean);
    if (d) setDate(d);
    setRows((rs) => [...rs.filter((r) => r.weight), ...add]);
    setFileInfo(`${add.length} row(s) added from ${file.name}${d ? ` · date ${d}` : ''}. Check them below.${bad.length ? ` Not recognised (default used): ${bad.slice(0, 4).join('; ')}.` : ''}`);
  };
  const totalW = rows.reduce((s, r) => s + (Number(r.weight) || 0), 0);
  // summary of the lot (owner 20-12-2026): count, ct, average height, photos, rows still missing a size band
  const filledRows = rows.filter((r) => r.weight); const hts = filledRows.map((r) => Number(r.height)).filter((x) => x > 0);
  const avgHt = hts.length ? hts.reduce((a, b) => a + b, 0) / hts.length : null;
  const withPhoto = filledRows.filter((r) => r.photos?.length).length;
  const noBand = kind === 'seed' ? filledRows.filter((r) => !(r.size_band_id || bandFor(r.height))).length : 0;
  const noPhoto = photos.length ? 0 : filledRows.length - withPhoto;
  const big = rows.length > 8;   // a big lot: imported rows are shown compact (values + Edit) unless Edit all
  const isOpen = (r: SeedRow) => !big || editAll || !r.imp || !!r.edit || !r.weight || (kind === 'seed' && !(r.size_band_id || bandFor(r.height)));
  const code = (list: { id: string; code: string }[], id: string) => list.find((x) => x.id === id)?.code ?? '—';
  const noun = kind === 'block' ? 'block' : 'seed';

  const submit = async () => {
    setErr(null); setBusy(true);
    // never send an id as "": Postgres casts site_id / size_band_id straight to uuid (live bug 20-12-2026)
    const siteId = site || boot?.site.id || masters.sites[0]?.id || '';
    if (!siteId) { setBusy(false); return setErr('Choose the site.'); }
    const p: Record<string, unknown> = { kind, site_id: siteId, purchase_date: date, party_id: party || null, price_ct: price ? Number(price) : null, notes: notes.trim() || null };
    if (pieceKind) {
      const good = purchaseRows(rows, (h) => bandFor(h));
      const bad = kind === 'seed' ? good.findIndex((r) => !r.size_band_id) : -1;
      if (!good.length) { setBusy(false); return setErr(kind === 'block' ? 'Enter at least one block.' : 'Enter at least one seed.'); }
      if (bad >= 0) { setBusy(false); return setErr(`Row ${bad + 1}: choose the size band.`); }
      // a photo of the pieces: one of the whole purchase, or one on every row (owner 08-12-2026)
      if (!photos.length && good.some((r) => !(r.photos as unknown[]).length)) { setBusy(false); return setErr('Take a photo of the purchased pieces, or a photo on every row.'); }
      p.photos = photos;
      p[kind === 'block' ? 'blocks' : 'seeds'] = good;
    } else if (kind === 'moly') {
      if (!molyType) return setErr('Choose the moly type.');   // was sent empty: the server answered with a raw uuid error
      if (!(Number(qty) >= 1)) return setErr('Enter how many molies (1 or more).');
      p.moly_type_id = molyType; p.qty = Number(qty);
    }
    else p.lines = lines.filter((l) => l.item).map((l) => ({ item: l.item, qty: Number(l.qty), unit: l.unit, rate: l.rate ? Number(l.rate) : null }));
    gate('Save purchase', async () => {
      setBusy(true);
      const allPhotos = [...photos, ...(pieceKind ? rows.flatMap((r) => (r.weight ? r.photos ?? [] : [])) : [])];
      if (allPhotos.length) {   // the purchase is saved online: upload the photos first so the server copy is complete
        if (!(await ensurePhotosUploaded(allPhotos.map((x) => x.id)))) { setBusy(false); return setErr("Photo couldn't upload — check Wi-Fi and tap Save again."); }
      }
      const { data, error } = await supabase().rpc('create_purchase', { p: cleanIds(p) });
      setBusy(false);
      if (error) return setErr(error.message.replace(/_/g, ' '));
      setResult(data as typeof result); clearDraft(DK);
      announce({ level: 'big', title: `Purchase ${(data as { purchase_no?: string })?.purchase_no ?? ''} saved`, sub: `${(data as { items?: unknown[] })?.items?.length ?? 0} item(s) numbered`,
        made: [{ label: kind === 'block' ? 'Block' : kind === 'seed' ? 'Seed' : kind === 'moly' ? 'Moly' : 'Item', pe: !!pieceKind, nos: ((data as { items?: { no?: string }[] })?.items ?? []).flatMap((i) => (i.no ? [i.no] : [])) }].filter((g) => g.nos.length) });
    }, () => setBusy(false));
    setBusy(false);
  };

  if (owner) return <Page title="Purchase" back="/stock"><OwnerLooks what="A purchase" /></Page>;
  if (result) return (
    <main className="mx-auto max-w-2xl space-y-3 p-4">
      <h1 className="text-xl font-bold">Saved {result.purchase_no}</h1>
      <p className="text-sm text-slate-600">{result.items.length} item(s) numbered.</p>
      <ul className="max-h-[50dvh] divide-y divide-slate-100 overflow-y-auto rounded-2xl bg-white text-sm shadow-sm">
        {result.items.map((it) => <li key={it.no} className="flex justify-between gap-2 p-2"><span><PeCode no={it.no} /></span><span className="text-slate-500">{it.barcode ?? ''}</span></li>)}</ul>
      {pieceKind && <button onClick={() => openLabels(result.items.map((i, k) => { const r = rows.filter((x) => x.weight)[k]; return { no: i.no, barcode: i.barcode ?? null, line2: `${i.weight} ct`, code: shortCode(kind === 'block' ? 'block' : 'seed', i.barcode), weight: i.weight, length: r?.length, width: r?.width, height: r?.height }; }), router)}
        className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Print {result.items.length} labels</button>}
      {/* one tap to a batch of these pieces (owner 20-12-2026): /batches opens Make a batch with them ticked, ready for Auto-arrange */}
      {pieceKind && can('floor.load_batch') && lotCode(result.purchase_no) && <button onClick={() => router.push(`/batches?make=1&pick=${lotCode(result.purchase_no)}`)}
        className="h-14 w-full rounded-2xl bg-sky-700 text-lg font-semibold text-white">Make a batch from these {result.items.length} pieces →</button>}
      <button onClick={() => { setResult(null); setRows([blank]); setPhotos([]); }} className="h-12 w-full rounded-xl border border-slate-300 bg-white">New purchase</button>
    </main>);

  return (
    <Page title="Purchase" back="/stock">
      <DraftBar draft={DK} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="What are you buying">
        {([['seed', 'Seeds'], ['block', 'Blocks'], ['moly', 'Moly'], ['consumable', 'Other items']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setKind(k)} aria-pressed={kind === k}
            className={`h-14 rounded-2xl text-lg font-semibold ${kind === k ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white'}`}>{l}</button>))}
      </div>
      <section className="grid grid-cols-2 gap-3 rounded-2xl bg-white p-4 shadow-sm sm:grid-cols-4">
        <label className="text-sm font-medium">Date<input type="date" className={`${input} mt-1`} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="text-sm font-medium">Supplier<select className={`${input} mt-1`} value={party} onChange={(e) => setParty(e.target.value)}>
          <option value="">—</option>{masters.parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="text-sm font-medium">Site<select className={`${input} mt-1`} value={site} onChange={(e) => setSite(e.target.value)}>{masters.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        {pieceKind && <label className="text-sm font-medium">Price per ct<input className={`${input} mt-1`} {...nk} value={price} onChange={(e) => setPrice(e.target.value)} /></label>}
        <label className="col-span-2 text-sm font-medium sm:col-span-3">Notes<input className={`${input} mt-1`} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      </section>

      {pieceKind && <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="mb-2 flex flex-wrap items-end gap-2">
          <h2 className="mr-auto font-bold">{kind === 'block' ? 'Blocks' : 'Seeds'}</h2>
          <label className="text-sm">Size family <select className="h-11 rounded-lg border border-slate-300 px-2" value={family} onChange={(e) => setFamily(e.target.value)}>
            {['10/10', '15/15', '20/20'].map((f) => <option key={f}>{f}</option>)}</select></label>
          {/* defaults for new and imported rows (owner 20-12-2026); each row can still be changed */}
          <label className="text-sm">Color <select className="h-11 rounded-lg border border-slate-300 px-2" aria-label="Default color" value={blank.color_id} onChange={(e) => setDefColor(e.target.value)}>
            {masters.colors.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select></label>
          <label className="text-sm">Stress <select className="h-11 rounded-lg border border-slate-300 px-2" aria-label="Default stress" value={blank.stress_id} onChange={(e) => setDefStress(e.target.value)}>
            {masters.stress.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select></label>
        </div>
        {/* import first (owner 20-12-2026): no scrolling past a 28-row lot to upload or add photos */}
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Excel import">
          <button type="button" className="h-11 rounded-xl border border-slate-300 bg-white px-4 font-medium" onClick={() => xlsRef.current?.click()}>Upload Excel</button>
          <button type="button" className="h-11 rounded-xl border border-slate-300 bg-white px-4 font-medium" onClick={() => downloadTemplate(purchaseTemplate(kind === 'block' ? 'block' : 'seed', today()))}>Download Template (.xlsx)</button>
          <input ref={xlsRef} type="file" hidden aria-label="Excel file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void applyFile(f); }} />
          {/* photos named 1.jpg, 2.jpg … (or with the lot / piece code) go on row #1, #2 … as S10-0001.jpg (owner 20-12-2026) */}
          <BulkImages hint="Photos go on the rows and are saved with the purchase."
            targets={rows.map((r, i) => (r.weight ? { key: String(i), no: i + 1, code: String(i + 1).padStart(4, '0'), label: `${r.lot_no ? `${r.lot_no} · ` : ''}${r.weight} ct`, name: standardName(r.lot_no || 'PUR', String(i + 1).padStart(4, '0')) } : null)).filter((t) => t != null)}
            onImport={async (items) => {
              const got: { i: number; ref: PhotoRef }[] = [];
              for (const it of items) got.push({ i: Number(it.target.key), ref: await savePhoto(it.file, boot?.site.code ?? 'SITE', 'piece', it.name) });
              setRows((rs) => rs.map((r, j) => { const add = got.filter((g) => g.i === j).map((g) => g.ref); return add.length ? { ...r, photos: [...(r.photos ?? []), ...add] } : r; }));
              return `${got.length} photo(s) put on their rows. They upload now and are saved with the purchase.`;
            }} />
        </div>
        <details className="mt-1"><summary className="min-h-10 cursor-pointer text-sm font-medium">Paste from Excel (weight, L, W, H, lot)</summary>
          <textarea className="mt-1 w-full rounded-xl border border-slate-300 p-2 font-mono text-sm" rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'1.33\t11.05\t9.53\t1.46\n1.20\t10.90\t9.40\t1.40'} />
          <button className="h-11 rounded-xl border border-slate-300 px-4" onClick={applyPaste}>Add pasted rows</button></details>
        {fileInfo && <p role="status" className="mt-1 text-sm text-emerald-700">{fileInfo}</p>}

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-sky-500/10 px-3 py-2 text-sm tabular-nums text-slate-800 ring-1 ring-inset ring-sky-500/20" aria-label="Lot summary">
          <b>{filledRows.length} {noun}{filledRows.length === 1 ? '' : 's'}</b><span>{totalW.toFixed(3)} ct</span><span>Avg H {avgHt != null ? avgHt.toFixed(2) : '—'} mm</span>
          <span>{withPhoto}/{filledRows.length} photos</span>{kind === 'seed' && <span className={noBand ? 'font-semibold text-amber-800' : ''}>{noBand} missing band</span>}
          {big && <button type="button" onClick={() => { setEditAll((x) => !x); setRows((rs) => rs.map((r) => ({ ...r, edit: false }))); }} aria-pressed={editAll}
            className="ml-auto min-h-9 rounded-full bg-white px-3 text-sm font-semibold text-slate-800 ring-1 ring-inset ring-slate-300">{editAll ? 'Done editing' : 'Edit all'}</button>}
        </div>
        <p className="mb-2 mt-1 text-xs text-slate-500">Size band is picked from the height (e.g. 1.46 → {family}/1.21-2.00); change it if needed.</p>

        {/* compact scrollable table (owner 20-12-2026): sticky header on wide screens, a 2-line row on a phone */}
        <div className="max-h-[420px] overflow-y-auto rounded-xl ring-1 ring-inset ring-slate-200" aria-label={`${kind === 'block' ? 'Block' : 'Seed'} rows`}>
          <div className={`sticky top-0 z-10 hidden gap-1.5 bg-slate-100 px-2 py-1.5 text-xs font-semibold text-slate-600 sm:grid ${COLS}`} aria-hidden>
            {['#', 'ct', 'L', 'W', 'H', 'Size band', 'Color', 'Stress', 'Photo', ''].map((h, k) => <span key={k}>{h}</span>)}</div>
          {rows.map((r, i) => {
            const ph = r.photos?.length ?? 0;
            const photoBtn = <button type="button" onClick={() => setPhotoRow(i)} aria-label={`Row ${i + 1} photo${ph ? `, ${ph} added` : ''}`}
              className={`h-10 w-full rounded-lg text-sm font-semibold ${ph ? 'bg-emerald-500/10 text-emerald-800' : 'text-slate-600 ring-1 ring-inset ring-slate-300'}`}>{ph ? `${ph} ✓` : '📷'}</button>;
            const del = <button className="h-10 rounded-lg text-red-600" aria-label={`Remove row ${i + 1}`} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>✕</button>;
            if (!isOpen(r)) return (
              <div key={i} className={`grid grid-flow-row-dense grid-cols-6 items-center gap-1.5 border-t border-slate-100 px-2 py-1 text-sm tabular-nums sm:min-h-10 ${COLS}`} aria-label={`Row ${i + 1}`}>
                <span className="text-xs font-semibold text-slate-500">#{i + 1}</span><b>{r.weight}</b><span>{r.length || '–'}</span><span>{r.width || '–'}</span><span>{r.height || '–'}</span>
                <span className="col-span-3 truncate text-slate-700 sm:col-span-1">{masters.bands.find((b) => b.id === (r.size_band_id || bandFor(r.height)))?.label ?? '—'}</span>
                <span>{code(masters.colors, r.color_id)}</span><span>{code(masters.stress, r.stress_id)}</span>{photoBtn}
                <button type="button" className="h-10 rounded-lg text-sm font-semibold text-sky-800" aria-label={`Edit row ${i + 1}`} onClick={() => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, edit: true } : x)))}>Edit</button>
              </div>);
            return (
              <div key={i} className={`grid grid-flow-row-dense grid-cols-6 items-center gap-1.5 border-t border-slate-100 px-2 py-1.5 ${COLS}`} aria-label={`Row ${i + 1}`}>
                <span className="text-xs font-semibold text-slate-500">#{i + 1}</span>
                <input className={cellIn} {...nk} placeholder="ct" aria-label={`Row ${i + 1} weight`} value={r.weight} onChange={(e) => setRow(i, 'weight', e.target.value)} />
                <input className={cellIn} {...nk} placeholder="L" aria-label={`Row ${i + 1} length`} value={r.length} onChange={(e) => setRow(i, 'length', e.target.value)} />
                <input className={cellIn} {...nk} placeholder="W" aria-label={`Row ${i + 1} width`} value={r.width} onChange={(e) => setRow(i, 'width', e.target.value)} />
                <input className={cellIn} {...nk} placeholder="H" aria-label={`Row ${i + 1} height`} value={r.height} onChange={(e) => setRow(i, 'height', e.target.value)} />
                <select className={`${cellIn} col-span-3 sm:col-span-1`} aria-label={`Row ${i + 1} size band`} value={r.size_band_id} onChange={(e) => setRow(i, 'size_band_id', e.target.value)}>
                  <option value="">size…</option>{masters.bands.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select>
                <select className={cellIn} aria-label={`Row ${i + 1} color`} value={r.color_id} onChange={(e) => setRow(i, 'color_id', e.target.value)}>{masters.colors.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select>
                <select className={cellIn} aria-label={`Row ${i + 1} stress`} value={r.stress_id} onChange={(e) => setRow(i, 'stress_id', e.target.value)}>{masters.stress.map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}</select>
                {photoBtn}{del}
              </div>);
          })}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button className="h-11 rounded-xl border border-slate-300 px-4" onClick={() => setRows((rs) => [...rs, { ...blank, size_band_id: rs.at(-1)?.size_band_id ?? '', color_id: rs.at(-1)?.color_id ?? blank.color_id, stress_id: rs.at(-1)?.stress_id ?? blank.stress_id }])}>+ Add row</button>
        </div>
      </section>}
      {/* one row's photos, opened from its 📷 / "1 ✓" badge (owner 20-12-2026: no full photo box inside every row) */}
      {pieceKind && photoRow != null && rows[photoRow] && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center" role="dialog" aria-label={`Row ${photoRow + 1} photos`} onClick={() => setPhotoRow(null)}>
        <div className="surface w-full max-w-md space-y-3 rounded-2xl bg-white p-4 shadow-lg" onClick={(e) => e.stopPropagation()}>
          <h3 className="font-semibold">Row #{photoRow + 1} · {rows[photoRow].weight || '—'} ct</h3>
          <PhotoInput label={`Row ${photoRow + 1} photo`} kind="piece" value={rows[photoRow].photos ?? []} onChange={(v) => setRows((rs) => rs.map((x, j) => (j === photoRow ? { ...x, photos: v } : x)))} />
          <button type="button" onClick={() => setPhotoRow(null)} className="h-12 w-full rounded-xl bg-slate-900 font-semibold text-white">Done</button></div></div>}
      {pieceKind && <section className="rounded-2xl bg-white p-4 shadow-sm">
        <PhotoInput label={`Photo of the purchased ${kind === 'block' ? 'blocks' : 'seeds'}`} kind="purchase" value={photos} onChange={setPhotos} required={!rows.filter((r) => r.weight).every((r) => r.photos?.length)} />
        <p className="mt-1 text-xs text-slate-500">Shown on every piece of this purchase. Not needed when every row has its own photo (📷 on the row). Needs internet to save.</p></section>}

      {kind === 'moly' && <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
        <input className={input} placeholder="Search moly type" value={molyQ} onChange={(e) => setMolyQ(e.target.value)} />
        <select className={input} size={6} value={molyType} onChange={(e) => setMolyType(e.target.value)} aria-label="Moly type">
          {masters.molyTypes.filter((m) => m.code.toLowerCase().includes(molyQ.toLowerCase())).map((m) => <option key={m.id} value={m.id}>{m.code}</option>)}</select>
        <label className="block text-sm font-medium">Quantity<input className={`${input} mt-1`} {...nkInt} value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} /></label>
      </section>}

      {kind === 'consumable' && <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
        {lines.map((l, i) => <div key={i} className="grid grid-cols-4 gap-2">
          <input className={`${cellIn} col-span-4 sm:col-span-1`} placeholder="Item" value={l.item} onChange={(e) => setLines((ls) => ls.map((x, j) => j === i ? { ...x, item: e.target.value } : x))} />
          <input className={cellIn} {...nk} placeholder="Qty" value={l.qty} onChange={(e) => setLines((ls) => ls.map((x, j) => j === i ? { ...x, qty: e.target.value } : x))} />
          <input className={cellIn} placeholder="Unit" value={l.unit} onChange={(e) => setLines((ls) => ls.map((x, j) => j === i ? { ...x, unit: e.target.value } : x))} />
          <input className={cellIn} {...nk} placeholder="Rate" value={l.rate} onChange={(e) => setLines((ls) => ls.map((x, j) => j === i ? { ...x, rate: e.target.value } : x))} />
        </div>)}
        <button className="h-11 rounded-xl border border-slate-300 px-4" onClick={() => setLines((ls) => [...ls, { item: '', qty: '', unit: '', rate: '' }])}>+ Add line</button>
      </section>}

      {/* sticky Save bar (owner 20-12-2026): live summary + what is still missing, no scrolling past the list */}
      <div className="kb-unstick solid-bar sticky bottom-3 z-20 space-y-1.5 rounded-2xl bg-white p-2 shadow-lg ring-1 ring-slate-900/10">
        {pieceKind && <p className="flex flex-wrap gap-x-3 px-1 text-sm tabular-nums text-slate-700" aria-label="Save summary"><b>{filledRows.length} {noun}{filledRows.length === 1 ? '' : 's'} · {totalW.toFixed(3)} ct</b>
          {noBand > 0 && <span className="font-semibold text-amber-800">{noBand} missing size band</span>}
          {noPhoto > 0 && <span className="font-semibold text-amber-800">{noPhoto} without photo{photos.length ? '' : ' (or add one purchase photo)'}</span>}</p>}
        {err && <p className="px-1 text-sm font-medium text-red-600" role="alert">{err}</p>}
        <button disabled={busy} onClick={() => void submit()} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white disabled:opacity-50">{busy ? <Busy>Saving…</Busy> : 'Save purchase'}</button>
      </div>
      {pinEl}
    </Page>
  );
}
