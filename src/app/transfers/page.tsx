'use client';
// History of every issue and receipt: laser, polish, dept transfers, to the owner, and the old Kodllin slips (owner 09-12-2026; paged on the server
// with packets and approvals 27-12-2026, 0179). Read only.
import IssueHistory from '@/components/IssueHistory';
import { Page } from '@/components/ui';
import { useSession } from '@/lib/session';

export default function Transfers() {
  const { can } = useSession();
  if (!can('reports.view') && !can('admin.manage')) return <Page title="Transfers & issues"><p className="text-slate-600">Only the owner and admin can see this history.</p></Page>;
  return <Page title="Transfers & issues" sub="Issues and receives, each newest first"><IssueHistory /></Page>;
}
