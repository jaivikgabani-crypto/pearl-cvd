'use client';
// Storage boxes and what is in them: Admin, Owner and Shift Incharge only (owner 27-12-2026, AppShell). A packet has its own page: /packet.
import { Suspense } from 'react';
import Vault from '@/components/boxes/Vault';

export default function BoxesPage() { return <Suspense><Vault /></Suspense>; }
