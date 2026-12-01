'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

export default function Scan() {
  const router = useRouter(); const video = useRef<HTMLVideoElement>(null);
  const [q, setQ] = useState(''); const [msg, setMsg] = useState<string | null>(null); const [live, setLive] = useState(false);
  useEffect(() => {
    let stream: MediaStream | null = null; let stop = false;
    const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    if (!BD || !navigator.mediaDevices) { setMsg('Camera scanning is not available on this browser. Type the number below.'); return; }
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!video.current) return; video.current.srcObject = stream; await video.current.play(); setLive(true);
        const det = new BD({ formats: ['code_128', 'qr_code', 'ean_13'] });
        while (!stop) {
          const codes = await det.detect(video.current).catch(() => []);
          if (codes[0]?.rawValue) { stop = true; navigator.vibrate?.(80); router.push(`/piece?q=${encodeURIComponent(codes[0].rawValue)}`); break; }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch { setMsg('Could not open the camera. Allow camera access, or type the number below.'); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [router]);
  return (
    <main className="mx-auto max-w-md space-y-4 p-4">
      <h1 className="text-xl font-bold">Scan a piece</h1>
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-black">
        <video ref={video} playsInline muted className="h-full w-full object-cover" />
        {live && <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 bg-red-500/80" />}
      </div>
      {msg && <p className="text-sm text-amber-800">{msg}</p>}
      <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) router.push(`/piece?q=${encodeURIComponent(q.trim())}`); }} className="flex gap-2">
        <input className="h-12 flex-1 rounded-xl border border-slate-300 px-3" placeholder="Code (S3684 / B3462 / C527), barcode or number" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="h-12 rounded-xl bg-slate-900 px-5 font-semibold text-white">Open</button>
      </form>
    </main>
  );
}
