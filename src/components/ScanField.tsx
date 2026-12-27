'use client';
// Scan or type a label, on any screen that is not a picking list of its own (owner 23-12-2026): the camera on a phone, the field for a barcode gun
// or the keyboard, and the answer under it ("which one?" when the label fits several).
import { useEffect, useRef, useState } from 'react';
import OpenJobCard from '@/components/OpenJobCard';
import { ScanSheet } from '@/components/Scanner';
import ScanChoice, { type ScanReply } from '@/components/ScanChoice';
import { useTouch } from '@/lib/device';
import { useGun } from '@/lib/gun';

export default function ScanField({ onCode, count, title, placeholder = 'Scan or type a label', value, onText, more, label = placeholder, autoFocus, openCamera, start }: { /** a label that was scanned before this screen opened: looked up at once */ start?: string; onCode: (raw: string) => Promise<ScanReply>; count?: number; title?: string; placeholder?: string;
  label?: string; autoFocus?: boolean; /** on a phone the camera opens at once */ openCamera?: boolean; /** the text also searches a list */ value?: string; onText?: (q: string) => void; /** under an answer that found nothing */ more?: (raw: string) => React.ReactNode }) {
  const touch = useTouch(); const box = useRef<HTMLInputElement>(null); useGun(box, touch === false && !!autoFocus); const [own, setOwn] = useState(''); const q = value ?? own; const setQ = (x: string) => { setOwn(x); onText?.(x); };
  const [cam, setCam] = useState(() => !!openCamera && !!matchMedia?.('(pointer: coarse)').matches); const [ans, setAns] = useState<(ScanReply & { raw: string }) | null>(null); const [busy, setBusy] = useState(false);
  const go = async (raw: string) => { const r = await onCode(raw); setAns({ ...r, raw }); if (r.ok) setQ(''); return r; };
  const did = useRef<string | null>(null); useEffect(() => { if (!start || did.current === start) return; const t = setTimeout(() => { did.current = start; setBusy(true); void go(start).finally(() => setBusy(false)); }, 0); return () => clearTimeout(t); });
  return (
    <div>
      <div className="flex gap-2">
        <input ref={box} className="h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3" placeholder={placeholder} aria-label={label} autoFocus={autoFocus} value={q} onChange={(e) => { setQ(e.target.value); setAns(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter' && q.trim() && !busy) { e.preventDefault(); setBusy(true); void go(q).finally(() => setBusy(false)); } }} />
        {touch && <button type="button" onClick={() => setCam(true)} className="h-12 shrink-0 rounded-xl bg-slate-900 px-4 text-white" aria-label="Scan with camera">📷 Scan</button>}
      </div>
      {busy && <p className="mt-2 text-sm text-slate-600" role="status">Checking the label…</p>}
      {ans && !busy && <div role="status" className={`mt-2 break-words rounded-xl p-3 text-sm font-medium ${ans.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-amber-50 text-amber-900'}`}>{ans.text}{!ans.ok && !ans.choose && more?.(ans.raw)}</div>}
      {ans?.job && !busy && <div className="mt-2"><OpenJobCard j={ans.job} /></div>}
      {ans?.choose && <ScanChoice options={ans.choose} onPick={(o) => { const r = o.pick(); setAns({ ...r, raw: ans.raw }); if (r.ok) setQ(''); }} onClose={() => setAns(null)} />}
      {cam && <ScanSheet count={count} title={title} onCode={go} onClose={() => setCam(false)} />}
    </div>);
}
