'use client';
// The pieces per row from a plotting photo (0162, 24-12-2026): the block finder counts by itself first. Told a wrong total it would bend the
// rows to fit it, so the number of pieces is only compared afterwards, never given to it.
import { findBlocks, findPixels, freeCanvas, openPhoto } from './blockImage';
import { originalPhoto } from './photos';

export async function readRows(photo: { id: string; path: string }): Promise<number[]> {
  const blob = await originalPhoto(photo); if (!blob) throw new Error('The full photo could not be loaded. Set the rows by hand.');
  const c = await openPhoto(blob); let img; try { img = findPixels(c).img; } finally { freeCanvas(c); }
  const f = await findBlocks({ img, rows: null, total: 0 }); const rows = f[0]?.rows;
  if (!rows?.length) throw new Error('No rows found on this photo. Set them by hand.');
  return rows;
}
