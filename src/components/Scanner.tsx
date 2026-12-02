'use client';
// Camera barcode scanner that works on every phone: the browser's own reader where it has one (most Android Chrome),
// otherwise the bundled zxing reader (iPhone Safari/Chrome, Firefox, older Android) — served from our own site, so it works offline.
import { useEffect, useRef, useState } from 'react';
import { scanFeedback } from '@/lib/feedback';
import { normalizeScan } from '@/lib/shortcode';

type Det = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
const FORMATS = ['code_128', 'code_39', 'ean_13', 'qr_code'];
let detectorP: Promise<Det> | null = null;

async function getDetector(): Promise<Det> {
  type BDC = { new (o: { formats: string[] }): Det; getSupportedFormats?: () => Promise<string[]> };
  const native = (window as unknown as { BarcodeDetector?: BDC }).BarcodeDetector;
  if (native) {
    const ok = await native.getSupportedFormats?.().catch(() => [] as string[]);
    if (ok?.includes('code_128')) return new native({ formats: FORMATS.filter((f) => ok.includes(f)) });
  }
  const m = await import('barcode-detector/ponyfill');
  m.prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? '/zxing_reader.wasm' : prefix + path) }, fireImmediately: true });
  return new m.BarcodeDetector({ formats: FORMATS as never });
}

/** Live camera view; calls onCode for every new code read. `paused` stops reading without closing the camera. */
export default function Scanner({ onCode, paused = false, className = '', onNoCamera }: { onCode: (code: string) => unknown; paused?: boolean; className?: string; onNoCamera?: () => void }) {
  const video = useRef<HTMLVideoElement>(null); const onCodeRef = useRef(onCode); const pausedRef = useRef(paused);
  const onNoCameraRef = useRef(onNoCamera); onNoCameraRef.current = onNoCamera;
  onCodeRef.current = onCode; pausedRef.current = paused;
  const [state, setState] = useState<'starting' | 'live' | 'error'>('starting'); const [msg, setMsg] = useState<string | null>(null);
  const [torch, setTorch] = useState<null | boolean>(null); const [flash, setFlash] = useState(false);
  const trackRef = useRef<MediaStreamTrack | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null; let stop = false; let last = ''; let lastAt = 0;
    const canvas = document.createElement('canvas'); const ctx = canvas.getContext('2d', { willReadFrequently: true });
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { onNoCameraRef.current?.(); setState('error'); setMsg('This browser cannot open the camera. Type the code instead.'); return; }
      try {
        detectorP ??= getDetector();
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
        if (stop || !video.current) return;
        const track = stream.getVideoTracks()[0]; trackRef.current = track;
        const caps = (track.getCapabilities?.() ?? {}) as { focusMode?: string[]; torch?: boolean };
        if (caps.focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {});
        if (caps.torch) setTorch(false);
        video.current.srcObject = stream; await video.current.play();
        const det = await detectorP; if (stop) return; setState('live');
        while (!stop) {
          const v = video.current;
          if (!pausedRef.current && v && v.videoWidth && ctx) {
            // read only the band inside the guide box: faster and ignores other labels nearby
            const sw = v.videoWidth * 0.86, sh = v.videoHeight * 0.42, sx = (v.videoWidth - sw) / 2, sy = (v.videoHeight - sh) / 2;
            const scale = Math.min(1, 1400 / sw); canvas.width = Math.round(sw * scale); canvas.height = Math.round(sh * scale);
            ctx.drawImage(v, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
            const codes = await det.detect(canvas).catch(() => [] as { rawValue: string }[]);
            const raw = codes.find((c) => c.rawValue?.trim())?.rawValue.trim(); const code = raw ? normalizeScan(raw) : undefined;
            if (code && (code !== last || Date.now() - lastAt > 2500)) {
              last = code; lastAt = Date.now(); setFlash(true); setTimeout(() => setFlash(false), 250);
              // vibrate to acknowledge the read; a caller that returns { ok: false } (not found / already added) gets the double buzz
              const res = onCodeRef.current(code) as { ok?: boolean } | undefined;
              scanFeedback(res?.ok !== false);
            }
          }
          await new Promise((r) => setTimeout(r, 60));
        }
      } catch (e) {
        setState('error');
        const name = (e as { name?: string }).name;
        if (name === 'NotFoundError' || name === 'OverconstrainedError') onNoCameraRef.current?.();
        setMsg(name === 'NotAllowedError' ? 'Camera is blocked for this site. Allow camera in the browser settings (Site settings → Camera), then reload.'
          : name === 'NotFoundError' ? 'No camera found on this device.' : 'Could not open the camera. Close other apps using it, or type the code instead.');
      }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); trackRef.current = null; };
  }, []);

  return (
    <div className={className}>
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-black">
        <video ref={video} playsInline muted autoPlay className="h-full w-full object-cover" />
        {state === 'live' && <div className={`pointer-events-none absolute inset-x-[7%] top-[29%] h-[42%] rounded-xl border-4 transition-colors ${flash ? 'border-emerald-400 bg-emerald-400/20' : 'border-white/80'}`}>
          <div className="absolute inset-x-3 top-1/2 h-0.5 bg-red-500/80" /></div>}
        {state === 'starting' && <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">Opening camera…</p>}
        {torch !== null && <button type="button" aria-label="Torch" onClick={async () => { const t = !torch; await trackRef.current?.applyConstraints({ advanced: [{ torch: t } as MediaTrackConstraintSet] }).catch(() => {}); setTorch(t); }}
          className={`absolute bottom-3 right-3 h-12 w-12 rounded-full text-xl ${torch ? 'bg-amber-300' : 'bg-black/60 text-white'}`}>🔦</button>}
      </div>
      {state === 'live' && <p className="mt-1 text-center text-xs text-slate-500">Hold the barcode inside the box, about a hand away.</p>}
      {msg && <p className="mt-2 text-sm text-amber-800" role="alert">{msg}</p>}
    </div>
  );
}

/** Full-screen scan-many sheet: camera stays open, every code is handed to onCode, which returns a line to show (ok = added). */
export function ScanSheet({ onCode, onClose, count }: { onCode: (code: string) => { ok: boolean; text: string }; onClose: () => void; count: number }) {
  const [last, setLast] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-950 p-3 text-white" role="dialog" aria-label="Scan pieces">
      <div className="mb-2 flex items-center justify-between"><span className="text-lg font-bold">Scan pieces</span><span className="text-sm text-white/70">{count} in list</span></div>
      <Scanner onCode={(c) => { const r = onCode(c); setLast(r); return r; }} />
      <p className={`mt-3 min-h-14 rounded-xl px-3 py-3 text-lg font-semibold ${!last ? 'text-white/60' : last.ok ? 'bg-emerald-600' : 'bg-amber-600'}`} role="status">{last?.text ?? 'Point at a barcode. Each piece is added as soon as it is read.'}</p>
      <button onClick={onClose} className="mt-auto h-14 w-full rounded-2xl bg-white text-lg font-semibold text-slate-900">Done ({count})</button>
    </div>
  );
}
