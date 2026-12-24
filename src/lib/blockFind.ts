// the block finder for one photo; loaded only by the worker and, where a worker cannot run, by the cropper itself
import { type Box, detect, detectAuto, type Found, type Pixels } from './plateDetect';

export interface FindJob { img: Pixels; rows: number[] | null; total: number; box?: Box | null }
/** rows known → one answer; only the number → one, or two to choose from */
export function find(j: FindJob): Found[] {
  if (j.rows?.length) { const f = detect(j.img, j.rows, j.box); return f ? [{ ...f, rows: j.rows }] : []; }
  return detectAuto(j.img, j.total)?.options ?? [];
}
