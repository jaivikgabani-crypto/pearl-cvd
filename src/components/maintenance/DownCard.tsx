'use client';
// One machine in maintenance (owner 24-12-2026): how long it is down, what it waits for, when it is ready, the last work, and everything one tap away.
import Link from 'next/link';
import { useState } from 'react';
import { usePinGate } from '@/components/SignOff';
import PhotoInput from '@/components/PhotoInput';
import Sheet from '@/components/ui/Sheet';
import { Button } from '@/components/ui';
import { act } from '@/lib/floor';
import { BLOCKERS, downFor, fromIstInput, istInput, mday, type MEvent, partLine, type PartLog, readyChoices, readyText, type WorkLog } from '@/lib/maintenance';
import { uuid } from '@/lib/outbox';
import type { PhotoRef } from '@/lib/photos';
import { useSession } from '@/lib/session';
import LogPhotos from './LogPhotos';

const input = 'h-12 w-full rounded-xl border border-slate-300 bg-white px-3';
const chip = (on: boolean) => `press min-h-10 rounded-full px-3.5 text-sm font-medium ring-1 ring-inset ${on ? 'bg-sky-700 text-white ring-sky-700' : 'bg-white text-slate-800 ring-slate-300'}`;

/** "What was done today": the work, what it waits for, when it is ready, photos */
export function WorkLogSheet({ e, close, done }: { e: MEvent; close: () => void; done: (l: WorkLog) => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate(); const [now] = useState(() => Date.now());
  const [work, setWork] = useState(''); const [blocker, setBlocker] = useState(e.blocker ?? ''); const [ready, setReady] = useState(e.expected_at ?? ''); const [photos, setPhotos] = useState<PhotoRef[]>([]); const [err, setErr] = useState('');
  const changedB = blocker.trim() !== (e.blocker ?? ''); const changedR = !!ready && ready !== (e.expected_at ?? ''); const any = !!work.trim() || changedB || changedR || photos.length > 0;
  const save = () => { if (!any) return setErr('Write what was done, what it waits for or when it is ready.'); if (!person) return; setErr('');
    gate(`${e.machine}: work log`, async (who) => { const id = uuid(); const at = new Date().toISOString();
      await act('maintenance.log', { id, machine_id: e.machine_id, maintenance_id: e.id, machine: e.machine, work: work.trim() || null, blocker: changedB ? blocker.trim() : null, expected_at: changedR ? ready : null, photos, signed_by: who.id }, person.id);
      done({ id, machine_id: e.machine_id, machine: e.machine, maintenance_id: e.id, at, by: who.name, work: work.trim() || null, blocker: changedB ? blocker.trim() : null, expected_at: changedR ? ready : null, photos: [] }); }); };
  const choices = readyChoices(now);
  return (<><Sheet label="Work log" title={`${e.machine} · work log`} close={close} footer={<>{err && <p className="text-sm font-medium text-red-700" role="alert">{err}</p>}<Button big full onClick={save}>Save work log · PIN</Button></>}>
    <label className="block"><span className="mb-1 block text-sm font-semibold">What was done</span>
      <textarea className="min-h-24 w-full rounded-xl border border-slate-300 bg-white p-3" value={work} onChange={(x) => setWork(x.target.value)} placeholder="e.g. Pump opened, seal changed, leak test started" aria-label="What was done" /></label>
    <div><p className="mb-1 text-sm font-semibold">What is it waiting for?</p>
      <div className="flex flex-wrap gap-2"><button type="button" className={chip(!blocker.trim())} aria-pressed={!blocker.trim()} onClick={() => setBlocker('')}>Nothing, work goes on</button>
        {BLOCKERS.map((b) => <button key={b} type="button" className={chip(blocker === b)} aria-pressed={blocker === b} onClick={() => setBlocker(b)}>{b}</button>)}</div>
      <input className={`${input} mt-2`} value={blocker} onChange={(x) => setBlocker(x.target.value)} aria-label="Waiting for" placeholder="Or type it (e.g. seal kit from Delhi)" /></div>
    <div><p className="mb-1 text-sm font-semibold">When will it be ready?</p>
      <div className="grid grid-cols-3 gap-2">{choices.map(([t, iso]) => <button key={t} type="button" className={`${chip(ready === iso)} px-1!`} aria-pressed={ready === iso} onClick={() => setReady(iso)}>{t}</button>)}</div>
      <input type="datetime-local" className={`${input} mt-2`} value={ready ? istInput(ready) : ''} onChange={(x) => setReady(fromIstInput(x.target.value) ?? '')} aria-label="Ready at (factory time)" /></div>
    <PhotoInput label="Photos (optional)" kind="work" value={photos} onChange={setPhotos} />
  </Sheet>{pinEl}</>);
}

/** the machine is ready: what fixed it, then the prep checklist */
function ReadySheet({ e, close, done }: { e: MEvent; close: () => void; done: (note: string) => void }) {
  const { person } = useSession(); const { gate, pinEl } = usePinGate(); const [note, setNote] = useState('');
  return (<><Sheet label="Back in work" title={`${e.machine} is ready again`} close={close} footer={<Button big full onClick={() => person && gate(`${e.machine} back from maintenance`, async () => {
    await act('maintenance.end', { machine_id: e.machine_id, maintenance_id: e.id, note: note.trim() || null }, person.id); done(note.trim()); })}>Back from maintenance · PIN</Button>}>
    <p className="text-sm text-slate-600">{e.reason_label}{e.reason ? ` · ${e.reason}` : ''}. Next is the prep checklist.</p>
    <label className="block"><span className="mb-1 block text-sm font-semibold">What fixed it? (optional)</span>
      <input className={input} value={note} onChange={(x) => setNote(x.target.value)} aria-label="What fixed it" placeholder="e.g. New seal, leak test ok" /></label>
  </Sheet>{pinEl}</>);
}

export default function DownCard({ e, logs, parts, now, canWork, canEnd, onLog, onEnd, startLog, link = (form, code) => `/maintenance?machine=${code}&${form}=${code}` }: { e: MEvent; logs: WorkLog[]; parts: PartLog[]; now: number; canWork: boolean; canEnd: boolean; onLog: (l: WorkLog) => void; onEnd: (note: string) => void; startLog?: boolean; /** the address of a form for this machine; from its own screen it closes to that machine's maintenance */ link?: (form: 'part' | 'repair', code: string) => string }) {
  const [sheet, setSheet] = useState<'log' | 'ready' | null>(startLog ? 'log' : null); const [all, setAll] = useState(false);
  const r = readyText(e.expected_at, now); const work = logs.filter((l) => l.work || l.photos.length); const last = work[0];
  // one story, newest first: work, parts, and what the machine waited for
  const story = [...logs.map((l) => ({ at: l.at, by: l.by, id: l.id, t: l.work ?? '', s: [l.blocker === '' ? 'Nothing to wait for' : l.blocker ? `Waiting for: ${l.blocker}` : null, l.expected_at ? `Ready ${mday(l.expected_at)}` : null].filter(Boolean).join(' · '), ph: l.photos })),
    ...parts.map((p) => { const x = partLine(p); return { at: p.at, by: p.by, id: p.id, t: x.title, s: x.sub, ph: [] as string[] }; })].sort((a, z) => z.at.localeCompare(a.at));
  return (<>
    <article aria-label={`${e.machine} in maintenance`} className="surface overflow-hidden rounded-2xl border-l-4 border-red-500 p-4">
      <div className="flex items-start gap-3"><Link href={`/machine?code=${e.machine}`} className="min-w-0 flex-1"><h3 className="text-xl font-bold leading-tight">{e.machine}</h3><p className="font-medium text-slate-800">{e.reason_label}</p></Link>
        <div className="shrink-0 text-right"><p className="text-lg font-bold tabular-nums text-red-700">{downFor(e.started_at, now)}</p><p className="text-xs text-slate-600">down</p></div></div>
      {e.reason && <p className="mt-1 text-sm text-slate-700">{e.reason}</p>}
      <p className="mt-1 text-xs text-slate-600">Since {mday(e.started_at)}{e.started_by ? ` · ${e.started_by}` : ''} · {e.mt_no}</p>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <div className={`rounded-xl p-2.5 ${e.blocker ? 'bg-amber-500/10' : 'bg-slate-500/5'}`}><dt className="text-xs text-slate-600">Waiting for</dt><dd className={`font-semibold ${e.blocker ? 'text-amber-900' : 'text-slate-700'}`}>{e.blocker?.replace(/^Waiting for (a |the )?/i, '').replace(/^./, (c) => c.toUpperCase()) ?? 'Nothing noted'}</dd></div>
        <div className={`rounded-xl p-2.5 ${r?.late ? 'bg-red-500/10' : 'bg-slate-500/5'}`}><dt className="text-xs text-slate-600">Ready</dt><dd className={`font-semibold ${r?.late ? 'text-red-700' : 'text-slate-800'}`}>{r ? r.t.replace(/^Ready /, '') : 'No time yet'}</dd></div></dl>
      {last && !all && <div className="mt-3 flex items-start gap-3"><div className="min-w-0 flex-1 text-sm"><p className="line-clamp-2 text-slate-800">{last.work ?? 'Photos'}</p><p className="text-xs text-slate-600">{[last.by, mday(last.at)].filter(Boolean).join(' · ')}</p></div><LogPhotos paths={last.photos} alt={`${e.machine} work`} max={1} /></div>}
      {all && <ol className="mt-3 space-y-3 border-l-2 border-slate-200 pl-3" aria-label="Work so far">{story.map((x) => <li key={x.id} className="text-sm">
        <p className="text-xs text-slate-600">{[mday(x.at), x.by].filter(Boolean).join(' · ')}</p>{x.t && <p className="font-medium text-slate-900">{x.t}</p>}{x.s && <p className="text-slate-700">{x.s}</p>}<LogPhotos paths={x.ph} alt={`${e.machine} work`} /></li>)}</ol>}
      {story.length > (last ? 1 : 0) && <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="mt-1 min-h-11 text-sm font-semibold text-sky-700">{all ? 'Show less' : `All ${story.length} entries`}</button>}
      {(canWork || canEnd) && <div className="mt-3 grid grid-cols-2 gap-2">
        {canWork && <Button full onClick={() => setSheet('log')}>Work log</Button>}{canEnd && <Button full kind="secondary" onClick={() => setSheet('ready')}>Ready again</Button>}
        {canWork && <><Button full kind="secondary" href={link('part', e.machine)}>Change part</Button><Button full kind="secondary" href={link('repair', e.machine)}>To repair</Button></>}</div>}
    </article>
    {/* outside the card: its glass would trap a full-screen sheet */}
    {sheet === 'log' && <WorkLogSheet e={e} close={() => setSheet(null)} done={(l) => { setSheet(null); onLog(l); }} />}
    {sheet === 'ready' && <ReadySheet e={e} close={() => setSheet(null)} done={(n) => { setSheet(null); onEnd(n); }} />}</>);
}
