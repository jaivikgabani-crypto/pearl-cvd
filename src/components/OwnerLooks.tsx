'use client';
// The owner only looks (0149; audit 25-12-2026: a link still opened forms for them that the server refuses at the end). One card in place of the form.
import { Button } from '@/components/ui';
import { isOwner } from '@/lib/desk';
import { useSession } from '@/lib/session';

/** is the signed-in person the owner? */
export function useIsOwner(): boolean { const { person, boot } = useSession(); return isOwner(person, boot); }
export default function OwnerLooks({ what, back }: { /** "Issue to laser" */ what: string; back?: () => void }) {
  return (
    <section role="note" className="surface space-y-3 rounded-2xl p-5" aria-label="Only to look at">
      <p className="text-lg font-semibold text-slate-900">{what} is done by the floor or an Admin</p>
      <p className="text-sm text-slate-700">The owner&apos;s sign-in only looks: nothing can be saved from here.</p>
      {back && <Button kind="secondary" full onClick={back}>Back</Button>}
    </section>);
}
