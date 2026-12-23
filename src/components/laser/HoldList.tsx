'use client';
// "Hold for laser" (owner 23-12-2026): BOX-2 first, then BOX-1 (a new Result goes there by itself), then the loose-piece results by batch.
import { PeCode } from '@/components/PeCode';
import { useState } from 'react';
import { Button, List, Row, Section } from '@/components/ui';
import { hoursSince, useFloor, batchHint, lastCycleNo } from '@/lib/floor';
import { batchFacts, chocFacts, useChocPcs } from '@/lib/lotFacts';
import { LAB } from '@/lib/route';
import { LASER_BOX_LABEL, type Laser, looseResults } from '@/lib/laser';

const ago = (h: number) => (h < 48 ? `${Math.max(1, Math.round(h))} h ago` : `${Math.round(h / 24)} days ago`);
const FEW = 6;
export default function HoldList({ laser, issuedIds, now, href, onPick, box1, pieces = true }: { laser: Laser; issuedIds: Set<string>; now: number; href?: (id: string) => string; onPick?: (id: string) => void; /** BOX-2 is already on the page */ box1?: boolean; /** may issue the loose pieces */ pieces?: boolean }) {
  const { floor } = useFloor(); const [all, setAll] = useState(false); const may = !!href || !!onPick;
  const issue = may ? <span className="font-semibold text-sky-700">Issue →</span> : undefined;
  const pcs = useChocPcs(laser.chocolates.filter((c) => c[12] && c[12] in LASER_BOX_LABEL).map((c) => c[0]));
  const loose = looseResults(floor?.batches ?? [], now);
  return <>
    {(box1 ? ['BOX-1'] : ['BOX-2', 'BOX-1']).map((box) => {
      const list = laser.chocolates.filter((c) => c[12] === box && !issuedIds.has(c[0])).sort((a, b) => String(b[10] ?? '').localeCompare(String(a[10] ?? '')));
      if (!list.length) return null; const cut = !all && list.length > FEW;
      return <Section key={box} title={`${LASER_BOX_LABEL[box]} (${list.length})`}>
        <List>{(cut ? list.slice(0, FEW) : list).map((c) => (
          <Row wrap key={c[0]} href={href?.(c[0])} onClick={onPick ? () => onPick(c[0]) : undefined} tone="amber" title={<PeCode no={c[1]} hint={{ machine: c[11], run: c[14] }} />}
            sub={<>{chocFacts(c, pcs)}<span className="block text-xs text-slate-500">{[c[8], c[7] ? 'Final' : null, c[10] ? `ended ${ago(hoursSince(c[10], now) ?? 0)}` : null].filter(Boolean).join(' · ')}</span></>} right={issue} />))}</List>
        {cut && <Button kind="secondary" full onClick={() => setAll(true)}>Show all {list.length}</Button>}
      </Section>; })}
    {loose.length > 0 && <Section title={`Loose pieces from a Result (${loose.length} batch${loose.length === 1 ? '' : 'es'})`}>
      <List>{loose.map((b) => (
        <Row wrap key={b.id} href={may && pieces ? `/laser?pieces=${b.id}` : `/batch?id=${b.id}`} tone="amber" title={<PeCode no={b.batch_no ?? 'Batch'} hint={batchHint(b)} now />}
          sub={`${batchFacts(b, LAB)} · after cycle ${lastCycleNo(b)}`} right={pieces ? issue : undefined} />))}</List></Section>}
  </>;
}
