'use client';
// The line that says whether the typed work is safe on the server (0179), with "Save progress"; and the choice when another phone changed it too.
import { clock, type DraftState, type ServerDraft } from '@/lib/serverDraft';

const SAYS: Record<DraftState, string> = { loading: 'Opening the saved work…', clean: 'Typed work is saved for every phone. No PIN.', unsaved: 'Not saved yet…', saving: 'Saving…', saved: 'Progress saved', offline: 'No server answer: kept on this phone, sent when it is back', conflict: '', closed: 'This job is finished. What you typed here is not sent.' };
export default function WorkDraft({ d }: { d: Pick<ServerDraft<object>, 'state' | 'at' | 'by' | 'other' | 'save' | 'useTheirs' | 'keepMine'> }) {
  if (d.state === 'conflict' && d.other) return (
    <div role="alert" className="space-y-2 rounded-2xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-300">
      <p><b>{d.other.by ?? 'Another phone'} changed this work{d.other.at ? ` at ${clock(d.other.at)}` : ''}.</b> Your entries on this phone are different. Which should stay?</p>
      <div className="grid grid-cols-2 gap-2"><button type="button" onClick={d.useTheirs} className="min-h-12 rounded-xl btn-liquid px-3 font-semibold">Use {d.other.by ? `${d.other.by}’s` : 'theirs'}</button>
        <button type="button" onClick={d.keepMine} className="min-h-12 rounded-xl border border-amber-300 bg-white px-3 font-semibold text-slate-900">Keep mine</button></div>
    </div>);
  const warn = d.state === 'offline' || d.state === 'closed';
  return (
    <div data-keep-kb className={`flex h-14 items-center justify-between gap-2 rounded-xl px-3 py-1 text-sm ${warn ? 'bg-amber-50 text-amber-900' : 'bg-slate-500/5 text-slate-700'}`}>
      {/* one height whatever it says (owner 29-12-2026): a longer line must not push the form down while someone types */}
      <span role="status" className="line-clamp-2">{d.state === 'clean' && d.at ? `Saved work opened · ${d.by ? `${d.by}, ` : ''}${clock(d.at)}` : d.state === 'saved' && d.at ? `Progress saved · ${clock(d.at)}` : SAYS[d.state]}</span>
      {d.state !== 'closed' && <button type="button" onClick={() => void d.save()} disabled={d.state === 'saving' || d.state === 'loading'} className="press min-h-11 shrink-0 px-2 font-semibold text-slate-900 underline disabled:opacity-50">Save progress</button>}
    </div>);
}
