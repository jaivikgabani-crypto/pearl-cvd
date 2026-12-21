'use client';
import { useRef, useState } from 'react';
import BulkImages from '@/components/BulkImages';
import { usePinGate } from '@/components/SignOff';
import PhotoInput from '@/components/PhotoInput';
import { standardName } from '@/lib/bulkImages';
import { parseHeights } from '@/lib/pasteHeights';
import { ensurePhotosUploaded, type PhotoRef, savePhoto } from '@/lib/photos';
import { supabase } from '@/lib/supabase';
import { readTableFile } from '@/lib/xlsx';
import { act, type Batch, batchTitle, type Floor } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';

const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';

/** batches that can go back in as they are: a cycle done, not final, back in the lab (not at laser / polish) */
export const canContinue = (b: Batch) => b.cycles_done > 0 && !!b.last_cycle && !b.last_cycle.is_final && !b.final && (b.route?.at ?? 'lab') === 'lab';

/** Same-batch continuation (owner 19-12-2026, PR #3): the same pieces go back in after a cycle, a few may be held.
 *  Only the total weight (ct), the height of each piece (mm) and the plotting photo (compulsory) are asked. */
export default function ContinueBatch({ floor, done }: { floor: Floor; done: () => void }) {
  const { person, online, boot, can } = useSession(); const { gate, pinEl } = usePinGate();
  const list = (floor.batches ?? []).filter(canContinue);
  const [bid, setBid] = useState(''); const b = list.find((x) => x.id === bid) ?? null;
  const [id] = useState(() => uuid());   // one id: Save again after a dropped connection is the same continuation
  const [weight, setWeight] = useState(''); const [hs, setHs] = useState<Record<string, string>>({});
  const [hold, setHold] = useState<Record<number, string>>({}); const [photos, setPhotos] = useState<PhotoRef[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [paste, setPaste] = useState(''); const [pasteMsg, setPasteMsg] = useState<string | null>(null); const file = useRef<HTMLInputElement>(null);
  const pick = (x: string) => {
    const nb = list.find((y) => y.id === x) ?? null; setBid(x); setHold({}); setErr(null);
    setWeight(nb?.weight_now != null ? String(nb.weight_now) : '');
    const prev = nb?.now_heights ?? nb?.last_cycle?.final_heights ?? {};
    setHs(Object.fromEntries((nb?.cells ?? []).map((c) => [String(c.cell_no), prev[String(c.cell_no)] != null ? String(prev[String(c.cell_no)]) : ''])));
  };
  const cells = b?.cells ?? []; const active = cells.filter((c) => hold[c.cell_no] == null);
  // heights-only paste / upload (owner 21-12-2026): fills the pieces going in; plain heights go in piece order, "1 4.47" pairs by piece number
  const fill = (rows: string[][] | string) => {
    const r = parseHeights(rows, active.map((c) => c.cell_no));
    const n = Object.keys(r.heights).length;
    if (!n) return setPasteMsg(r.mode === 'none' ? 'No heights found in what you pasted.' : `No height filled${r.bad.length ? ` · not a height: ${r.bad.join(', ')}` : ''}.`);
    setHs((h) => ({ ...h, ...r.heights })); setPaste('');
    setPasteMsg([`${n} of ${active.length} heights filled${r.mode === 'order' ? ' in piece order' : ' by piece number'}. Check them below.`,
      r.bad.length ? `Not a height (skipped): ${r.bad.join(', ')}.` : '', r.unknown.length ? `No such piece going in: #${r.unknown.join(', #')}.` : '',
      r.extra ? `${r.extra} extra value(s) ignored.` : ''].filter(Boolean).join(' '));
  };
  const mayPhoto = online && can('stock.purchase') && cells.some((c) => c.piece_id);   // piece_add_photos needs stock.purchase (same as the batch page)
  const save = () => {
    setErr(null);
    if (!b) return setErr('Pick the batch.');
    if (!(Number(weight) > 0)) return setErr('Enter the total weight (ct) of the pieces going in.');
    if (!active.length) return setErr('Every piece is held: nothing goes back in.');
    const miss = active.filter((c) => !(Number(hs[String(c.cell_no)]) > 0));
    if (miss.length) return setErr(`Enter the height of piece ${miss.map((c) => c.cell_no).join(', ')}.`);
    if (!photos.length) return setErr('Take the plotting photo.');
    gate(`Continue ${batchTitle(b)}`, async () => {
      await act('batch.continue', { id, batch_id: b.id, total_weight: Number(weight),
        heights: Object.fromEntries(active.map((c) => [String(c.cell_no), Number(hs[String(c.cell_no)])])),
        hold: Object.entries(hold).map(([n, r]) => ({ cell_no: Number(n), reason: r.trim() || null })), photos }, person!.id);
      done();
    });
  };
  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <label className="block text-sm font-medium">Batch (after its last cycle)
          <select className={input} value={bid} onChange={(e) => pick(e.target.value)}>
            <option value="">Pick the batch…</option>
            {list.map((x) => <option key={x.id} value={x.id}>{batchTitle(x)} · after cycle {x.last_cycle?.cycle_no} · {x.cells.length} pcs</option>)}
          </select></label>
        {!list.length && <p className="text-sm text-slate-500">No batch is back in the lab after a cycle.</p>}
        {b && <>
          <label className="block text-sm font-medium">Total weight (ct)
            <input className={input} inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} aria-label="Total weight (ct)" /></label>
          <div>
            <p className="text-sm font-medium">Height per piece (mm) · {active.length} of {cells.length} go in</p>
            <details className="mt-2 rounded-xl ring-1 ring-slate-200">
              <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium text-slate-700">Paste or upload heights</summary>
              <div className="space-y-2 px-3 pb-3">
                <p className="text-xs text-slate-500">One height per line in piece order (held pieces skipped), or piece and height per line (&quot;1 4.47&quot;). CSV / Excel works too.</p>
                <textarea className="min-h-24 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm" value={paste} onChange={(e) => setPaste(e.target.value)}
                  aria-label="Paste heights" placeholder={'4.47\n4.50\n…'} />
                <div className="flex gap-2">
                  <button type="button" disabled={!paste.trim()} onClick={() => fill(paste)} className="h-11 flex-1 rounded-xl bg-slate-900 px-4 font-medium text-white disabled:opacity-50">Fill heights</button>
                  <button type="button" onClick={() => file.current?.click()} className="h-11 flex-1 rounded-xl border border-slate-300 bg-white px-4 font-medium">Upload CSV / Excel</button>
                  <input ref={file} type="file" hidden aria-label="Heights file" accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) readTableFile(f).then(fill, (x) => setPasteMsg(`Could not read ${f.name}: ${x instanceof Error ? x.message : String(x)}`)); }} />
                </div>
                {pasteMsg && <p role="status" className="text-sm text-slate-700">{pasteMsg}</p>}
              </div>
            </details>
            <ul className="mt-2 space-y-2">
              {cells.map((c) => { const held = hold[c.cell_no] != null; return (
                <li key={c.cell_no} className="flex items-center gap-2">
                  <span className="w-20 shrink-0 text-sm"><b>#{c.cell_no}</b> <span className="text-slate-500">{c.piece_no}</span></span>
                  {held ? <input className={input} placeholder="Reason for holding" value={hold[c.cell_no]} aria-label={`Hold reason piece ${c.cell_no}`}
                      onChange={(e) => setHold({ ...hold, [c.cell_no]: e.target.value })} />
                    : <input className={input} inputMode="decimal" value={hs[String(c.cell_no)] ?? ''} aria-label={`Height piece ${c.cell_no} (mm)`}
                      onChange={(e) => setHs({ ...hs, [String(c.cell_no)]: e.target.value })} />}
                  <button type="button" className="h-12 shrink-0 rounded-xl px-3 text-sm font-semibold text-slate-700 ring-1 ring-slate-300"
                    onClick={() => { const n = { ...hold }; if (held) delete n[c.cell_no]; else n[c.cell_no] = ''; setHold(n); }}>{held ? 'Put back' : 'Hold'}</button>
                </li>); })}
            </ul>
          </div>
          <PhotoInput label="Plotting photo" kind="plotting" value={photos} onChange={setPhotos} required />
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
