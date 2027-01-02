'use client';
// "Origin" under each piece of a batch (02-01-2027), with a tap through to the parent piece or batch.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import BoxMark from '@/components/boxes/BoxMark';
import { PeCode } from '@/components/PeCode';
import { useDataVersion } from '@/lib/changed';
import { type Facts, type Step } from '@/lib/pieceOrigin';
import { supabase } from '@/lib/supabase';

/** `key`: "seed:<id>,block:<id>" of the pieces on screen, empty while the list is closed */
export function useOriginFacts(key: string, online: boolean): Facts | null {
  const [f, setF] = useState<Facts | null>(null); const version = useDataVersion();
  useEffect(() => {
    if (!key || !online) return; let stop = false;
    void readFacts(key).then((x) => { if (!stop && x) setF(x); }, () => {});   // no answer: the list stays without origins
    return () => { stop = true; };
  }, [key, online, version]);
  return f;
}

async function readFacts(key: string): Promise<Facts | null> {
  const sb = supabase(); const list = key.split(',').map((x) => x.split(':') as ['seed' | 'block', string]).filter(([, id]) => id);
  const ids = (k?: 'seed' | 'block') => list.filter(([t]) => !k || t === k).map(([, id]) => id);
  const rows = async <T,>(want: string[], ask: (some: string[]) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> => {
    const out: T[] = [];
    for (let i = 0; i < want.length; i += 80) { const { data, error } = await ask(want.slice(i, i + 80)); if (error) throw error; out.push(...((data ?? []) as T[])); }
    return out;
  };
  const all = ids();
  const [seeds, blocks, outs, cellsS, cellsB, pol] = await Promise.all([
    rows<Facts['seeds'][number]>(ids('seed'), (x) => sb.from('seeds').select('id, origin, from_block_id, purchase_id').in('id', x)),
    rows<Facts['blocks'][number]>(ids('block'), (x) => sb.from('blocks').select('id, seed_id, parent_block_id, chocolate_id, purchase_id').in('id', x)),
    rows<{ piece_id: string; input_id: string }>(ids('seed'), (x) => sb.from('laser_job_outputs').select('piece_id, input_id').eq('role', 'recovered_seed').in('piece_id', x)),
    rows<Facts['cells'][number]>(ids('seed'), (x) => sb.from('batch_cells').select('batch_id, seed_id, block_id, created_at, from_box_id, added_at_cycle').in('seed_id', x).is('deleted_at', null)),
    rows<Facts['cells'][number]>(ids('block'), (x) => sb.from('batch_cells').select('batch_id, seed_id, block_id, created_at, from_box_id, added_at_cycle').in('block_id', x).is('deleted_at', null)),
    rows<{ piece_id: string; job_id: string }>(all, (x) => sb.from('polish_job_pieces').select('piece_id, job_id').eq('held', false).in('piece_id', x)),
  ]);
  const cells = [...cellsS, ...cellsB];
  const inputs = await rows<{ id: string; piece_id: string }>(outs.map((o) => o.input_id), (x) => sb.from('laser_job_inputs').select('id, piece_id').in('id', x));
  const removed = outs.flatMap((o) => { const i = inputs.find((y) => y.id === o.input_id); return i ? [{ seed_id: o.piece_id, block_id: i.piece_id }] : []; });
  const parents = [...new Set([...seeds.map((s) => s.from_block_id), ...blocks.map((b) => b.parent_block_id), ...removed.map((r) => r.block_id)].filter((x): x is string => !!x))];
  const [nos, batches, jobs, boxes] = await Promise.all([
    rows<{ id: string; block_no: string }>(parents, (x) => sb.from('blocks').select('id, block_no').in('id', x)),
    rows<Facts['batches'][number]>([...new Set(cells.map((c) => c.batch_id))], (x) => sb.from('batches').select('id, batch_no, is_trial').in('id', x)),
    rows<{ id: string; received_at: string | null }>([...new Set(pol.map((p) => p.job_id))], (x) => sb.from('polish_jobs').select('id, received_at').in('id', x)),
    rows<Facts['boxes'][number]>([...new Set(cells.map((c) => c.from_box_id).filter((x): x is string => !!x))], (x) => sb.from('storage_boxes').select('id, box_no, name, box_role').in('id', x)),
  ]);
  const polished = pol.flatMap((p) => { const at = jobs.find((j) => j.id === p.job_id)?.received_at; return at ? [{ piece_id: p.piece_id, received_at: at }] : []; });
  return { seeds, blocks, removed, blockNos: Object.fromEntries(nos.map((b) => [b.id, b.block_no])), cells, batches, polished, boxes };
}

export default function PieceOrigin({ steps }: { steps: Step[] }) {
  if (!steps.length) return null;
  const link = 'inline-flex min-h-8 items-center underline decoration-slate-400 underline-offset-2';
  return <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-600" aria-label="Origin">{steps.map((s, i) => (
    <span key={i} className="inline-flex min-w-0 flex-wrap items-center gap-x-1">{s.label}
      {s.piece && <Link href={`/piece?q=${encodeURIComponent(s.piece)}`} className={link}><PeCode no={s.piece} className="text-xs" /></Link>}
      {s.batch && <Link href={`/batch?id=${s.batch.id}`} className={link}><PeCode no={s.batch.no} serial={false} className="text-xs" /></Link>}
      {s.box && <span className="inline-flex items-center gap-1">from <BoxMark b={{ box_no: s.box.box_no, name: s.box.name, role: s.box.box_role as never }} /></span>}
    </span>))}</span>;
}
