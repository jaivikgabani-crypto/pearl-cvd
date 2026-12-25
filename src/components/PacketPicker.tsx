'use client';
// Packets in the issue search of /laser and /polish (owner 20-12-2026): a search by packet code (PK, PKT-1), run / batch (PE04 MAY01-26),
// parent chocolate (C1073) or a block (B22408) lists the matching PACKETS. Pick all N pcs (whole packet, no split), or open it and tick
// single blocks: a partial issue splits the packet into -A (issued) / -B (stays) when it is signed.
import { PeCode } from '@/components/PeCode';
import { useState } from 'react';
import { BatchName } from '@/components/ui';
import { type PacketInfo, type PBox, packetFree, type PItem, packetMatch, packetTitle } from '@/lib/packets';

const ct = (xs: PItem[]) => xs.reduce((t, i) => t + Number(i.weight ?? 0), 0);

export default function PacketPicker({ q, packets, codes, taken, home, onPick }: { q: string; packets: PBox[] | null; codes: Record<string, PacketInfo>; taken: Set<string>; /** pieces that go with their separated batch */ home: ReadonlySet<string>;
  onPick: (box: PBox, items: PItem[]) => void }) {
  const [open, setOpen] = useState<string | null>(null); const [sel, setSel] = useState<Set<string>>(new Set());
  if (!packets || q.trim().length < 2) return null;
  const hits = packets.map((b) => ({ b, ...packetFree(b.items.filter((i) => !taken.has(i.id)), home) }))
    .filter(({ b, free, left }) => (free.length > 0 || !!left) && packetMatch(q, codes[b.id], b.box_no, b.items.flatMap((i) => [i.no, i.code]))).slice(0, 8);
  if (!hits.length) return null;
  return <ul className="mt-1 divide-y divide-slate-100 rounded-xl border border-slate-200" aria-label="Packets found">{hits.map(({ b, free, left }) => {
    const info = codes[b.id]; const isOpen = open === b.id; const chosen = free.filter((i) => sel.has(i.id));
    return <li key={b.id} className="px-3 py-2">
      <div className="flex min-h-12 items-center gap-2">
        <span className="min-w-0 flex-1"><span className="mr-2 rounded bg-sky-700 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">packet</span>
          <b className="break-words">{packetTitle(info, b.box_no)}</b>
          <span className="block text-xs text-slate-600">{free.length} pcs · {ct(free).toFixed(2)} ct{info?.chocolate ? ` · from ${info.chocolate}` : ''}{packetTitle(info, b.box_no) !== b.box_no ? ` · ${b.box_no}` : ''}{b.location ? ` · ${b.location}` : ''}</span>
          {(info?.machine || info?.run) && <span className="mt-0.5 block text-xs"><BatchName machine={info.machine} run={info.run} /></span>}</span>
      </div>
      {left && <p className="mt-1 text-sm font-medium text-amber-800">{free.length ? 'Left out' : 'Nothing to issue'}: {left}.</p>}
      {free.length > 0 && <div className="mt-1 flex gap-2">
        <button type="button" onClick={() => { onPick(b, free); setOpen(null); setSel(new Set()); }} className="press min-h-11 flex-1 rounded-xl bg-sky-700 px-3 text-sm font-semibold text-white">Pick all {free.length} pcs</button>
        <button type="button" aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? null : b.id); setSel(new Set()); }} className="press min-h-11 rounded-xl px-3 text-sm font-semibold text-sky-800 ring-1 ring-inset ring-slate-300">{isOpen ? 'Close ▴' : 'Choose pieces ▾'}</button>
      </div>}
      {isOpen && <div className="mt-2 space-y-1" aria-label={`Pieces in ${packetTitle(info, b.box_no)}`}>
        {free.map((i) => <label key={i.id} className="flex min-h-11 items-center gap-3 text-sm">
          <input type="checkbox" className="h-6 w-6 shrink-0" checked={sel.has(i.id)} onChange={(e) => setSel((s) => { const x = new Set(s); if (e.target.checked) x.add(i.id); else x.delete(i.id); return x; })} />
          <span className="min-w-0 flex-1"><PeCode no={i.no} hint={{ machine: i.machine, run: i.run }} />
            <span className="block text-xs text-slate-600">{i.weight != null ? `${Number(i.weight).toFixed(2)} ct` : 'not weighed'}{i.height != null ? ` · H ${Number(i.height).toFixed(2)} mm` : ''}</span></span></label>)}
        <button type="button" disabled={!chosen.length} onClick={() => { onPick(b, chosen); setOpen(null); setSel(new Set()); }}
          className="press min-h-11 w-full rounded-xl bg-slate-900 px-3 text-sm font-semibold text-white disabled:opacity-40">
          Add {chosen.length} of {free.length}{chosen.length && chosen.length < free.length ? ` · splits into -A / -B` : ''}</button>
      </div>}
    </li>; })}</ul>;
}
