'use client';
// "To receive" (owner 11-12-2026; two-stage 19-12-2026, 0132): stock handed to me waits here until I accept it with my PIN,
// or Reject / Mismatch with a reason (the stock then goes back to the sender). ?h=<handover id> (from /scan) opens that one first.
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import Incoming from '@/components/Incoming';
import IssueHistory from '@/components/IssueHistory';
import { Loading, Page } from '@/components/ui';

function Inner() {
  const focus = useSearchParams().get('h');
  return <Page title="To receive" sub="Check each piece and its carats, then accept with your PIN"><Incoming focus={focus} showOthers /><IssueHistory title="Recent history" /></Page>;
}

export default function Receive() { return <Suspense fallback={<Loading text="Loading…" />}><Inner /></Suspense>; }
