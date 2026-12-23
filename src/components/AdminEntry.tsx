'use client';
// "Polish cannot enter it? Admin entry": the small link and its reason box. The reason is kept in the log (admin_overrides).
import { useState } from 'react';
import { Button } from '@/components/ui';

export default function AdminEntry({ who, link, onReason }: { who: string; link: string; onReason: (why: string) => void }) {
  const [ask, setAsk] = useState(false); const [why, setWhy] = useState('');
  if (!ask) return <button type="button" onClick={() => setAsk(true)} className="min-h-11 w-full text-sm font-medium text-slate-600 underline">{link}</button>;
  return (
    <div className="space-y-2 rounded-2xl bg-white p-4 shadow-sm"><label className="block text-sm font-medium" htmlFor="admin-why">Why can {who} not enter it?</label>
      <input id="admin-why" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={140} placeholder={`e.g. ${who} on leave today`} className="min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3" />
      <div className="grid grid-cols-2 gap-2"><Button kind="secondary" onClick={() => setAsk(false)}>Back</Button><Button disabled={!why.trim()} onClick={() => onReason(why.trim())}>Enter for {who}</Button></div></div>);
}
