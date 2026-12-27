'use client';
// Heights-only paste / upload (owner 21-12-2026): Continue same batch and Laser → Receive → Separate. Plain heights fill the pieces in
// order (held pieces skipped), "1 4.47" pairs fill by piece number; a CSV / Excel works too. The caller checks the values as usual.
import { useRef, useState } from 'react';
import { parseHeights } from '@/lib/pasteHeights';
import { readTableFile } from '@/lib/xlsx';

export default function HeightsPaste({ cellNos, onFill, um, className = '' }: { /** the boxes are in µm: mm or µm may be pasted */ um?: boolean; cellNos: number[]; onFill: (h: Record<string, string>) => void; className?: string }) {
  const [paste, setPaste] = useState(''); const [msg, setMsg] = useState<string | null>(null); const file = useRef<HTMLInputElement>(null);
  const fill = (rows: string[][] | string) => {
    const r = parseHeights(rows, cellNos, um);
    const n = Object.keys(r.heights).length;
    if (!n) return setMsg(r.mode === 'none' ? 'No heights found in what you pasted.' : `No height filled${r.bad.length ? ` · not a height: ${r.bad.join(', ')}` : ''}.`);
    onFill(r.heights); setPaste('');
    setMsg([`${n} of ${cellNos.length} heights filled${r.mode === 'order' ? ' in piece order' : ' by piece number'}. Check them below.`,
      r.bad.length ? `Not a height (skipped): ${r.bad.join(', ')}.` : '', r.unknown.length ? `No such piece here: #${r.unknown.join(', #')}.` : '',
      r.extra ? `${r.extra} extra value(s) ignored.` : ''].filter(Boolean).join(' '));
  };
  return (
    <details className={`rounded-xl ring-1 ring-slate-200 ${className}`}>
      <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium text-slate-700">Paste or upload heights</summary>
      <div className="space-y-2 px-3 pb-3">
        <p className="text-xs text-slate-500">One height per line in piece order (held pieces skipped), or piece and height per line (&quot;1 {um ? 4470 : 4.47}&quot;). CSV / Excel works too.</p>
        <textarea className="min-h-24 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm" value={paste} onChange={(e) => setPaste(e.target.value)}
          aria-label="Paste heights" placeholder={um ? '4470\n4500\n…' : '4.47\n4.50\n…'} />
        <div className="flex gap-2">
          <button type="button" disabled={!paste.trim()} onClick={() => fill(paste)} className="h-11 flex-1 rounded-xl bg-slate-900 px-4 font-medium text-white disabled:opacity-50">Fill heights</button>
          <button type="button" onClick={() => file.current?.click()} className="h-11 flex-1 rounded-xl border border-slate-300 bg-white px-4 font-medium">Upload CSV / Excel</button>
          <input ref={file} type="file" hidden aria-label="Heights file" accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) readTableFile(f).then(fill, (x) => setMsg(`Could not read ${f.name}: ${x instanceof Error ? x.message : String(x)}`)); }} />
        </div>
        {msg && <p role="status" className="text-sm text-slate-700">{msg}</p>}
      </div>
    </details>);
}
