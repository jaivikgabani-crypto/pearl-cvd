'use client';
// An action only a plain Admin signs (never the owner), also on the phone of someone else: the Admin picks their name and enters their own PIN.
import { type ReactNode, useState } from 'react';
import SignOff from '@/components/SignOff';
import { isOwner } from '@/lib/desk';
import { useSession } from '@/lib/session';
import { isPlainAdmin } from '@/lib/sop';

/** `may`: an Admin can sign here. `ask(title, run)`: run gets the Admin's id for signed_by */
export function useAdminPin() {
  const { person, boot } = useSession(); const [job, setJob] = useState<{ title: string; run: (admin: string) => Promise<void> | void; detail?: ReactNode } | null>(null);
  const self = isPlainAdmin(person, boot); const may = !!person && !isOwner(person, boot) && (self || !!boot?.people.some((p) => p.role === 'admin' && !p.owner && p.has_pin));
  const adminEl = job && person ? <SignOff title={`${job.title} (Admin)`} detail={job.detail} allowOther={!self} allowedRoles={['admin']} onCancel={() => setJob(null)} onSigned={async (who) => { await job.run(who.id); setJob(null); }} /> : null;
  return { may, askAdmin: (title: string, run: (admin: string) => Promise<void> | void, detail?: ReactNode) => setJob({ title, run, detail }), adminEl };
}
