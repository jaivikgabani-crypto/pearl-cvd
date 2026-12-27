'use client';
import OwnerLooks, { useIsOwner } from '@/components/OwnerLooks';
import { PeCode } from '@/components/PeCode';
import { useRef, useState } from 'react';
import { useNumKeys } from '@/lib/numkeys';
import BulkImages from '@/components/BulkImages';
import HeightsPaste from '@/components/floor/HeightsPaste';
import Scanner from '@/components/Scanner';
import { labelBatch } from '@/lib/shortcode';
import { contFind, contMatches, contSort, endedAgo } from '@/lib/continuePick';
import { usePinGate } from '@/components/SignOff';
import PhotoInput from '@/components/PhotoInput';
import { standardName } from '@/lib/bulkImages';
import { ensurePhotosUploaded, type PhotoRef, savePhoto } from '@/lib/photos';
import { supabase } from '@/lib/supabase';
import { offerCrop } from '@/lib/cropJob';
import { useGun } from '@/lib/gun';
import HolderGrid from '@/components/HolderGrid';
import { act, type Batch, batchTitle, canContinue, whyNotContinue, type Floor, batchHint, lastCycleNo } from '@/lib/floor';
import { holderMm, layoutVer, packRows, rowsFree, rowsOf, rowsPayload, rowsProblem, placeCells } from '@/lib/layout';
import Num from '@/components/Num';
import RowsPanel from './RowsPanel';
import { uuid } from '@/lib/outbox';
import { holdParts, holdText } from '@/lib/hold';
import HoldPick from '@/components/HoldPick';
import { useSession } from '@/lib/session';

const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';

/** batches that can go back in as they are: a cycle done, not final, back in the lab (not at laser / polish) */

/** Same-batch continuation (owner 19-12-2026, PR #3): the same pieces go back in after a cycle, a few may be held.
 *  Only the total weight (ct), the height of each piece (mm) and the plotting photo (compulsory) are asked. */
/** what the form starts with for a batch: its weight now and the last heights */
const prefill = (nb: Batch | null) => {
  const prev = nb?.now_heights ?? nb?.last_cycle?.final_heights ?? {};
  const own = (c: { cell_no: number; start_height: number | null }) => prev[String(c.cell_no)] ?? (nb?.changed?.added ? c.start_height : null);   // a piece added since the last cycle has its stock height (0166)
  return { weight: nb?.weight_now != null && !nb.changed ? String(nb.weight_now) : '',
    hs: Object.fromEntries((nb?.cells ?? []).map((c) => [String(c.cell_no), own(c) != null ? String(own(c)) : ''])) as Record<string, string> };
};

