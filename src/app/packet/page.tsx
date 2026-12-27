'use client';
// One packet (PKT-21): what is in it, its label and contents list. Open to everyone, also Laser and Polish (owner 27-12-2026: /boxes is not).
// ?id=<id> or ?no=PKT-21 · &print=label | list
import { Suspense } from 'react';
import Vault from '@/components/boxes/Vault';

export default function PacketPage() { return <Suspense><Vault packet /></Suspense>; }
