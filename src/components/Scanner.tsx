'use client';
// Camera barcode scanner that works on every phone: the browser's own reader where it has one (most Android Chrome),
// otherwise the bundled zxing reader (iPhone Safari/Chrome, Firefox, older Android) — served from our own site, so it works offline.
import { useEffect, useRef, useState } from 'react';
import { scanFeedback } from '@/lib/feedback';
import { normalizeScan } from '@/lib/shortcode';
import OpenJobCard from '@/components/OpenJobCard';
import ScanChoice, { type ScanReply } from '@/components/ScanChoice';

type Det = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
// only what our labels use: the QR (new labels) and Code 128 (older labels) — fewer formats = faster reads
const FORMATS = ['qr_code', 'code_128'];
let detectorP: Promise<Det> | null = null;

/** Load the reader (and the zxing wasm on iPhone) ahead of time, so the first scan does not wait for it. */
export function warmScanner(): Promise<Det> { return (detectorP ??= getDetector().catch((e) => { detectorP = null; throw e; })); }

async function getDetector(): Promise<Det> {
  type BDC = { new (o: { formats: string[] }): Det; getSupportedFormats?: () => Promise<string[]> };
  const native = (window as unknown as { BarcodeDetector?: BDC }).BarcodeDetector;
  if (native) {
    const ok = await native.getSupportedFormats?.().catch(() => [] as string[]);
    if (ok?.includes('qr_code')) return new native({ formats: FORMATS.filter((f) => ok.includes(f)) });
  }
  const m = await import('barcode-detector/ponyfill');
  m.prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? '/zxing_reader.wasm' : prefix + path) }, fireImmediately: true });
  return new m.BarcodeDetector({ formats: FORMATS as never });
}

/** Live camera view; calls onCode for every new code read. `paused` stops reading without closing the camera. */
export default function Scanner({ onCode, paused = false, className = '', onNoCamera }: { onCode: (code: string, raw: string) => unknown; paused?: boolean; className?: string; onNoCamera?: () => void }) {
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
        void warmScanner();
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
        if (stop || !video.current) { stream.getTracks().forEach((t) => t.stop()); return; }   // closed while the phone was still asking
        const track = stream.getVideoTracks()[0]; trackRef.current = track;
        const caps = (track.getCapabilities?.() ?? {}) as { focusMode?: string[]; torch?: boolean };
        if (caps.focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {});
        if (caps.torch) setTorch(false);
        video.current.srcObject = stream; await video.current.play();
        const det = await warmScanner(); if (stop) return; setState('live');
        // Read every new camera frame (no fixed wait). Small crops are decoded much faster than the full picture:
        // even frames → a square around the centre (the label QR), odd frames → a wide band (older 1D barcodes).
        let k = 0;
        const nextFrame = () => new Promise<void>((r) => { const v = video.current as (HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => void }) | null;
          if (v?.requestVideoFrameCallback) v.requestVideoFrameCallback(() => r()); else requestAnimationFrame(() => r()); });
        while (!stop) {
          const v = video.current;
          if (!pausedRef.current && v && v.videoWidth && ctx) {
            const W = v.videoWidth, H = v.videoHeight; const square = k++ % 2 === 0;
            const sw = square ? Math.min(W, H) * 0.8 : W * 0.86, sh = square ? sw : H * 0.42, sx = (W - sw) / 2, sy = (H - sh) / 2;
            const scale = Math.min(1, (square ? 640 : 960) / sw); canvas.width = Math.round(sw * scale); canvas.height = Math.round(sh * scale);
            ctx.drawImage(v, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
            const codes = await det.detect(canvas).catch(() => [] as { rawValue: string }[]);
            const raw = codes.find((c) => c.rawValue?.trim())?.rawValue.trim(); const code = raw ? normalizeScan(raw) : undefined;
            if (raw && code && (code !== last || Date.now() - lastAt > 2500)) {
              last = code; lastAt = Date.now(); setFlash(true); setTimeout(() => setFlash(false), 250);
              // vibrate to acknowledge the read; a caller that returns { ok: false } (not found / already added) gets the double buzz
              const res = (await onCodeRef.current(code, raw)) as { ok?: boolean } | undefined; lastAt = Date.now();
              scanFeedback(res?.ok !== false);
            }
          }
          await nextFrame();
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
        {state === 'live' && <div className={`pointer-events-none absolute left-1/2 top-1/2 aspect-square h-[80%] -translate-x-1/2 -translate-y-1/2 rounded-2xl border-4 transition-colors ${flash ? 'border-emerald-400 bg-emerald-400/20' : 'border-white/80'}`}>
          </div>}
        {state === 'starting' && <p className="absolute inset-0 flex items-center justify-center text-sm text-white/80">Opening camera…</p>}
        {torch !== null && <button type="button" aria-label="Torch" onClick={async () => { const t = !torch; await trackRef.current?.applyConstraints({ advanced: [{ torch: t } as MediaTrackConstraintSet] }).catch(() => {}); setTorch(t); }}
          className={`absolute bottom-3 right-3 h-12 w-12 rounded-full text-xl ${torch ? 'bg-amber-300' : 'bg-black/60 text-white'}`}>🔦</button>}
      </div>
      {state === 'live' && <p className="mt-1 text-center text-xs text-slate-500">Hold the label QR code inside the box.</p>}
      {msg && <p className="mt-2 text-sm text-amber-800" role="alert">{msg}</p>}
    </div>
  );
}

/** Full-screen scan-many sheet: camera stays open, every label is handed to onCode as it was read; it answers with a line to show (ok = added), or
 *  with the pieces the label can mean, and then waits until one is tapped. */
export function ScanSheet({ onCode, onClose, count, title = 'Scan pieces' }: { onCode: (raw: string) => ScanReply | Promise<ScanReply>; onClose: () => void; count?: number; title?: string }) {
  const [last, setLast] = useState<ScanReply | null>(null); const [busy, setBusy] = useState(false);
  const show = (r: ScanReply) => { setLast(r); if (r.done) onClose(); return r; };
  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-slate-950 p-3 text-white" role="dialog" aria-label={title}>
      <div className="mb-2 flex items-center justify-between"><span className="text-lg font-bold">{title}</span>{count != null && <span className="text-sm text-white/70">{count} in list</span>}</div>
      <Scanner paused={busy || !!last?.choose} onCode={async (_, raw) => { setBusy(true); try { return show(await onCode(raw)); } finally { setBusy(false); } }} />
      <p className={`mt-3 min-h-14 break-words rounded-xl px-3 py-3 text-lg font-semibold ${busy || !last ? 'text-white/60' : last.ok ? 'bg-emerald-700' : 'bg-amber-700'}`} role="status">{busy ? 'Checking the label…' : last?.text ?? 'Point at a label. It is read as soon as it is in the box.'}</p>
      {last?.job && <div className="mt-3"><OpenJobCard j={last.job} /></div>}
      {last?.choose && <ScanChoice options={last.choose} onPick={(o) => show(o.pick())} onClose={() => setLast(null)} />}
      <button onClick={onClose} className="mt-auto h-14 w-full shrink-0 rounded-2xl bg-white text-lg font-semibold text-slate-900">{count != null ? `Done (${count})` : 'Close'}</button>
    </div>
  );
}
