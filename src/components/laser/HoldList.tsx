'use client';
// "Hold for laser" (owner 23-12-2026): BOX-2 first, then BOX-1 (a new Result goes there by itself), then the loose-piece results by batch.
import { useState } from 'react';
import { BatchName, Button, List, Row, Section } from '@/components/ui';
import { batchTag } from '@/lib/batchName';
import { hoursSince, useFloor } from '@/lib/floor';
import { LASER_BOX_LABEL, type Laser, looseResults } from '@/lib/laser';

const ago = (h: number) => (h < 48 ? `${Math.max(1, Math.round(h))} h ago` : `${Math.round(h / 24)} days ago`);
const FEW = 6;
export default function HoldList({ laser, issuedIds, now, href, onPick, box1, pieces = true }: { laser: Laser; issuedIds: Set<string>; now: number; href?: (id: string) => string; onPick?: (id: string) => void; /** BOX-2 is already on the page */ box1?: boolean; /** may issue the loose pieces */ pieces?: boolean }) {
  const { floor } = useFloor(); const [all, setAll] = useState(false); const may = !!href || !!onPick;
  const issue = may ? <span className="font-semibold text-sky-700">Issue →</span> : undefined;
  const loose = looseResults(floor?.batches ?? [], now);
  return <>
    {(box1 ? ['BOX-1'] : ['BOX-2', 'BOX-1']).map((box) => {
      const list = laser.chocolates.filter((c) => c[12] === box && !issuedIds.has(c[0])).sort((a, b) => String(b[10] ?? '').localeCompare(String(a[10] ?? '')));
      if (!list.length) return null; const cut = !all && list.length > FEW;
      return <Section key={box} title={`${LASER_BOX_LABEL[box]} (${list.length})`}>
        <List>{(cut ? list.slice(0, FEW) : list).map((c) => (
          <Row key={c[0]} href={href?.(c[0])} onClick={onPick ? () => onPick(c[0]) : undefined} tone="amber" title={c[11] || c[14] ? <BatchName machine={c[11]} run={c[14]} asTitle /> : `${c[9] ?? c[1]}`}
            sub={[c[7] ? 'Final' : null, c[9] ?? c[1], c[3] != null ? `${Number(c[3]).toFixed(2)} ct` : null, c[6] != null ? `H ${Number(c[6]).toFixed(2)} mm` : null, c[10] ? `ended ${ago(hoursSince(c[10], now) ?? 0)}` : null].filter(Boolean).join(' · ')} right={issue} />))}</List>
        {cut && <Button kind="secondary" full onClick={() => setAll(true)}>Show all {list.length}</Button>}
      </Section>; })}
    {loose.length > 0 && <Section title={`Loose pieces from a Result (${loose.length} batch${loose.length === 1 ? '' : 'es'})`}>
      <List>{loose.map((b) => { const t = batchTag(b); const n = b.cells.filter((c) => c.piece_type === 'block' && c.piece_id).length; const w = b.weight_now ?? b.last_cycle?.output_weight;
        return <Row key={b.id} href={may && pieces ? `/laser?pieces=${b.id}` : `/batch?id=${b.id}`} tone="amber" title={t ? <BatchName machine={t.machine} run={t.run} asTitle /> : b.batch_no ?? 'Batch'}
          sub={`${n} pcs${w ? ` · ${Number(w).toFixed(2)} ct` : ''} · after cycle ${b.cycles_done}`} right={pieces ? issue : undefined} />; })}</List></Section>}
  </>;
}
