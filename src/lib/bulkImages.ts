// Bulk image import (owner 20-12-2026): photos named by piece number (1.jpg, 03.jpeg, "1 (1).jpg", B (3).png) or carrying the
// piece / lot code are matched to the pieces of a purchase or batch and renamed to the standard <LOT_OR_BATCH>-<PIECE>.jpg.
import { readZip } from './zip';

export interface ImageTarget { key: string; no: number; code: string; label?: string; name: string }   // name = standard file name, no extension
export interface ImageMatch { id: string; file: File; target: string | null; how: 'code' | 'number' | 'none' }

export const IMAGE_EXT = /\.(jpe?g|png|heic|heif|webp)$/i;
const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** A safe standard file name: letters, digits and single dashes (S10-0001, B-PE04-MAY01-26-01). */
export const standardName = (...parts: (string | number | null | undefined)[]) =>
  parts.filter((p) => p != null && p !== '').map(String).join('-').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);

/** The piece number in a file name: "1.jpg" 1 · "03.jpeg" 3 · "1 (1).jpg" 1 (a copy) · "B (3).png" 3 · "piece 12.webp" 12; none → null. */
export function fileNumber(name: string): number | null {
  let stem = name.replace(/^.*[\\/]/, '').replace(IMAGE_EXT, '').trim();
  const copy = stem.match(/^(.*\d)\s*\(\d+\)$/);                         // "1 (1)" / "12(2)": a second copy of photo 1 / 12
  if (copy) stem = copy[1];
  const nums = stem.match(/\d+/g);
  return nums ? Number(nums[nums.length - 1]) : null;
}

/** Match each file to one target: a file name holding a target's code or standard name wins, else its number. */
export function matchImages(files: File[], targets: ImageTarget[]): ImageMatch[] {
  const byNo = new Map(targets.map((t) => [t.no, t]));
  const codes = targets.map((t) => ({ t, keys: [flat(t.name), flat(t.code)].filter((k) => k.length >= 3) }))
    .sort((a, b) => Math.max(...b.keys.map((k) => k.length), 0) - Math.max(...a.keys.map((k) => k.length), 0));
  return files.map((file, i) => {
    const f = flat(file.name.replace(/^.*[\\/]/, '').replace(IMAGE_EXT, ''));
    const byCode = codes.find((c) => c.keys.some((k) => f === k || (f.endsWith(k) && !/\d$/.test(f.slice(0, f.length - k.length)) && /\D/.test(k))));
    if (byCode) return { id: `${i}`, file, target: byCode.t.key, how: 'code' as const };
    const n = fileNumber(file.name); const t = n != null ? byNo.get(n) : undefined;
    return { id: `${i}`, file, target: t?.key ?? null, how: t ? 'number' as const : 'none' as const };
  });
}

/** Keys picked by more than one file. */
export function duplicateTargets(m: ImageMatch[]): Set<string> {
  const seen = new Map<string, number>(); for (const x of m) if (x.target) seen.set(x.target, (seen.get(x.target) ?? 0) + 1);
  return new Set([...seen].filter(([, n]) => n > 1).map(([k]) => k));
}

const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' };
/** Picked files → image files; a .zip is opened and its images taken out (folders and hidden __MACOSX files skipped). */
export async function expandFiles(files: File[]): Promise<{ images: File[]; skipped: string[] }> {
  const images: File[] = []; const skipped: string[] = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name) || f.type === 'application/zip' || f.type === 'application/x-zip-compressed') {
      try {
        for (const e of await readZip(await f.arrayBuffer())) {
          const base = e.name.replace(/^.*\//, '');
          if (e.name.includes('__MACOSX') || base.startsWith('.')) continue;
          if (!IMAGE_EXT.test(base)) { skipped.push(base); continue; }
          images.push(new File([e.data as BlobPart], base, { type: MIME[base.split('.').pop()!.toLowerCase()] ?? 'image/jpeg' }));
        }
      } catch { skipped.push(f.name); }
    } else if (IMAGE_EXT.test(f.name) || f.type.startsWith('image/')) images.push(f);
    else skipped.push(f.name);
  }
  return { images, skipped };
}
