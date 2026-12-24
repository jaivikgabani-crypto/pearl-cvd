'use client';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { type CropJob, mayCrop, onCropJob } from '@/lib/cropJob';
import { isOwner } from '@/lib/desk';
import { useSession } from '@/lib/session';

// loaded only when somebody crops
const BlockCropper = dynamic(() => import('@/components/BlockCropper'), { ssr: false });
export default function CropHost() {
  const { can, person, boot, online } = useSession(); const [job, setJob] = useState<{ j: CropJob; k: number } | null>(null);
  const path = usePathname();   // a label page opened from "Cycle started" comes first: the cropper waits behind it, ready when the person is back
  const ok = online && mayCrop(can) && !isOwner(person, boot);
  useEffect(() => onCropJob((j) => { if (ok) setJob({ j, k: Date.now() }); }), [ok]);
  return job && <BlockCropper key={job.k} job={job.j} hidden={path.startsWith('/labels')} onClose={() => setJob(null)} />;
}
