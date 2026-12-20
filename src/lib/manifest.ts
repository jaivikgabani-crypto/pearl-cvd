// A box's physical stock list (owner 20-12-2026, 0135 box_manifest): the owner's Final Stock List for the box, one row per lot in
// Sr No. order, with the label code exactly as on the sheet. /boxlabels prints all of them (Brother 62 × 28.9 mm) with a QR that
// opens the record through /scan on any phone camera.
import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export interface ManifestRow {
  id: string; sr: number; kind: 'chocolate' | 'packet'; code: string; machine: string | null; lot: string | null;
  pcs: number | null; ct: number | null; avg_h: number | null; sd_date: string | null; size_group: string | null; tag: string | null;
  place?: string | null; note?: string | null; source: 'kodllin' | 'app' | 'sheet' | null; chocolate_id: string | null; chocolate_no: string | null; barcode: string | null;
  packet_id: string | null; packet_no: string | null; in_box: boolean | null; status: string | null;
  blocks: { seq: number; code: string; block_no: string | null }[];
}

/** the box's stock list; [] when it has none, null while loading (online only: it is a print / check list) */
export function useManifest(boxId: string | null | undefined): ManifestRow[] | null {
  const [rows, setRows] = useState<ManifestRow[] | null>(null);
  useEffect(() => {
    if (!boxId) return; let stop = false;
    void supabase().rpc('box_manifest_list', { p_box: boxId }).then(({ data, error }) => { if (!stop) setRows(error ? [] : ((data ?? []) as ManifestRow[])); });
    return () => { stop = true; };
  }, [boxId]);
  return rows;
}

/** what a label's QR opens: the /scan page with the code to look up (the label adds this site's address; a phone camera opens it directly) */
export function manifestQr(r: Pick<ManifestRow, 'kind' | 'chocolate_no' | 'packet_id' | 'packet_no'>): string {
  const c = r.kind === 'packet' && r.packet_id ? `PEARLBOX|${r.packet_id}|${r.packet_no ?? ''}` : (r.chocolate_no ?? '');
  return `/scan?c=${encodeURIComponent(c)}`;
}

const r2 = (v: number | null | undefined, d: number) => (v == null || Number.isNaN(Number(v)) ? '–' : Number(v).toFixed(d));
/** the label's text lines (kept here so they are tested) */
export function manifestLines(r: ManifestRow) {
  return {
    top: `#${r.sr} · ${r.code}`,
    lot: [r.machine, r.lot].filter(Boolean).join(' · '),
    qty: `${r.pcs ?? '–'} pcs · ${r2(r.ct, 3)} ct`,
    more: [`Avg H ${r2(r.avg_h, 2)}`, r.size_group ? r.size_group.replace('x', '×') : null].filter(Boolean).join(' · '),
    // FINAL / YELLOW as the BOX-1 sheet marks them; any other process note (SEED REMOVE, slicing, …) exactly as on the sheet
    tag: !r.tag ? null : r.tag.toUpperCase() === 'FINAL' ? 'FINAL LOT' : r.tag.toUpperCase() === 'YELLOW' ? 'YELLOW' : r.tag,
  };
}
