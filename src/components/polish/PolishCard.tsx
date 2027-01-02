'use client';
// One polish job as a card, the same on /polish, the Polish desk and the acid boil list (owner 24-12-2026).
import type { ReactNode } from 'react';
import LotCard, { CardPill } from '@/components/LotCard';
import { PeCode } from '@/components/PeCode';
import { polishLot } from '@/components/LotTitle';
import Waves from '@/components/polish/Waves';
import { hoursSince } from '@/lib/floor';
import type { Handover } from '@/lib/handover';
import { sideChips } from '@/lib/lotCard';
import { polishStats } from '@/lib/lotFacts';
import { progressText } from '@/lib/polishWaves';
import type { PolishJob } from '@/lib/polish';

export const backAt = (s: string) => new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
export default function PolishCard({ j, at, now, limit, hand, on, href, onClick, action, foot }: { j: PolishJob; /** machine + run of its batch */ at?: { machine: string | null; run: string | null }; now: number; limit?: number;
  hand?: Handover | null; /** the ghanti it runs on */ on?: string | null; href?: string; onClick?: () => void; action?: string; foot?: ReactNode }) {
  const held = j.pieces.filter((x) => x.held).length;
  // the server takes only faced blocks of a batch (polish_faced_check, 0131); it does not check loose stock pieces, so those say nothing
  const faced = !!j.batch_id && j.pieces.some((p) => p.type === 'block');
  const waves = (j.waves?.length ?? 0) > 1 ? j.waves! : null;
  const progress = progressText(j.source, j.waves);
  return <LotCard byPiece waiting={!!hand} lot={polishLot(j, at)} stats={polishStats(j)} href={href} onClick={onClick} action={action} foot={foot || undefined}
    age={j.received_at ? { h: null, text: `Back ${backAt(j.received_at)}` } : { h: hoursSince(j.issued_at, now), limit }}
    chips={[faced && 'Faced', ...sideChips(j.sides_text), on]} who={j.to} refNo={j.job_no ?? 'New job (no. on sync)'}
    pills={(held > 0 || j.packet_waves || hand || j.part_of || j.rework || waves || progress || j.follows || j.followed_by || j.joins) && <>
      {progress && <span className="block w-full text-sm font-semibold tabular-nums text-slate-900" data-progress>{progress}</span>}
      {waves && <Waves waves={waves} />}{j.joins && <CardPill tone="calm">Joins {j.joins} when accepted</CardPill>}{j.follows && <CardPill tone="calm">Follow-up of {j.follows}</CardPill>}{j.followed_by && <CardPill tone="calm">Rest came later: {j.followed_by}</CardPill>}
      {j.rework && <CardPill tone="calm">Again: {j.rework.why}</CardPill>}{j.part_of && <CardPill tone="calm">Part of {j.part_of}</CardPill>}
      {j.packet_waves?.map((k) => <CardPill key={k.id} tone="calm"><span data-packet-wave><PeCode no={k.no} /> · wave {k.wave}{k.left > 0 ? ` · ${k.left} still in it` : ''}</span></CardPill>)}
      {held > 0 && <CardPill tone="wait">{held} on hold, not counted</CardPill>}
      {hand && <CardPill tone={hand.status === 'rejected' ? 'no' : 'wait'}>{hand.status === 'rejected' ? 'Not accepted: sent back' : `Waiting for ${hand.to ?? 'receiver'} to accept`}</CardPill>}
    </>} />;
}
