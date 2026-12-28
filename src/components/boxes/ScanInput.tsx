'use client';
// A search box that takes a label (28-12-2026): a phone scans with the camera, a USB scanner types into it (Enter), a pasted link or QR text is
// cut down to its code. Typing by hand is left as typed. Rules: lib/boxScan.ts.
import { useEffect, useState } from 'react';
import { ScanSheet } from '@/components/Scanner';
import { isLabelPayload, searchCode } from '@/lib/boxScan';
import { useTouch } from '@/lib/device';

export default function ScanInput({ value, onChange, label, placeholder, byId }: { value: string; onChange: (v: string) => void; label: string; placeholder: string; /** a box or packet id → its number */ byId?: (id: string) => string | null | undefined }) {
  const touch = useTouch(); const [cam, setCam] = useState(false);
  const clean = (raw: string) => onChange(searchCode(raw, byId));
  // a scanner with no Enter: once it has stopped typing, a link or label text becomes its code
  useEffect(() => { if (!isLabelPayload(value)) return; const t = setTimeout(() => clean(value), 250); return () => clearTimeout(t); });
  return (
    <div className="flex gap-2">
      <input type="search" className="h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3" value={value} aria-label={label} placeholder={placeholder} onChange={(e) => onChange(e.target.value)}
        onPaste={(e) => { const raw = e.clipboardData.getData('text'); const code = searchCode(raw, byId); if (code !== raw) { e.preventDefault(); onChange(code); } }}
        onKeyDown={(e) => { if (e.key === 'Enter' && value.trim()) { e.preventDefault(); clean(value); e.currentTarget.select(); } }} />
      {touch && <button type="button" onClick={() => setCam(true)} className="h-12 shrink-0 rounded-xl btn-glass px-4 font-medium text-slate-900" aria-label={`Scan into: ${label}`}>📷 Scan</button>}
      {cam && <ScanSheet title={label} onClose={() => setCam(false)} onCode={(raw) => { clean(raw); return { ok: true, text: 'Read', done: true }; }} />}
    </div>);
}
