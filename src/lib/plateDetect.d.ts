export type Pt = [number, number];
/** a corner cut off: how far along the side to the previous / next corner (0..1); 0 = not cut */
export type Cut = 0 | [number, number];
export interface Pixels { data: Uint8ClampedArray | Uint8Array; width: number; height: number }
export type Box = [number, number, number, number];
export interface Found { /** 4 corners per block (top left, top right, bottom right, bottom left), row by row */ quads: Pt[][]; cuts: Cut[][]; /** 0..1: how clear the weakest side was */ conf: number[]; score: number; size: number; angle: number; rows?: number[] }
/** rows known. null = nothing found */
export function detect(img: Pixels, rows: number[], box?: Box | null): Found | null;
/** only the number of pieces known: one answer when sure, else two to choose from */
export function detectAuto(img: Pixels, total: number): { options: (Found & { rows: number[] })[]; sure: boolean } | null;
/** the longest side the finder works on; larger pictures are shrunk first */
export const MAX_INPUT: number;
export function shrink(img: Pixels, max?: number): { img: Pixels; k: number };
