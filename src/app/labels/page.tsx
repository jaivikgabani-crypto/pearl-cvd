'use client';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { dimsText, type LabelItem, qrPayload, readLabels } from '@/lib/labels';
import { supabase } from '@/lib/supabase';
import { printDoc } from '@/lib/print';

/** QR with the piece details — 26 mm, error correction M (~0.7 mm per module): phones and 2D guns read it fast, at any angle. */
function QR({ value }: { value: string }) {
  const [svg, setSvg] = useState('');
  useEffect(() => { void QRCode.toString(value, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 }).then(setSvg); }, [value]);
  return <div className="h-[26mm] w-[26mm] shrink-0 [&_svg]:h-full [&_svg]:w-full" style={{ shapeRendering: 'crispEdges' }} aria-label={`QR ${value}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

export default function Labels() {
  const [items, setItems] = useState<LabelItem[]>([]); const [size, setSize] = useState<'thermal' | 'a4'>('thermal');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    // machine number on every label, block / seed / chocolate, as a badge by the number (owner 09-12-2026)
    const put = (list: LabelItem[]) => {
      setItems(list);
      const keys = [...new Set(list.flatMap((i) => [i.no, i.barcode ?? ''].filter(Boolean)))];
      if (!keys.length) return;
      void supabase().rpc('piece_label_info', { p_keys: keys }).then(({ data }) => {
        const info = (data ?? {}) as Record<string, { machine: string | null; run: string | null }>;
        setItems(list.map((i) => { const x = info[i.no] ?? (i.barcode ? info[i.barcode] : undefined); return x ? { ...i, machine: i.machine ?? x.machine, run: i.run ?? x.run } : i; }));
      });
    };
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
        if (want.length) { put(want.flatMap((no) => fill(no))); const miss = want.filter((no) => !by.has(no)); setMsg(miss.length ? `Not found: ${miss.join(', ')}` : ''); }
        else put(given.flatMap((i) => (/^CH_\d+$/.test(i.no) ? fill(i.no, i) : [i])));
      });
  }, []);
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-6 pt-4">
      <style>{`@media print {
        header, nav, .no-print { display: none !important }
        html, body { margin: 0 !important; padding: 0 !important; height: auto !important; background: #fff !important }
        .min-h-dvh { min-height: 0 !important } main { padding: 0 !important; margin: 0 !important }
        .label { border: none !important; border-radius: 0 !important; margin: 0 !important; box-shadow: none !important }
        ${size === 'thermal'
          ? '@page { size: 50mm 30mm; margin: 0 } .sheet { display: block !important } .label { width: 50mm !important; height: 29mm !important; overflow: hidden !important; break-inside: avoid; page-break-inside: avoid; break-after: page; page-break-after: always } .label:last-child { break-after: auto; page-break-after: auto }'
          : '@page { size: A4; margin: 8mm } .sheet { display: grid !important; grid-template-columns: repeat(3, 50mm) !important; gap: 2mm !important } .label { outline: 0.2mm dashed #999 }'}
      }`}</style>
      <div className="no-print mb-4 flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-bold tracking-tight">Labels <span className="text-slate-400">{items.length}</span></h1>
        <select className="h-12 rounded-xl border border-slate-300 px-3" value={size} onChange={(e) => setSize(e.target.value as 'thermal' | 'a4')}>
          <option value="thermal">Thermal 50 × 30 mm</option><option value="a4">A4 sheet, 3 across</option></select>
        <span className="hidden text-xs text-slate-500 sm:inline">Print dialog: paper 50 × 30 mm · margins None · scale 100%</span>
        <button onClick={() => void printDoc(size === 'thermal' ? { name: `Labels ${items.length}`, w: 50, h: 30, pages: '.label' } : { name: `Labels ${items.length}`, w: 210, h: 297, margin: 8, pages: '.sheet' })} disabled={!items.length} className="h-12 rounded-xl bg-slate-900 px-5 font-semibold text-white disabled:opacity-40">Print</button>
      </div>
      {msg && <p className="no-print mb-3 text-sm text-amber-800" role="status">{msg}</p>}
      {!items.length && !msg && <p className="text-slate-600">Nothing selected. Choose pieces in Stock or after a purchase.</p>}
      <div className="sheet grid grid-cols-2 gap-3 sm:grid-cols-3">
        {items.map((it, i) => { const t = !!(it.run || it.machine || it.pcs != null); return (
          <div key={i} className="label flex h-[30mm] w-[50mm] items-center gap-[1.5mm] overflow-hidden rounded border border-slate-300 bg-white px-[1.5mm]">
            <QR value={qrPayload(it)} />
            <div className="min-w-0 flex-1 leading-tight">
              <div className={`${t ? 'mb-[0.5mm]' : 'mb-[1.2mm]'} flex items-center gap-[0.8mm]`}>
                <img src="/logo-mark-print.svg" alt="" width={673} height={867} className={`${t ? 'h-[3.4mm]' : 'h-[4.5mm]'} w-auto`} />
                <span className="text-[6.5pt] font-bold leading-none tracking-[0.06em]">PEARL EXIM</span>
              </div>
              <div className={`${t ? 'text-[11pt]' : 'text-[12pt]'} font-black leading-none`}>{it.code ?? ''}</div>
              <div className={`${t ? 'mt-[0.4mm] text-[9.5pt] leading-none' : 'mt-[1mm] text-[10pt]'} font-bold`}>{it.weight != null && it.weight !== '' ? `${Number(it.weight).toFixed(2)} ct` : it.line2}</div>
              {(() => { // chocolate: pieces and colour (not white) on the label (owner 09-12-2026), then the height
                const extra = [it.pcs != null ? `${it.pcs} pcs` : null, it.color && it.color.toUpperCase() !== 'WHITE' ? it.color.toUpperCase() : null].filter(Boolean) as string[];
                // machine sits as its own badge by the number, not inside the run name (owner 09-12-2026)
                const run = it.machine && it.run ? it.run.replace(new RegExp(`^${it.machine}\\s*[/·-]\\s*`, 'i'), '') : it.run;
                const dims = it.length == null && it.width == null ? (it.height != null ? `H ${Number(it.height).toFixed(2)} mm` : null) : dimsText(it) && `${dimsText(it)} mm`;
                return <>{it.machine && <div className="mt-[0.6mm] text-[8.5pt] leading-none"><span aria-label={`Machine ${it.machine}`} className="inline-block rounded-[0.6mm] bg-black px-[0.8mm] py-[0.3mm] text-[8.5pt] font-black leading-none text-white [print-color-adjust:exact] [-webkit-print-color-adjust:exact]">{it.machine}</span></div>}{run && <div className="mt-[0.3mm] line-clamp-2 break-words text-[6.5pt] font-semibold leading-[1.15]">{run.replace(/\//g, '/\u200b')}</div>}{extra.length > 0 && <div className="mt-[0.3mm] flex flex-wrap gap-x-[1.2mm] gap-y-[0.3mm] text-[8pt] font-bold leading-none">{extra.map((x) => <span key={x} className="whitespace-nowrap">{x}</span>)}</div>}{dims && <div className="mt-[0.3mm] text-[7pt]">{dims}</div>}</>; })()}
            </div>
          </div>); })}
      </div>
    </main>
  );
}