/** initial: a batch no / id from the link (/batches?make=1&continue=P1084) to pre-select */
type ContinueProps = { floor: Floor; done: () => void; initial?: string | null };
export default function ContinueBatch(p: ContinueProps) { return useIsOwner() ? <OwnerLooks what="The next cycle of a batch" back={p.done} /> : <ContinueForm {...p} />; }
function ContinueForm({ floor, done, initial }: ContinueProps) {
  const nk = useNumKeys();
  const { person, online, boot, can } = useSession(); const { gate, pinEl } = usePinGate();
  const list = contSort((floor.batches ?? []).filter(canContinue));
  const [first] = useState(() => contFind(list, initial));
  const hidden = initial && !first ? contFind(floor.batches ?? [], initial) : null;   // a link to a batch that cannot be continued says why
  const [bid, setBid] = useState(first?.id ?? ''); const [ver, setVer] = useState(() => layoutVer(first));   // the piece numbers it was picked with (0153)
  const b = list.find((x) => x.id === bid) ?? null;
  const [q, setQ] = useState(''); const [scan, setScan] = useState(false); const [scanMsg, setScanMsg] = useState<string | null>(null);
  const [id] = useState(() => uuid());   // one id: Save again after a dropped connection is the same continuation
  const [weight, setWeight] = useState(() => prefill(first).weight); const [hs, setHs] = useState<Record<string, string>>(() => prefill(first).hs);
  const [hold, setHold] = useState<Record<number, string>>({}); const [own, setOwn] = useState<Record<number, string>>({}); const [photos, setPhotos] = useState<PhotoRef[]>([]);
  const [rows, setRows] = useState<number[] | null>(null); const [dia, setDia] = useState(''); const [seedIn, setSeedIn] = useState('');   // new rows after a re-pack (0162); Ø and seed size only for an old batch without them
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null); useGun(box, false);
  const pick = (x: string) => {
    const nb = list.find((y) => y.id === x) ?? null; setBid(x); setHold({}); setOwn({}); setRows(null); setDia(''); setSeedIn(''); setErr(null); setScan(false); setQ('');
    setVer(layoutVer(nb)); const f = prefill(nb); setWeight(f.weight); setHs(f.hs);
  };
  const hits = list.filter((x) => contMatches(x, q));
  const card = (x: Batch) => {
    const cn = lastCycleNo(x);
    return <><span className="block"><PeCode no={x.batch_no ?? 'New batch'} hint={batchHint(x)} now /></span>
      <span className="block text-sm text-slate-700">After cycle {cn} → {cn + 1} · {x.cells.length} pcs{x.last_cycle?.end_at ? ` · ended ${endedAgo(x.last_cycle.end_at)}` : ''}</span>
      {x.last_cycle?.chocolate?.chocolate_no && <span className="block text-xs text-slate-500">{x.last_cycle.chocolate.chocolate_no}</span>}</>;
  };
  const cells = b?.cells ?? []; const active = cells.filter((c) => hold[c.cell_no] == null);
  const loose = b?.last_cycle?.output === 'pieces';   // Hold only for separate pieces (0162, as the server): a joined chocolate goes back whole
  const size = Number(b?.layout?.size) || Number(b?.seed_size) || Number(seedIn) || 0, savedD = holderMm(b?.holder_size, size), D = savedD ?? (Math.round(Number(dia)) || 0);
  const mayRows = !!b && loose && active.length > 0 && active.every((c) => c.id) && rowsFree(b.layout, active.length);
  const g = b && active.length ? placeCells(active, b) : null;
  const mayPhoto = online && can('stock.purchase') && cells.some((c) => c.piece_id);   // piece_add_photos needs stock.purchase (same as the batch page)
  const save = () => {
    setErr(null);
    if (!b) return setErr('Pick the batch.');
    if (!(Number(weight) > 0)) return setErr('Enter the total weight (ct) of the pieces going in.');
    if (!active.length) return setErr('Every piece is held: nothing goes back in.');
    const open = cells.filter((c) => hold[c.cell_no] != null && !holdParts(hold[c.cell_no]).tag);
    if (open.length) return setErr(`Held piece ${open.map((c) => c.cell_no).join(', ')}: tap OK or REJECT.`);
    const light = cells.filter((c) => hold[c.cell_no] != null && !(Number(own[c.cell_no]) > 0)); if (light.length) return setErr(`Held piece ${light.map((c) => c.cell_no).join(', ')}: weigh it on its own and enter its ct.`);   // it leaves the group (0184)
    const miss = active.filter((c) => !(Number(hs[String(c.cell_no)]) > 0));
    if (miss.length) return setErr(`Enter the height of piece ${miss.map((c) => c.cell_no).join(', ')}.`);
    if (!photos.length) return setErr('Take the plotting photo.');
    const bad = mayRows && rows ? rowsProblem(rows, active.length, size, D) : null; if (bad) return setErr(`Rows: ${bad}`);
    const packed = mayRows && rows ? packRows(active, rows, size) : null;
    gate(`Continue ${batchTitle(b)}`, async () => {
      await act('batch.continue', { id, batch_id: b.id, layout_version: ver, total_weight: Number(weight),
        heights: Object.fromEntries(active.map((c) => [String(c.cell_no), Number(hs[String(c.cell_no)])])),
        hold: Object.entries(hold).map(([n, r]) => ({ cell_no: Number(n), reason: holdParts(r).tag ? holdText(holdParts(r).tag!, holdParts(r).why) : r.trim() || null, weight: Number(own[Number(n)]) })), photos,
        ...(packed ? { ...rowsPayload(packed, rows!, size), ...(savedD ? {} : { holder_size: D }) } : {}) }, person!.id);
      const hint = batchHint(b); offerCrop({ batchId: b.id, batchNo: b.batch_no, hint, machine: hint.machine ?? null, run: hint.run ?? null, photos, cycle: lastCycleNo(b) + 1, after: true });   // block photos (owner 24-12-2026)
      done();
    });
  };
  return (
    <div className="space-y-4" data-kb-context={b ? `Continue ${batchTitle(b)}` : undefined}>
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        {/* picker (owner 21-12-2026): search or scan, newest-ended first; once picked it folds behind Change batch */}
        <p className="text-sm font-medium">Batch (after its last cycle)</p>
        {b ? <div className="flex items-start gap-2 rounded-xl bg-sky-50 p-3 ring-1 ring-sky-200">
            <span className="min-w-0 flex-1">{card(b)}</span>
            <button type="button" onClick={() => { setBid(''); setErr(null); }} className="h-11 shrink-0 rounded-xl bg-white px-3 text-sm font-semibold text-sky-700 ring-1 ring-slate-300">Change batch</button>
          </div>
          : list.length > 0 && <>
            <div className="flex gap-2">
              <input ref={box} className={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search batch"
                onKeyDown={(e) => { if (e.key !== 'Enter' || !q.trim()) return; e.preventDefault(); const h = contFind(list, q); if (h) pick(h.id); }}
                placeholder="PE23, MAY02, P1084, CH_1066…" autoComplete="off" />
              <button type="button" aria-pressed={scan} onClick={() => { setScan(!scan); setScanMsg(null); }}
                className={`h-12 shrink-0 rounded-xl px-3 text-sm font-semibold ring-1 ${scan ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300'}`}>Scan QR</button>
            </div>
            {scan && <Scanner onNoCamera={() => { setScan(false); setScanMsg('Ready for the barcode gun'); box.current?.focus(); }}
              onCode={(c, raw) => { const h = contFind(list, labelBatch(raw) ? raw : c); if (h) pick(h.id); else { setQ(c); setScanMsg(`${c}: no single batch found, pick it below.`); } return { ok: !!h }; }} />}
            {scanMsg && <p role="status" className={`text-sm ${scanMsg.startsWith('Ready') ? 'text-slate-700' : 'text-amber-800'}`}>{scanMsg}</p>}
            <ul className="max-h-[50dvh] space-y-2 overflow-y-auto overscroll-contain" aria-label="Batches to continue">
              {hits.map((x) => <li key={x.id}><button type="button" onClick={() => pick(x.id)}
                className="press w-full rounded-xl bg-white p-3 text-left ring-1 ring-slate-200 hover:ring-sky-300">{card(x)}</button></li>)}
              {!hits.length && <li className="p-2 text-sm text-slate-500">No batch matches “{q}”.</li>}
            </ul></>}
        {!b && hidden && whyNotContinue(hidden) && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><PeCode no={hidden.batch_no} hint={batchHint(hidden)} />: {whyNotContinue(hidden)}</p>}
        {!list.length && <p className="text-sm text-slate-500">No batch is back in the lab after a cycle.</p>}
        {b && <>
          {/* the plotting photo leads the layout (owner 27-12-2026) */}
          <PhotoInput label="Plotting photo" kind="plotting" value={photos} onChange={setPhotos} required />
          {g && <HolderGrid D={g.D} known={g.known} size={g.size} label="Holder as plotted" className="mx-auto w-full max-w-[420px]" cells={g.cells.map((c) => ({ row: c.row, col: c.col, x: c.x, y: c.y, no: c.cell_no,
            main: Number(hs[String(c.cell_no)]) > 0 ? Number(hs[String(c.cell_no)]).toFixed(2) : null, look: c.piece_type === 'seed' ? 'seed' as const : 'block' as const, aria: `Piece ${c.cell_no}` }))} />}
          <label className="block text-sm font-medium">Total weight (ct)
            <input className={input} {...nk} value={weight} onChange={(e) => setWeight(e.target.value)} aria-label="Total weight (ct)" /></label>
          <div>
            <p className="text-sm font-medium">Height per piece (mm) · {active.length} of {cells.length} go in</p>
            {!loose && <p role="note" className="mt-1 rounded-xl bg-slate-500/10 px-3 py-2 text-sm text-slate-700">The pieces are joined in one chocolate, so none can be held. To hold a piece, separate the chocolate at the laser first.</p>}
            <HeightsPaste className="mt-2" cellNos={active.map((c) => c.cell_no)} onFill={(h) => setHs((x) => ({ ...x, ...h }))} />
            <ul className="mt-2 space-y-2">
              {cells.map((c) => { const held = hold[c.cell_no] != null; return (
                <li key={c.cell_no}><div className="flex items-center gap-2">
                  <span className="w-28 shrink-0 text-sm"><b>#{c.cell_no}</b> <PeCode no={c.piece_no} className="text-xs" /></span>
                  {held ? <input className={input} placeholder="Reason for holding" value={holdParts(hold[c.cell_no]).why} aria-label={`Hold reason piece ${c.cell_no}`}
                      onChange={(e) => { const t = holdParts(hold[c.cell_no]).tag; setHold({ ...hold, [c.cell_no]: t ? `${t} · ${e.target.value}` : e.target.value }); }} />
                    : <input className={input} {...nk} value={hs[String(c.cell_no)] ?? ''} aria-label={`Height piece ${c.cell_no} (mm)`}
                      onChange={(e) => setHs({ ...hs, [String(c.cell_no)]: e.target.value })} />}
                  {loose && <button type="button" className="h-12 shrink-0 rounded-xl px-3 text-sm font-semibold text-slate-700 ring-1 ring-slate-300"
                    onClick={() => { const n = { ...hold }; if (held) delete n[c.cell_no]; else n[c.cell_no] = ''; setHold(n); }}>{held ? 'Put back' : 'Hold'}</button>}</div>
                  {held && <div className="mt-2 space-y-2"><HoldPick value={holdParts(hold[c.cell_no]).tag} label={`Held piece ${c.cell_no} is`} onChange={(t) => setHold({ ...hold, [c.cell_no]: `${t} · ${holdParts(hold[c.cell_no]).why}` })} />
                    <Num label="Its own weight (ct)" ariaLabel={`Held piece ${c.cell_no} own weight (ct)`} unit="ct" value={own[c.cell_no] ?? ''} onChange={(v) => setOwn({ ...own, [c.cell_no]: v })} /></div>}
                </li>); })}
            </ul>
          </div>
          {mayRows && <>{!savedD && <Num label="Holder Ø" unit="mm" value={dia} onChange={setDia} />}{!b.seed_size && <Num label="Seed size" unit="mm" value={seedIn} onChange={setSeedIn} />}
            <RowsPanel cells={active.map((c) => ({ id: c.id, cell_no: c.cell_no, piece_type: c.piece_type, height: hs[String(c.cell_no)] }))} size={size} D={D} photos={photos} rows={rows} start={rowsOf(active)} onRows={setRows}
              why={active.length < cells.length ? 'Pieces are held. If the others were packed again, set their rows; left empty, every piece stays on its place.' : 'Set the rows if the pieces were packed again. Left empty, every piece stays on its place.'} /></>}
          {/* Bulk Import Images (owner 21-12-2026): 1.jpg … go on piece #1 …, saved on each piece now (piece_add_photos), like the batch page */}
          {mayPhoto && <BulkImages hint="Each photo is saved on its piece now (piece page), before the continuation."
            targets={cells.filter((c) => c.piece_id).map((c) => ({ key: String(c.cell_no), no: c.cell_no, code: c.piece_no ?? String(c.cell_no), label: c.piece_no ?? undefined,
              name: b.ident_machine && b.ident_run ? standardName('B', b.ident_machine, b.ident_run, String(c.cell_no).padStart(2, '0')) : standardName(b.batch_no ?? 'B', String(c.cell_no).padStart(2, '0')) }))}
            onImport={async (items) => {
              const site = boot?.site.code ?? 'SITE'; let n = 0;
              for (const it of items) {
                const c = cells.find((x) => String(x.cell_no) === it.target.key)!; const ref = await savePhoto(it.file, site, 'piece', it.name);
                if (!(await ensurePhotosUploaded([ref.id]))) throw new Error(`${n} saved. ${it.name} couldn't upload — check Wi-Fi and import the rest again.`);
                const { error } = await supabase().rpc('piece_add_photos', { p_type: c.piece_type, p_id: c.piece_id, p_photos: [ref] });
                if (error) throw new Error(`${n} saved. #${c.cell_no}: ${error.message.replace(/_/g, ' ')}`);
                n++;
              }
              return `${n} photo(s) saved on their pieces.`;
            }} />}
        </>}
        {err && <p className="text-sm font-medium text-red-600" role="alert">{err}</p>}
        <button type="button" onClick={save} disabled={!b} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white disabled:opacity-50">
          Save continuation · PIN</button>
      </section>
      {pinEl}
    </div>);
}
