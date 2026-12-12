'use client';
// Final pieces (owner 05-12-2026): after the final cycle (about 6–7 mm) the chocolate is separated at the laser (remove DLC, sometimes facing).
// Each piece keeps its number and becomes a finished piece. Its final details are recorded one piece at a time (weight, L × W × H, colour,
// stress, grade, note), then pieces are issued to an owner (there can be several owners) with a numbered slip that can be printed.
import Link from 'next/link';
import { useNumKeys } from '@/lib/numkeys';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import { BatchName, Button, Card, Empty, List, Page, Pill, Row, Section } from '@/components/ui';
import StepSaved from '@/components/StepSaved';
import { act } from '@/lib/floor';
import { uuid } from '@/lib/outbox';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

type FPiece = { cell_no: number; piece_type: 'seed' | 'block'; piece_id: string; piece_no: string; code: string | null; status: string;
  weight: number | null; length: number | null; width: number | null; height: number | null; color_id: string | null; stress_id: string | null;
  grade: string | null; note: string | null; final_at: string | null; start_height: number | null; issue_no: string | null };
type FBatch = { batch_id: string; batch_no: string | null; cycle_no: number; end_at: string; output: string; machine: string | null; run?: string | null;
  chocolate: null | { id: string; no: string; code: string | null; status: string; weight: number | null }; pieces: FPiece[] };
type Opt = { id: string; name: string };
type Board = { batches: FBatch[]; owners: Opt[]; colors: Opt[]; stresses: Opt[];
  issues: { id: string; issue_no: string; owner: string; issued_at: string; pieces: number; weight: number | null; status: string }[] };

const f2 = (v: number | null | undefined) => (v == null ? '—' : Number(v).toFixed(2));
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
const ready = (p: FPiece) => p.status === 'finished' && !!p.final_at;

