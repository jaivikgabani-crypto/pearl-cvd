// "Crop the blocks of this photo" (owner 24-12-2026): asked for by the save of a batch / continuation / start, or on the batch page.
// The cropper sits in the app shell (CropHost), so it stays open when the form that asked for it closes after its save.
import type { PeHint } from './peNames';
export interface CropPhoto { id: string; path: string; kind: string; taken_at: string; cycle_no?: number | null }
export interface CropJob { batchId: string; batchNo: string | null; hint?: PeHint; machine: string | null; run: string | null; photos: CropPhoto[];
  /** the cycle the photos show, when the asker knows it (else worked out from the time of the photo) */ cycle?: number;
  /** asked right after a save: "Skip" instead of "Close" */ after?: boolean }
type L = (j: CropJob) => void; let host: L | null = null;
export const onCropJob = (f: L) => { host = f; return () => { if (host === f) host = null; }; };
export const offerCrop = (j: CropJob) => { if (j.photos.length) host?.(j); };
/** after which crops were saved: the page that shows them asks again */
const saved = new Set<(batchId: string) => void>();
export const onCropsSaved = (f: (batchId: string) => void) => { saved.add(f); return () => { saved.delete(f); }; };
export const cropsSaved = (batchId: string) => saved.forEach((f) => f(batchId));
/** who may crop (owner 24-12-2026: "operators also: who makes batches can use this tool"); the server checks the same (0161) */
export const mayCrop = (can: (c: string) => boolean) => can('floor.load_batch') || can('stock.purchase');
