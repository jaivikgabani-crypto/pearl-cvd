'use client';
import { useEffect, useState } from 'react';
import Qr, { LABEL_QUIET_MM } from '@/components/Qr';
import FitColumn from '@/components/labels/FitColumn';
import { LotLabel } from '@/components/labels/LotLabel';
import { pieceLot } from '@/lib/lotLabel';
import { type Facts, weightNow } from '@/lib/pieceFacts';
import { labelInfo } from '@/lib/holdTags';
import { dimsText, type LabelItem, qrPayload, readLabels } from '@/lib/labels';
import { supabase } from '@/lib/supabase';
import { packetTag } from '@/lib/packets';
import { printDoc } from '@/lib/print';
import { batchCode, originMachine, pairLines } from '@/lib/peCode';
import { loadPeNames, usePeNames } from '@/lib/peNames';
import { useRans } from '@/lib/runNames';

type Size = 'brother' | 'thermal' | 'a4';

export default function Labels() {
  const [items, setItems] = useState<LabelItem[]>([]); const [size, setSize] = useState<Size>('brother');   // owner 19-12-2026: the Brother 62 × 28.9 mm roll is the default
  const [msg, setMsg] = useState(''); const name = usePeNames(items.map((i) => i.no));   // the Pearl Exim codes (owner 23-12-2026)
  const [named, setNamed] = useState(false);   // Print waits for them (4 s at most, at once offline)
  const ran = useRans(items.map((i) => i.no));
  // OK / REJECT of every queued label is asked first (PR 5B): no answer = an explicit failure and no Print, never a label without its word
  const [queued, setQueued] = useState<LabelItem[] | null>(null); const [check, setCheck] = useState<'wait' | 'ok' | 'failed'>('wait'); const [again, setAgain] = useState(0);
  const [missing, setMissing] = useState<string[]>([]);
  const [unfit, setUnfit] = useState<number[]>([]);
  const fitted = (i: number) => (ok: boolean) => setUnfit((u) => (ok === !u.includes(i) ? u : ok ? u.filter((x) => x !== i) : [...u, i]));
  useEffect(() => {
    if (!queued) return; let live = true;
    const keys = [...new Set(queued.flatMap((i) => [i.no, i.barcode ?? ''].filter(Boolean)))];
    labelInfo(keys).then(({ info, held }) => {
      if (!live) return;
      setItems(queued.map((i) => { const x = info[i.no] ?? (i.barcode ? info[i.barcode] : undefined); const tag = x?.hold ?? held[i.no] ?? i.tag;
        return { ...i, machine: i.machine ?? x?.machine, run: i.run ?? x?.run, tag }; }));
      setCheck('ok');
    }, () => { if (live) setCheck('failed'); });
    return () => { live = false; };
  }, [queued, again]);
  // a piece with no weight of its own shows the last polished one, else the first (0216)
  const [fell, setFell] = useState<Record<string, number>>({});
  useEffect(() => {
    const bare = items.filter((i) => !(Number(i.weight) > 0) && !(i.no in fell) && /^[BS]/i.test(i.no)); if (!bare.length) return;
    let live = true;
    void (async () => {
      const sb = supabase(); const found: Record<string, number> = {};
      for (const [type, table, col] of [['block', 'blocks', 'block_no'], ['seed', 'seeds', 'seed_no']] as const) {
        const nos = bare.filter((i) => (type === 'seed') === /^S/i.test(i.no)).map((i) => i.no); if (!nos.length) continue;
        const { data } = await sb.from(table).select(`id, ${col}`).in(col, nos);
        await Promise.all(((data ?? []) as unknown as Record<string, string>[]).map(async (r) => {
          const { data: f } = await sb.rpc('piece_facts', { p_type: type, p_id: r.id }); const w = f ? weightNow(f as Facts) : null; if (w) found[r[col]] = w.ct;
        }));
      }
      if (live && Object.keys(found).length) setFell((x) => ({ ...x, ...found }));
    })();
    return () => { live = false; };
  }, [items]);   // eslint-disable-line react-hooks/exhaustive-deps -- asked once per list
  useEffect(() => {
    // machine number on every label, block / seed / chocolate, as a badge by the number (owner 09-12-2026)
    const put = (list: LabelItem[]) => {
      setItems(list);
      if (!list.length) return;
      setQueued(list);
      void Promise.race([loadPeNames(list.map((i) => i.no)), new Promise((r) => setTimeout(r, 4000))]).finally(() => setNamed(true));
    };
    // /labels?pkt=<packet id> prints the label of every block in that packet, each with the packet number (owner 15-12-2026)
    const pk = new URLSearchParams(location.search).get('pkt');
    if (pk) {
      setMsg('Loading…');
      void (async () => {
        const sb = supabase();
        const [{ data: box }, { data: blocks, error }, { data: seeds, error: seedErr }] = await Promise.all([sb.from('storage_boxes').select('box_no, name').eq('id', pk).maybeSingle(),
          sb.from('blocks').select('block_no, barcode, short_code, weight, length, width, height, color:colors(code)').eq('box_id', pk).is('deleted_at', null).order('block_no'),
          // seeds kept in the packet with its blocks (0163, owner 24-12-2026)
          sb.from('seeds').select('seed_no, barcode, short_code, weight, length, width, height, color:colors(code)').eq('box_id', pk).is('deleted_at', null).order('short_code')]);
        if (error) { setMsg('Could not load the packet. Check the internet and open this page again.'); return; }
        if (!box) { setMsg('This packet is not on the server yet: it is made when the phone that received the pieces syncs. Open this page again in a minute.'); return; }
        const bl = [...(blocks ?? []).map((b) => ({ ...b, no: b.block_no })), ...(seeds ?? []).map((x) => ({ ...x, no: x.seed_no }))]; const tag = packetTag(box.name);
        // the blocks still print when only the seeds fail to load, and the page says so
        setMsg(seedErr ? 'Could not load the seeds of this packet: only its blocks are shown. Open this page again.' : bl.length ? '' : `${box.box_no} has no pieces in it.`);
        put(bl.map((b) => ({ no: b.no, barcode: b.barcode, code: b.short_code, weight: b.weight, line2: b.weight != null ? `${Number(b.weight)} ct` : '',
          color: (b.color as unknown as { code: string } | null)?.code ?? null, length: b.length, width: b.width, height: b.height, packet: box.box_no, tag })));
      })();
      return;
    }
    // /labels?choc=CH_1,CH_2,… prints those chocolates in one go (owner 09-12-2026: all old-stock labels at once).
    // Every chocolate label (from here, Stock or the piece page) is filled from the server: pieces, colour, run name.
    const want = (new URLSearchParams(location.search).get('choc') ?? '').split(/[\s,]+/).map((x) => x.trim().toUpperCase()).filter(Boolean)
      .map((x) => (/^C\d+$/.test(x) ? `CH_${x.slice(1)}` : x));
    const given = want.length ? [] : readLabels();
    const chocs = want.length ? want : given.filter((i) => /^CH_\d+$/.test(i.no)).map((i) => i.no);
    if (!chocs.length) { put(given); return; }
    setItems(given); setMsg(want.length ? 'Loading…' : '');
    void supabase().from('chocolates').select('chocolate_no, barcode, short_code, weight, current_weight, total_pieces, length, width, height, color:colors(code), cycle:cycles!chocolates_cycle_fk(run_no)')
      .in('chocolate_no', chocs).then(({ data, error }) => {
        if (error) { if (want.length) setMsg('Could not load the chocolates. Check the internet and open this page again.'); return; }
        const by = new Map((data ?? []).map((c) => [c.chocolate_no as string, c]));
        const fill = (no: string, base?: LabelItem): LabelItem[] => { const c = by.get(no); if (!c) return base ? [base] : []; const w = c.weight ?? c.current_weight;
          return [{ ...base, no, barcode: c.barcode, code: c.short_code, weight: w, pcs: c.total_pieces, color: (c.color as unknown as { code: string } | null)?.code ?? null,
            run: (c.cycle as unknown as { run_no: string | null } | null)?.run_no ?? null, line2: w != null ? `${Number(w)} ct` : '', length: c.length, width: c.width, height: c.height }]; };
        if (want.length) { put(want.flatMap((no) => fill(no))); setMissing(want.filter((no) => !by.has(no))); setMsg(''); }
        else put(given.flatMap((i) => (/^CH_\d+$/.test(i.no) ? fill(i.no, i) : [i])));
      });
  }, []);
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-6 pt-4">
      <style>{`@media print {
        header, nav, .no-print { display: none !important }
        .label, .label * { print-color-adjust: exact; -webkit-print-color-adjust: exact }
        html, body { margin: 0 !important; padding: 0 !important; height: auto !important; background: #fff !important }
        .min-h-dvh { min-height: 0 !important } main { padding: 0 !important; margin: 0 !important }
        .label { border: none !important; border-radius: 0 !important; margin: 0 !important; box-shadow: none !important; color: #000 !important } .label:not([data-lot]) { background: #fff !important }
        .label .ink { background: #000 !important; color: #fff !important }
        ${size === 'brother'
          ? '@page { size: 62mm 28.9mm; margin: 0 } .sheet { display: block !important } .label { width: 62mm !important; height: 28.5mm !important; overflow: hidden !important; break-inside: avoid; page-break-inside: avoid; break-after: page; page-break-after: always } .label:last-child { break-after: auto; page-break-after: auto }'
          : size === 'thermal'
          ? '@page { size: 50mm 30mm; margin: 0 } .sheet { display: block !important } .label { width: 50mm !important; height: 29mm !important; overflow: hidden !important; break-inside: avoid; page-break-inside: avoid; break-after: page; page-break-after: always } .label:last-child { break-after: auto; page-break-after: auto }'
          : '@page { size: A4; margin: 8mm } .sheet { display: grid !important; grid-template-columns: repeat(3, 50mm) !important; gap: 2mm !important } .label { outline: 0.2mm dashed #999 }'}
      }`}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold tracking-tight">Labels <span className="text-slate-500">{items.length}</span></h1>
        <select className="h-12 rounded-xl border border-slate-300 px-3" value={size} onChange={(e) => { setUnfit([]); setSize(e.target.value as Size); }} aria-label="Label size">
          <option value="brother">Brother 62 × 28.9 mm</option><option value="thermal">Thermal 50 × 30 mm</option><option value="a4">A4 sheet, 3 across</option></select>
        <span className="hidden text-xs text-slate-500 sm:inline">Print dialog: paper {size === 'brother' ? '62 × 28.9' : '50 × 30'} mm · margins None · scale 100%</span>
        <button onClick={() => void printDoc(size === 'brother' ? { name: `Labels ${items.length}`, w: 62, h: 28.9, pages: '.label:not(.no-print)' } : size === 'thermal' ? { name: `Labels ${items.length}`, w: 50, h: 30, pages: '.label:not(.no-print)' } : { name: `Labels ${items.length}`, w: 210, h: 297, margin: 8, pages: '.sheet' })} disabled={!items.length || !named || check !== 'ok' || unfit.length >= items.length} className="h-12 rounded-xl btn-liquid px-5 font-semibold disabled:opacity-40">Print</button>
      </div>
      {msg && <p className="no-print mb-3 text-sm text-amber-800" role="status">{msg}</p>}
      {missing.length > 0 && <p role="alert" className="no-print mb-3 rounded-xl bg-red-50 p-3 text-sm font-medium text-red-800">Not found, so not printed: {missing.join(', ')}</p>}
      {check === 'failed' && <div role="alert" className="no-print mb-3 rounded-xl bg-red-50 p-3 text-sm font-medium text-red-800">
        <p>OK / REJECT could not be checked, so nothing is printed. Check the internet.</p>
        <button type="button" onClick={() => { setCheck('wait'); setAgain((n) => n + 1); }} className="mt-2 min-h-11 rounded-xl border border-red-300 px-4 font-semibold">Try again</button></div>}
      {check === 'wait' && items.length > 0 && <p className="no-print mb-3 text-sm text-slate-600" role="status">Checking OK / REJECT…</p>}
      {unfit.length > 0 && <p role="alert" className="no-print mb-3 rounded-xl bg-red-50 p-3 text-sm font-medium text-red-800">Too much to fit on the label, not printed: {unfit.map((i) => items[i] && name(items[i].no).code).join(', ')}</p>}
      {!items.length && !msg && <p className="text-slate-600">Nothing selected. Choose pieces in Stock or after a purchase.</p>}
      <div className={`sheet ${size === 'brother' ? 'flex flex-wrap justify-center gap-3' : 'grid grid-cols-2 gap-3 sm:grid-cols-3'}`}>
        {items.map((it, i) => { const t = !!(it.run || it.machine || it.pcs != null || it.packet || it.tag); const bro = size === 'brother'; const pe = name(it.no, { machine: it.machine, run: it.run, size: it.length }); const long = pe.code.length > 14; const two = pairLines(pe.code); const r = ran({ no: it.no, machine: it.machine, run: it.run }); const loose = !r && !(it.run || it.machine); const cycle = r?.cycle && !/\bC\d/.test(pe.code) ? r.cycle : null; const words = two ? [`${/^[A-Z]+ · /.exec(pe.code)?.[0] ?? ''}${two.machines}`, two.run] : pe.code.split(' · ');
          if (bro) {
            const lot = pieceLot({ ...it, weight: Number(it.weight) > 0 ? it.weight : fell[it.no] }, pe.serial ? pe.code : it.code ?? pe.code, cycle);
            // the number it is saved under (and that the QR holds) stays small, as on the packet label
            return <LotLabel key={i} one kind={lot.kind} qr={qrPayload(it)} caption={it.code ?? it.no} run={lot.run} own={it.code && /^[SB]\d/.test(it.code) ? it.code : it.no} stats={lot.stats} lead={lot.lead} spec={loose ? ['Loose stock', lot.spec].filter(Boolean).join(' · ') : lot.spec} />;
          }
          return (
          <div key={i} data-unfit={unfit.includes(i) || undefined} className={`label flex ${unfit.includes(i) ? 'no-print ring-2 ring-red-600' : ''} ${bro ? 'h-[28.9mm] w-[62mm] gap-[2mm] px-[2mm]' : 'h-[30mm] w-[50mm] gap-[1.5mm] px-[1.5mm]'} items-center overflow-hidden rounded border border-slate-300 bg-white`}>
            <Qr value={qrPayload(it)} mm={bro ? 24 : 26} quiet={LABEL_QUIET_MM} />
            <FitColumn onFit={fitted(i)}>
              <div className={`${t ? 'mb-[0.5mm]' : 'mb-[1.2mm]'} flex items-center gap-[0.8mm]`}>
                <img src="/logo-mark-print.svg" alt="" width={673} height={867} className={`${t ? 'h-[3.4mm]' : 'h-[4.5mm]'} w-auto`} />
                <span className="text-[6.5pt] font-bold leading-none tracking-[0.06em]">PEARL EXIM</span>
                {it.tag && <span data-tag className="ink ml-auto rounded-[0.6mm] bg-black px-[0.8mm] py-[0.3mm] text-[8pt] font-black leading-none text-white [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">{it.tag}</span>}
              </div>
              {/* the code leads; the DB number it is saved under (and that the QR holds) stays small under it */}
              <div className={`${pe.code.length > 24 ? 'text-[7pt]' : long ? (bro ? 'text-[10pt]' : 'text-[8pt]') : !bro ? 'text-[10pt]' : t ? 'text-[11pt]' : 'text-[12pt]'} font-black leading-[1.05] [overflow-wrap:anywhere] [text-wrap:balance]`} aria-label="Code">{pe.serial ? words.map((x, k) => <span key={k} className={two ? 'block' : ''}>{k > 0 && ' '}<span className={bro ? 'whitespace-nowrap' : ''}>{x}{!two && k < words.length - 1 && ' ·'}</span></span>) : it.code ?? pe.code}</div>
              {/* the cycle beside the number; bought stock that never ran says "Loose stock" */}
              {(pe.serial || loose) && <div className="mt-[0.3mm] text-[7pt] font-bold leading-none" aria-label="Number">{loose && 'Loose stock · '}{it.code && /^[SB]\d/.test(it.code) ? it.code : pe.serial ?? it.no}{cycle != null && ` · C${cycle}`}</div>}
              <div className={`${t ? 'mt-[0.4mm] text-[9.5pt] leading-none' : 'mt-[1mm] text-[10pt]'} font-bold`}>{it.weight != null && it.weight !== '' ? `${Number(it.weight).toFixed(2)} ct` : it.line2}</div>
              {(() => { // chocolate: pieces and colour (not white) on the label (owner 09-12-2026), then the height
                const extra = [it.packet ?? null, it.pcs != null ? `${it.pcs} pcs` : null, it.color && it.color.toUpperCase() !== 'WHITE' ? it.color.toUpperCase() : null].filter(Boolean) as string[];
                // one name for the batch: machine · run, in one black block (owner 10-12-2026; was machine badge + run text, 09-12-2026)
                // only when the code does not say it already (a purchased seed that has grown)
                const name = pe.serial && !/^S\d/.test(pe.code) ? '' : batchCode(originMachine(it.machine, it.run), it.run);
                const dims = it.length == null && it.width == null ? (it.height != null ? `H ${Number(it.height).toFixed(2)} mm` : null) : dimsText(it) && `${dimsText(it)} mm`;
                return <>{name && <div className="mt-[0.6mm] leading-none"><span aria-label={`Batch ${name}`} className="ink inline-block max-w-full rounded-[0.6mm] bg-black px-[0.8mm] py-[0.4mm] text-[8pt] font-black leading-[1.1] text-white [overflow-wrap:anywhere] [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">{name.replace(/\//g, '/\u200b')}</span></div>}{extra.length > 0 && <div className="mt-[0.3mm] flex flex-wrap gap-x-[1.2mm] gap-y-[0.3mm] text-[8pt] font-bold leading-none">{extra.map((x) => <span key={x} className="whitespace-nowrap">{x}</span>)}</div>}{dims && <div className="mt-[0.3mm] text-[7pt]">{dims}</div>}</>; })()}
            </FitColumn>
          </div>); })}
      </div>
    </main>
  );
}
