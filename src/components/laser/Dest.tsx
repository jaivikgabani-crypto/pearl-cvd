'use client';
// Where blocks and seeds go after the laser, each on its own (0157, 0179): Polish waits for the approval of an Admin or a Shift Incharge first,
// who also chooses the side; the Lab Office Vault confirms with its own PIN.
import { type Dest as To } from '@/lib/laserSend';
import type { Kind } from '@/lib/laserLot';
import type { Staff } from '@/lib/staff';

const WORD: Record<Kind, string> = { blocks: 'Blocks', seeds: 'Seeds' };
export default function Dest({ kinds, go, setGo, no, admin, approvers, approver, setApprover }: { kinds: Kind[]; go: Partial<Record<Kind, To>>; setGo: (k: Kind, d: To) => void; /** why a kind cannot go to polish */ no: Partial<Record<Kind, string | null>>;
  /** who receives in the Lab Office */ admin: string | null; approvers: Staff[]; approver: string; setApprover: (id: string) => void }) {
  const box = (on: boolean) => `min-h-16 rounded-2xl border-2 px-3 py-2 text-left disabled:opacity-60 ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white'}`;
  const sub = (on: boolean) => `block text-xs ${on ? 'text-slate-300' : 'text-slate-600'}`; const polish = kinds.some((k) => go[k] === 'polish');
  return (
    <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm" aria-label="Send to">
      {kinds.map((k) => { const l = kinds.length > 1 ? `Send the ${k} to` : 'Send to'; return <div key={k} className="space-y-2">
        <h2 className="font-semibold">{l}</h2>
        <div className="grid grid-cols-2 gap-2" role="group" aria-label={l}>
          <button type="button" aria-pressed={go[k] === 'polish'} disabled={!!no[k]} onClick={() => setGo(k, 'polish')} className={box(go[k] === 'polish')}><span className="block font-semibold">Polish</span><span className={sub(go[k] === 'polish')}>after approval</span></button>
          <button type="button" aria-pressed={go[k] === 'lab'} onClick={() => setGo(k, 'lab')} className={box(go[k] === 'lab')}><span className="block font-semibold">Lab Office Vault</span><span className={sub(go[k] === 'lab')}>{admin ? `${admin} confirms` : 'Lab Office confirms'}</span></button>
        </div>
        {no[k] && <p className="text-sm text-amber-900">{kinds.length > 1 ? `${WORD[k]}: ` : ''}{no[k]}</p>}
      </div>; })}
      {polish && <div className="space-y-2"><h2 className="font-semibold">Who approves it?</h2>
        {approvers.length ? <div className="flex flex-wrap gap-2" role="group" aria-label="Who approves it">{approvers.map((a) => (
          <button key={a.id} type="button" aria-pressed={approver === a.id} onClick={() => setApprover(a.id)} className={`min-h-12 rounded-xl border-2 px-3 py-1 text-left text-sm font-semibold ${approver === a.id ? 'border-sky-600 bg-sky-50 text-sky-900' : 'border-slate-200 bg-white'}`}>{a.name}<span className="block text-xs font-normal text-slate-600">{a.role === 'admin' ? 'Admin' : 'Shift Incharge'}</span></button>))}</div>
          : <p className="text-sm text-amber-900">No other Admin or Shift Incharge is active: add one in Admin → People.</p>}
        <p className="text-sm text-slate-600">If they are away, any other Shift Incharge or Admin can approve it with their PIN.</p></div>}
    </section>);
}
