'use client';
// Bulk Import Images (owner 20-12-2026): pick many photos (JPG / PNG / HEIC / WEBP) or a .zip, match them to the pieces by number
// or code, check the grid (Piece # · file → new standard name · thumbnail), fix unmatched / duplicate ones, then import.
import { Button } from '@/components/ui/Button';
import Sheet from '@/components/ui/Sheet';
import { useEffect, useMemo, useRef, useState } from 'react';
import { duplicateTargets, expandFiles, type ImageMatch, type ImageTarget, matchImages } from '@/lib/bulkImages';
import { Swap } from '@/components/ui';

export default function BulkImages({ targets, onImport, disabled, hint }:
  { targets: ImageTarget[]; onImport: (items: { target: ImageTarget; file: File; name: string }[]) => Promise<string | void>; disabled?: boolean; hint?: string }) {
  const pick = useRef<HTMLInputElement>(null);
  const [list, setList] = useState<ImageMatch[] | null>(null); const [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  const urls = useMemo(() => new Map((list ?? []).map((m) => [m.id, URL.createObjectURL(m.file)])), [list]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  const byKey = useMemo(() => new Map(targets.map((t) => [t.key, t])), [targets]);
  const dups = useMemo(() => duplicateTargets(list ?? []), [list]);
  const ok = (list ?? []).filter((m) => m.target && !dups.has(m.target));
  const unmatched = (list ?? []).filter((m) => !m.target).length;

  const open = async (files: File[]) => {
    setMsg(null); setErr(null);
    const { images, skipped: sk } = await expandFiles(files);
    setSkipped(sk);
    if (!images.length) return setErr('No JPG / PNG / HEIC / WEBP photos found in what you picked.');
    setList(matchImages(images.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })), targets));
  };
  const go = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await onImport(ok.map((m) => { const t = byKey.get(m.target!)!; return { target: t, file: m.file, name: t.name }; }));
      setMsg(r || `${ok.length} image(s) imported.`); setList(null);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  return (
    <div>
      <button type="button" disabled={disabled || !targets.length} onClick={() => pick.current?.click()}
        className="h-11 rounded-xl border border-slate-300 bg-white px-4 font-medium disabled:opacity-50">Bulk Import Images</button>
      <input ref={pick} type="file" hidden multiple aria-label="Bulk image files" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,.zip,application/zip"
        onChange={(e) => { void open(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
      {msg && <p role="status" className="mt-1 text-sm text-emerald-700">{msg}</p>}
      {err && !list && <p role="alert" className="mt-1 text-sm font-medium text-red-600">{err}</p>}
      {list && (
        <Sheet label="Check images before import" title={`Check ${list.length} image(s)`} onScrim={null} action={<Button kind="ghost" onClick={() => setList(null)}>Cancel</Button>}
          footer={<>
            {err && <p role="alert" className="text-sm font-medium text-red-600">{err}</p>}
            <Button big full disabled={busy || !ok.length || dups.size > 0} onClick={() => void go()}><Swap on={busy} busy="Importing…">{`Import ${ok.length} Images`}</Swap></Button>
          </>}>
          <p className="text-sm text-slate-600">{ok.length} ready{unmatched ? ` · ${unmatched} unmatched (skipped unless you pick a piece)` : ''}{dups.size ? ` · ${dups.size} piece(s) have two photos: pick the right piece or Skip` : ''}.
            {hint ? ` ${hint}` : ''}{skipped.length ? ` Not images, skipped: ${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? '…' : ''}.` : ''}</p>
          <ul className="divide-y divide-slate-100">
            {list.map((m) => {
              const t = m.target ? byKey.get(m.target) : undefined; const dup = !!m.target && dups.has(m.target);
              return (
                <li key={m.id} data-state={dup ? 'duplicate' : t ? 'ok' : 'unmatched'} className={`flex items-center gap-3 rounded-xl p-2 ${dup ? 'bg-red-50' : !t ? 'bg-amber-50' : ''}`}>
                  <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-slate-200 text-center text-[10px] leading-[3.5rem] text-slate-600">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={urls.get(m.id)} alt="" className="absolute inset-0 h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />HEIC</span>
                  <span className="min-w-0 flex-1 text-sm">
                    <select aria-label={`Piece for ${m.file.name}`} value={m.target ?? ''} onChange={(e) => setList((l) => l!.map((x) => (x.id === m.id ? { ...x, target: e.target.value || null } : x)))}
                      className="h-10 w-full max-w-[14rem] rounded-lg border border-slate-300 bg-white px-2 font-semibold">
                      <option value="">Skip (no piece)</option>{targets.map((x) => <option key={x.key} value={x.key}>#{x.no} · {x.label ?? x.code}</option>)}</select>
                    <span className="mt-0.5 block truncate text-slate-600">{m.file.name} → <b className="text-slate-900">{t ? `${t.name}.jpg` : '—'}</b></span>
                    {dup && <span className="block text-xs font-semibold text-red-700">Duplicate: another photo is on #{t?.no}</span>}
                    {!t && <span className="block text-xs font-semibold text-amber-800">Unmatched: no piece with this number</span>}
                  </span></li>);
            })}
          </ul>
        </Sheet>)}
    </div>);
}
