'use client';
// "Hold for laser" (owner 23-12-2026): the Laser Box first, then Hold for Laser (a new Result goes there by itself), then the loose-piece results by batch.
import { useState } from 'react';
import { LotBanner, LotList } from '@/components/LotCard';
import { BatchCard, ChocCard } from '@/components/StockCards';
import { Button, Section } from '@/components/ui';
import { useBoxWaiting, waitingIds } from '@/lib/boxWaiting';
import { useFloor } from '@/lib/floor';
import { useChocPcs } from '@/lib/lotFacts';
import { boxTitle, knownBox, ROLE_NAME } from '@/lib/boxRole';
import { inLaserBox, type Laser, LASER_ROLES, looseResults } from '@/lib/laser';

const FEW = 6;
export default function HoldList({ laser, issuedIds, now, href, onPick, box1, pieces = true }: { laser: Laser; issuedIds: Set<string>; now: number; href?: (id: string) => string; onPick?: (id: string) => void; /** on /laser: the Laser Box is already on the page, the headings are banners and there are two cards in a row */ box1?: boolean; /** may issue the loose pieces */ pieces?: boolean }) {
  const { floor } = useFloor(); const [all, setAll] = useState(false); const may = !!href || !!onPick;
  const pcs = useChocPcs(laser.chocolates.filter((c) => inLaserBox(c[12])).map((c) => c[0]));
  const notIn = waitingIds(useBoxWaiting().data);
  const loose = looseResults(floor?.batches ?? [], now);
  return <>
    {LASER_ROLES.filter((r) => !box1 || r === 'hold_laser').map((box) => {
      const list = laser.chocolates.filter((c) => inLaserBox(c[12], box) && !issuedIds.has(c[0])).sort((a, b) => String(b[10] ?? '').localeCompare(String(a[10] ?? '')));
      if (!list.length) return null; const title = list[0][12] ? boxTitle({ ...knownBox(list[0][12]), role: box }) : ROLE_NAME[box]; const cut = !all && list.length > FEW;
      return <Section key={box} title={box1 ? undefined : `${title} (${list.length})`}>
        {box1 && <LotBanner on="wait" title={title} count={list.length} note="For the laser, not issued yet." />}
        <LotList cols={box1}>{(cut ? list.slice(0, FEW) : list).map((c) => <ChocCard key={c[0]} c={c} notIn={notIn.has(c[0])} pcs={pcs} now={now} href={href?.(c[0])} onClick={onPick ? () => onPick(c[0]) : undefined} />)}</LotList>
        {cut && <Button kind="secondary" full onClick={() => setAll(true)}>Show all {list.length}</Button>}
      </Section>; })}
    {loose.length > 0 && <Section title={box1 ? undefined : `Loose pieces from a Result (${loose.length} batch${loose.length === 1 ? '' : 'es'})`}>
      {box1 && <LotBanner on="wait" title="Loose pieces from a Result" count={loose.length} />}
      <LotList cols={box1}>{loose.map((b) => <BatchCard key={b.id} b={b} now={now} href={may && pieces ? `/laser?pieces=${b.id}` : `/batch?id=${b.id}`} action={may && pieces ? 'Issue →' : undefined} />)}</LotList></Section>}
  </>;
}
