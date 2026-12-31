'use client';
// Every QR code that is printed (owner 27-12-2026): one pure black vector path, sharp edges, no grey and no image, so the Brother QL-820NWB prints it at full
// speed without its slow halftone pass. Modules next to each other in a row are one rectangle: no hairlines between them. Keep `value` short (labels.ts):
// fewer modules = larger ones. Drawn at once, not after an effect: Print never waits for it.
import { useMemo } from 'react';
import { create } from 'qrcode/lib/core/qrcode';

/** white around every code on a Brother label, built into the picture, so no layout, rule or word can come nearer (owner 31-12-2026) */
export const LABEL_QUIET_MM = 2;
/** the error correction of a label: H (30 % of the code may be lost) while the code stays small (versions 1 and 2, every short code of ours), else Q */
export const labelLevel = (value: string): 'H' | 'Q' => (create(value, { errorCorrectionLevel: 'H' }).version <= 2 ? 'H' : 'Q');

/** the dark modules as one path, `margin` modules of white around them (a scanner needs that rim) */
export function qrPath(value: string, margin: number, level: 'M' | 'Q' | 'H' = 'M'): { d: string; size: number } {
  const { size: n, data } = create(value, { errorCorrectionLevel: level }).modules; let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (!data[y * n + x]) continue; const from = x; while (x < n && data[y * n + x]) x++; d += `M${from + margin} ${y + margin}h${x - from}v1h${from - x}z`; }
  return { d, size: n + 2 * margin };
}
/** a label's code: `mm` is the whole white square, `quiet` mm of it on every side stay white */
export function labelQr(value: string, mm: number, quiet = LABEL_QUIET_MM) {
  const level = labelLevel(value); const n = create(value, { errorCorrectionLevel: level }).modules.size;
  return { level, ...qrPath(value, (quiet * n) / (mm - 2 * quiet), level) };
}
export default function Qr({ value, className = '', mm, margin = 1, quiet, label }: { value: string; /** said instead of the value, for a code that is a secret */ label?: string; className?: string; /** width and height on paper */ mm?: number; margin?: number; /** a Brother label: white rim in mm, strong error correction */ quiet?: number }) {
  const { d, size } = useMemo(() => (quiet && mm ? labelQr(value, mm, quiet) : qrPath(value, margin)), [value, margin, mm, quiet]);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className={`block shrink-0 ${className}`} role="img" aria-label={label ?? `QR code ${value}`} data-qr={label ? undefined : value} shapeRendering="crispEdges"
      style={{ ...(mm ? { width: `${mm}mm`, height: `${mm}mm` } : {}), opacity: 1, printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
      <rect width={size} height={size} fill="#ffffff" /><path d={d} fill="#000000" /></svg>);
}