function FinalInner() {
  const { online, person, can } = useSession(); const sp = useSearchParams(); const router = useRouter();
  const [board, setBoard] = useState<Board | null>(null); const [err, setErr] = useState<string | null>(null);
  const view = sp.get('do'); const bid = sp.get('batch');
  const load = useCallback(async () => {
    const { data, error } = await supabase().rpc('final_board');
    if (error) { setErr(error.message.replace(/_/g, ' ')); return; }
    const b = data as Board; setErr(null); setBoard(b);
    // run name of the final cycle, as a badge by the machine (owner 10-12-2026); the board shows without it if this fails
    const ids = b.batches.map((x) => x.batch_id); if (!ids.length) return;
    const { data: cy } = await supabase().from('cycles').select('batch_id, cycle_no, run_no, kodllin_job_no').in('batch_id', ids).is('deleted_at', null);
    if (!cy?.length) return;
    const run = new Map(cy.map((c) => [`${c.batch_id}:${c.cycle_no}`, (c.run_no ?? c.kodllin_job_no) as string | null]));
    setBoard({ ...b, batches: b.batches.map((x) => ({ ...x, run: run.get(`${x.batch_id}:${x.cycle_no}`) ?? null })) });
  }, []);
  useEffect(() => { if (online) void load(); }, [online, load]);
  const go = (q: string) => router.push(`/final${q}`);
  const back = () => { router.push('/final'); setTimeout(() => { void load(); }, 2500); };

  if (!online && !board) return <Page back title="Final pieces"><Empty>Final pieces need internet.</Empty></Page>;
  if (!board) return <Page back title="Final pieces">{err ? <p role="alert" className="text-sm text-red-700">{err}</p> : <p className="text-slate-500">Loading…</p>}</Page>;
  const batch = board.batches.find((b) => b.batch_id === bid) ?? null;

  if (view === 'details' && batch) return (
    <Page title={`Final details · ${batch.batch_no}`} action={<Button kind="ghost" onClick={() => go('')}>Close</Button>}>
      <FinalDetails batch={batch} board={board} done={back} />
    </Page>);
  if (view === 'issue') return (
    <Page title="Issue to owner" action={<Button kind="ghost" onClick={() => go('')}>Close</Button>}>
      <IssueForm board={board} batchId={bid} done={(id) => router.push(`/issue?id=${id}`)} />
    </Page>);

  const anyReady = board.batches.some((b) => b.pieces.some(ready));
  return (
    <Page back title="Final pieces" sub="After the final cycle: laser, final details, issue to owner">
      {err && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-800" role="alert">{err}</p>}
      {anyReady && can('owner.issue') && person && <Button big full onClick={() => go('?do=issue')}>Issue pieces to owner</Button>}
      <Section title="Batches after their final cycle">
        {!board.batches.length && <Empty>No batch after a final cycle. Tick “final cycle” when you end the last cycle of a batch.</Empty>}
        <div className="space-y-3">{board.batches.map((b) => {
          const fin = b.pieces.filter((p) => p.status === 'finished'); const det = fin.filter(ready).length;
          const iss = b.pieces.filter((p) => p.status === 'issued').length;
          const ch = b.chocolate; const chocOpen = b.output !== 'pieces' && ch && (ch.status === 'available' || ch.status === 'at_laser');
          return (
            <Card key={b.batch_id} className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">{b.machine || b.run ? <span className="flex min-w-0 text-lg"><BatchName machine={b.machine} run={b.run} asTitle /></span> : null}
                  <p className="text-xs text-slate-500"><Link href={`/result?q=${encodeURIComponent(b.batch_no ?? '')}`} className="font-medium text-sky-800 underline">{b.batch_no}</Link> · cycle {b.cycle_no} final · ended {day(b.end_at)}</p></div>
                {chocOpen ? <Pill tone={ch!.status === 'at_laser' ? 'violet' : 'amber'}>{ch!.status === 'at_laser' ? 'At laser' : 'Chocolate in lab'}</Pill>
                  : fin.length ? <Pill tone={det === fin.length ? 'green' : 'blue'}>{det === fin.length ? `${fin.length} ready to issue` : `Details ${det} of ${fin.length}`}</Pill>
                  : iss ? <Pill tone="green">All issued</Pill> : <Pill>—</Pill>}
              </div>
              {chocOpen ? (
                <p className="text-sm text-slate-600">{ch!.code ?? ch!.no} · {f2(ch!.weight)} ct. {ch!.status === 'at_laser' ? 'When it comes back, receive it at the laser as “separated into pieces”: each seed becomes a new block (B…).' : 'Send it to the laser: Separate, Side DLC (and Same Ht Facing if needed).'}</p>
              ) : (
                <p className="text-sm text-slate-600">{b.pieces.length} pcs{fin.length ? ` · ${fin.length} finished` : ''}{iss ? ` · ${iss} issued` : ''}
                  {det ? ` · ${f2(fin.filter(ready).reduce((s, p) => s + Number(p.weight ?? 0), 0))} ct ready` : ''}</p>)}
              <div className="flex flex-wrap gap-2">
                {chocOpen && ch!.status === 'available' && can('laser.issue') && <Button kind="secondary" href={`/laser?issue=${ch!.id}`}>Send to laser</Button>}
                {fin.length > 0 && can('final.record') && person && <Button kind={det === fin.length ? 'secondary' : 'primary'} onClick={() => go(`?do=details&batch=${b.batch_id}`)}>{det === fin.length ? 'Edit final details' : `Record final details (${det}/${fin.length})`}</Button>}
                {det > 0 && can('owner.issue') && person && <Button onClick={() => go(`?do=issue&batch=${b.batch_id}`)}>Issue to owner</Button>}
              </div>
            </Card>);
        })}</div>
      </Section>
      {board.issues.length > 0 && (
        <Section title="Issue slips">
          <List>{board.issues.map((i) => (
            <Row key={i.id} href={`/issue?id=${i.id}`} title={<span><b>{i.issue_no}</b> · {i.owner}</span>}
              sub={`${day(i.issued_at)} · ${i.pieces} pcs · ${f2(i.weight)} ct${i.status === 'cancelled' ? ' · cancelled' : ''}`} />))}</List>
        </Section>)}
    </Page>);
}

type Det = { weight: string; length: string; width: string; height: string; color_id: string; stress_id: string; grade: string; note: string };
const s = (v: number | string | null | undefined) => (v == null ? '' : String(v));
const mm = (v: number | null | undefined) => (v == null ? '' : Number(v).toFixed(2));

function FinalDetails({ batch, board, done }: { batch: FBatch; board: Board; done: () => void }) {
  const nk = useNumKeys();
  const { person } = useSession(); const { gate, pinEl } = usePinGate();
  const pieces = useMemo(() => batch.pieces.filter((p) => p.status === 'finished'), [batch]);
  // the weight is only filled in from an earlier final entry: before that the stored weight is the seed's loading weight
  const [rows, setRows] = useState<Record<number, Det>>(() => Object.fromEntries(pieces.map((p) => [p.cell_no, {
    weight: p.final_at ? s(p.weight) : '', length: mm(p.length), width: mm(p.width), height: mm(p.height),
    color_id: s(p.color_id), stress_id: s(p.stress_id), grade: s(p.grade), note: s(p.note) }])));
  const [ok, setOk] = useState<Set<number>>(() => new Set(pieces.filter((p) => p.final_at).map((p) => p.cell_no)));
  const [at, setAt] = useState(() => (pieces.find((p) => !p.final_at) ?? pieces[0])?.cell_no ?? 0);
  const [msg, setMsg] = useState<string | null>(null); const [last, setLast] = useState<number | null>(null);
  if (!person || !pieces.length) return <Empty>No finished piece in this batch.</Empty>;
  const p = pieces.find((x) => x.cell_no === at) ?? pieces[0]; const r = rows[p.cell_no];
  const set = (k: keyof Det, v: string) => setRows((x) => ({ ...x, [p.cell_no]: { ...x[p.cell_no], [k]: v } }));
  const valid = (d: Det) => Number(d.weight) > 0 && Number(d.height) > 0;
  const next = () => {
    setMsg(null);
    if (!valid(r)) return setMsg('Enter the weight (ct) and the height (mm).');
    const okNow = new Set(ok).add(p.cell_no); setOk(okNow); setLast(p.cell_no);
    const n = pieces.find((x) => !okNow.has(x.cell_no) && x.cell_no > p.cell_no) ?? pieces.find((x) => !okNow.has(x.cell_no));
    if (n) setAt(n.cell_no);
  };
  const save = () => {
    const list = pieces.filter((x) => ok.has(x.cell_no));
    gate(`Final details · ${batch.batch_no}`, async () => {
      await act('final.details', { batch_id: batch.batch_id, rows: list.map((x) => {
        const d = rows[x.cell_no];
        return { cell_no: x.cell_no, weight: Number(d.weight), length: Number(d.length) || null, width: Number(d.width) || null, height: Number(d.height),
          color_id: d.color_id || null, stress_id: d.stress_id || null, grade: d.grade.trim() || null, note: d.note.trim() || null };
      }) }, person.id);
      done();
    });
  };
  const inp = 'mt-1 h-12 w-full rounded-xl border border-slate-300 px-3 text-lg tabular-nums';
  const chips = (opts: Opt[], k: 'color_id' | 'stress_id', label: string) => (
    <div role="group" aria-label={label}><p className="mb-1 text-sm font-medium">{label}</p><div className="flex flex-wrap gap-1.5">{opts.map((o) => (
      <button key={o.id} type="button" aria-pressed={r[k] === o.id} onClick={() => set(k, r[k] === o.id ? '' : o.id)}
        className={`min-h-10 rounded-full border px-3 text-sm ${r[k] === o.id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white'}`}>{o.name}</button>))}</div></div>);
  return (
    <div className="space-y-4" data-no-ack>
      <div className="flex flex-wrap gap-1.5" aria-label="Pieces">{pieces.map((x) => (
        <button key={x.cell_no} type="button" onClick={() => { setMsg(null); setAt(x.cell_no); }} aria-current={x.cell_no === p.cell_no}
          aria-label={`Piece ${x.cell_no}${ok.has(x.cell_no) ? ' done' : ''}`}
          className={`h-10 min-w-10 rounded-lg px-2 text-sm font-semibold ${x.cell_no === p.cell_no ? 'ring-2 ring-slate-900' : ''} ${ok.has(x.cell_no) ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-700'}`}>{x.cell_no}</button>))}</div>
      <div className="flex min-h-8 flex-wrap items-center gap-2"><p className="text-sm text-slate-600">{ok.size} of {pieces.length} done</p>
        {last != null && last !== p.cell_no && <StepSaved k={last} text={`Piece ${last} saved`} />}</div>
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <div><h2 className="text-lg font-bold">Entering piece {p.cell_no}</h2><p className="break-all text-xs text-slate-500">{p.code ? `${p.code} · ` : ''}{p.piece_no}{p.start_height != null ? ` · loaded at ${f2(p.start_height)} mm` : ''}</p></div>
        <div className="grid grid-cols-2 gap-3">
          <label className="col-span-2 block text-sm font-medium">Weight (ct)<input key={`w${p.cell_no}`} autoFocus {...nk} aria-label="Weight (ct)" value={r.weight} onChange={(e) => set('weight', e.target.value)} className={inp} /></label>
          <label className="block text-sm font-medium">Length (mm)<input {...nk} aria-label="Length (mm)" value={r.length} onChange={(e) => set('length', e.target.value)} className={inp} /></label>
          <label className="block text-sm font-medium">Width (mm)<input {...nk} aria-label="Width (mm)" value={r.width} onChange={(e) => set('width', e.target.value)} className={inp} /></label>
          <label className="col-span-2 block text-sm font-medium">Height (mm)<input {...nk} aria-label="Height (mm)" value={r.height} onChange={(e) => set('height', e.target.value)} className={inp} /></label>
        </div>
        {chips(board.colors, 'color_id', 'Colour')}
        {chips(board.stresses, 'stress_id', 'Stress')}
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm font-medium">Grade<input aria-label="Grade" value={r.grade} onChange={(e) => set('grade', e.target.value)} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="e.g. A" /></label>
          <label className="block text-sm font-medium">Note<input aria-label="Note" value={r.note} onChange={(e) => set('note', e.target.value)} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" placeholder="optional" /></label>
        </div>
        {msg && <p className="text-sm font-medium text-red-600" role="alert">{msg}</p>}
        <button type="button" onClick={next} className="h-12 w-full rounded-xl bg-sky-700 font-semibold text-white">{ok.has(p.cell_no) ? 'Update piece' : 'Save piece'} {p.cell_no} · next</button>
      </section>
      <button disabled={!ok.size} onClick={save} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white disabled:opacity-40">
        Save final details · {ok.size} pc{ok.size === 1 ? '' : 's'} · PIN</button>
      {pinEl}
    </div>);
}

function IssueForm({ board, batchId, done }: { board: Board; batchId: string | null; done: (issueId: string) => void }) {
  const { person, boot } = useSession(); const { gate, pinEl } = usePinGate();
  const groups = board.batches.map((b) => ({ b, ps: b.pieces.filter(ready) })).filter((g) => g.ps.length);
  const [pick, setPick] = useState<Set<string>>(() => new Set(groups.filter((g) => !batchId || g.b.batch_id === batchId).flatMap((g) => g.ps.map((p) => p.piece_id))));
  const [owner, setOwner] = useState<string>(board.owners.length === 1 ? board.owners[0].id : ''); const [newOwner, setNewOwner] = useState(board.owners.length === 0);
  const [name, setName] = useState(''); const [recv, setRecv] = useState(''); const [notes, setNotes] = useState(''); const [msg, setMsg] = useState<string | null>(null);
  if (!person) return null;
  const all = groups.flatMap((g) => g.ps); const chosen = all.filter((p) => pick.has(p.piece_id));
  const ct = chosen.reduce((s2, p) => s2 + Number(p.weight ?? 0), 0);
  const ownerName = newOwner ? name.trim() : board.owners.find((o) => o.id === owner)?.name ?? '';
  const toggle = (id: string) => setPick((x) => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const colour = (id: string | null) => board.colors.find((c) => c.id === id)?.name;
  const go = () => {
    setMsg(null);
    if (!ownerName) return setMsg('Choose the owner, or add a new owner.');
    if (!chosen.length) return setMsg('Pick at least one piece.');
    // the person who takes the pieces confirms on their own phone with their PIN (owner 11-12-2026)
    if (!recv) return setMsg('Choose who takes the pieces.');
    const id = uuid();
    gate(`Issue ${chosen.length} pcs to ${ownerName}`, async () => {
      await act('owner.issue', { issue_id: id, party_id: newOwner ? null : owner, owner_name: newOwner ? ownerName : null, to_person: recv, received_by: boot?.people.find((x) => x.id === recv)?.name ?? null, notes: notes.trim() || null,
        pieces: chosen.map((p) => ({ piece_type: p.piece_type, piece_id: p.piece_id })), weight: ct, owner: ownerName }, person.id);
      done(id);
    });
  };
  if (!all.length) return <Empty>No piece is ready. Record the final details first.</Empty>;
  return (
    <div className="space-y-4">
      <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">Owner</h2>
        <div role="group" aria-label="Owner" className="flex flex-wrap gap-2">
          {board.owners.map((o) => (
            <button key={o.id} type="button" aria-pressed={!newOwner && owner === o.id} onClick={() => { setNewOwner(false); setOwner(o.id); }}
              className={`min-h-12 rounded-2xl border px-4 font-medium ${!newOwner && owner === o.id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white'}`}>{o.name}</button>))}
          <button type="button" aria-pressed={newOwner} onClick={() => setNewOwner(true)}
            className={`min-h-12 rounded-2xl border border-dashed px-4 font-medium ${newOwner ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white'}`}>+ New owner</button>
        </div>
        {newOwner && <input autoFocus aria-label="Owner name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Owner name" className="h-12 w-full rounded-xl border border-slate-300 px-3" />}
      </section>
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="mb-2 flex items-baseline justify-between"><h2 className="font-semibold">Pieces</h2><span className="text-sm text-slate-600">{chosen.length} pcs · {f2(ct)} ct</span></div>
        <div className="space-y-3">{groups.map((g) => {
          const ids = g.ps.map((p) => p.piece_id); const allOn = ids.every((i) => pick.has(i));
          return (
            <div key={g.b.batch_id}>
              <div className="mb-1 flex items-center justify-between"><b className="text-sm">{g.b.batch_no}</b>
                <button type="button" className="text-sm text-sky-700 underline" onClick={() => setPick((x) => { const n = new Set(x); for (const i of ids) { if (allOn) n.delete(i); else n.add(i); } return n; })}>{allOn ? 'None' : 'All'}</button></div>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">{g.ps.map((p) => (
                <li key={p.piece_id}><label className="flex min-h-12 items-center gap-3 px-3 py-2">
                  <input type="checkbox" className="h-5 w-5" checked={pick.has(p.piece_id)} onChange={() => toggle(p.piece_id)} aria-label={`Piece ${p.cell_no} ${p.piece_no}`} />
                  <span className="min-w-0 flex-1 text-sm"><b>{p.cell_no}</b> · {p.code ?? p.piece_no}<span className="block text-xs text-slate-500">{f2(p.length)} × {f2(p.width)} × {f2(p.height)} mm{colour(p.color_id) ? ` · ${colour(p.color_id)}` : ''}{p.grade ? ` · ${p.grade}` : ''}</span></span>
                  <b className="tabular-nums">{f2(p.weight)} ct</b></label></li>))}</ul>
            </div>);
        })}</div>
      </section>
      <label className="block text-sm font-medium">Received by (confirms with their PIN on their phone)<select value={recv} onChange={(e) => setRecv(e.target.value)} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3">
        <option value="">Who takes the pieces…</option>{(boot?.people ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}{x.id === person.personId ? ' (me)' : ''}</option>)}</select></label>
      <label className="block text-sm font-medium">Note (optional)<input value={notes} onChange={(e) => setNotes(e.target.value)} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label>
      {msg && <p className="text-sm font-medium text-red-600" role="alert">{msg}</p>}
      <button onClick={go} className="h-14 w-full rounded-2xl bg-slate-900 text-lg font-semibold text-white">Issue {chosen.length} pcs{ownerName ? ` to ${ownerName}` : ''} · PIN</button>
      {pinEl}
    </div>);
}

export default function FinalPage() { return <Suspense fallback={<p className="p-6 text-slate-500">Loading…</p>}><FinalInner /></Suspense>; }
