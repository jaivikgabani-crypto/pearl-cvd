'use client';
// "Hold for laser" (owner 23-12-2026): BOX-2 first, then BOX-1 (a new Result goes there by itself), then the loose-piece results by batch.
import { useState } from 'react';
import { LotBanner, LotList } from '@/components/LotCard';
import { BatchCard, ChocCard } from '@/components/StockCards';
import { Button, Section } from '@/components/ui';
import { useBoxWaiting, waitingIds } from '@/lib/boxWaiting';
import { useFloor } from '@/lib/floor';
import { useChocPcs } from '@/lib/lotFacts';
import { LASER_BOX_LABEL, type Laser, looseResults } from '@/lib/laser';

const FEW = 6;
export default function HoldList({ laser, issuedIds, now, href, onPick, box1, pieces = true }: { laser: Laser; issuedIds: Set<string>; now: number; href?: (id: string) => string; onPick?: (id: string) => void; /** on /laser: BOX-2 is already on the page, the headings are banners and there are two cards in a row */ box1?: boolean; /** may issue the loose pieces */ pieces?: boolean }) {
  const { floor } = useFloor(); const [all, setAll] = useState(false); const may = !!href || !!onPick;
  const pcs = useChocPcs(laser.chocolates.filter((c) => c[12] && c[12] in LASER_BOX_LABEL).map((c) => c[0]));
  const notIn = waitingIds(useBoxWaiting().data);
  const loose = looseResults(floor?.batches ?? [], now);
  return <>
    {(box1 ? ['BOX-1'] : ['BOX-2', 'BOX-1']).map((box) => {
      const list = laser.chocolates.filter((c) => c[12] === box && !issuedIds.has(c[0])).sort((a, b) => String(b[10] ?? '').localeCompare(String(a[10] ?? '')));
      if (!list.length) return null; const cut = !all && list.length > FEW;
      return <Section key={box} title={box1 ? undefined : `${LASER_BOX_LABEL[box]} (${list.length})`}>
        {box1 && <LotBanner on="wait" title={LASER_BOX_LABEL[box]} count={list.length} note="For the laser, not issued yet." />}
        <LotList cols={box1}>{(cut ? list.slice(0, FEW) : list).map((c) => <ChocCard key={c[0]} c={c} notIn={notIn.has(c[0])} pcs={pcs} now={now} href={href?.(c[0])} onClick={onPick ? () => onPick(c[0]) : undefined} />)}</LotList>
        {cut && <Button kind="secondary" full onClick={() => setAll(true)}>Show all {list.length}</Button>}
      </Section>; })}
    {loose.length > 0 && <Section title={box1 ? undefined : `Loose pieces from a Result (${loose.length} batch${loose.length === 1 ? '' : 'es'})`}>
      {box1 && <LotBanner on="wait" title="Loose pieces from a Result" count={loose.length} />}
      <LotList cols={box1}>{loose.map((b) => <BatchCard key={b.id} b={b} now={now} href={may && pieces ? `/laser?pieces=${b.id}` : `/batch?id=${b.id}`} action={may && pieces ? 'Issue →' : undefined} />)}</LotList></Section>}
  </>;
}
