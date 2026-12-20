// Excel import templates (owner 20-12-2026). Each column list is used for the .xlsx template AND for reading the uploaded file.
import { sheetDate, type Template, type TemplateCol } from './xlsx';

export const SIZE_GROUPS = ['10x10', '15x15', '20x20'];

/** Purchase → Seeds / Blocks. Same first five columns as "Paste from Excel" (weight, L, W, H, lot). */
export const PURCHASE_COLS: TemplateCol[] = [
  { key: 'weight', header: 'Weight (ct)', required: true, aliases: ['ct', 'cts', 'weight', 'wt'], note: 'Weight of the piece in carats, decimals with a dot.', width: 13 },
  { key: 'length', header: 'Length (mm)', aliases: ['L', 'length'], note: 'Length in mm.', width: 13 },
  { key: 'width', header: 'Width (mm)', aliases: ['W', 'width'], note: 'Width in mm.', width: 13 },
  { key: 'height', header: 'Height (mm)', aliases: ['H', 'height', 'thickness'], note: 'Height (thickness) in mm. Needed for seeds: the size band is picked from it.', width: 13 },
  { key: 'lot', header: 'Lot no', aliases: ['lot', 'lot no.', 'lotno'], note: "Supplier's lot code, e.g. S10. Also used to name bulk-imported photos (S10-0001.jpg).", width: 10 },
  { key: 'group', header: 'Size group', aliases: ['size family', 'size', 'group'], list: SIZE_GROUPS, note: 'Seed size group. Blank = the Size family chosen on the screen.', width: 12 },
  { key: 'color', header: 'Colour', aliases: ['color'], note: 'Colour code as in the app (e.g. WHITE). Blank = WHITE.', width: 10 },
  { key: 'stress', header: 'Stress', aliases: ['stress type'], note: 'Stress code as in the app (e.g. T2). Blank = T2.', width: 9 },
  { key: 'date', header: 'Purchase date', aliases: ['date'], note: 'DD-MMM-YYYY. The first filled date sets the purchase date on the screen (one date per purchase).', width: 15 },
];

export function purchaseTemplate(kind: 'seed' | 'block', todayIso: string): Template {
  const d = sheetDate(todayIso);
  return {
    file: `pearl_purchase_${kind === 'block' ? 'blocks' : 'seeds'}_template.xlsx`, sheet: kind === 'block' ? 'Blocks' : 'Seeds',
    title: `Pearl CVD · Purchase ${kind === 'block' ? 'blocks' : 'seeds'} import`, cols: PURCHASE_COLS,
    examples: [[1.33, 11.05, 9.53, 1.46, 'S10', '10x10', 'WHITE', 'T2', d], [2.05, 15.1, 15.05, 1.8, 'S10', '15x15', 'WHITE', 'T2', d]],
    notes: ['One row per piece, in the order you want the piece numbers given.', 'Supplier, site, price and the purchase photo are chosen on the screen.'],
  };
}

/** Laser → Receive PKT of a final chocolate: one row per grid cell, matched by Cell. */
export const PKT_COLS: TemplateCol[] = [
  { key: 'cell', header: 'Cell', required: true, aliases: ['cell no', 'cell #'], note: 'Grid cell number of the chocolate (already filled in).', width: 8 },
  { key: 'piece', header: 'Piece', aliases: ['piece no'], note: 'Piece in that cell, for checking only (not imported).', width: 16 },
  { key: 'weight', header: 'Cts', required: true, aliases: ['ct', 'weight', 'weight (ct)'], note: 'Weight of the block after the laser, in carats. Blank = not filled (enter it in the app or mark broken).', width: 9 },
  { key: 'length', header: 'L', aliases: ['length', 'length (mm)'], note: 'Length in mm.', width: 9 },
  { key: 'width', header: 'W', aliases: ['width', 'width (mm)'], note: 'Width in mm.', width: 9 },
  { key: 'height', header: 'H', aliases: ['height', 'height (mm)'], note: 'Height in mm. The size band is picked from it.', width: 9 },
];

export function pktTemplate(pieceNo: string, cells: { cell_no: number; piece_no: string | null }[]): Template {
  return {
    file: `${pieceNo}_receive_template.xlsx`, sheet: 'Cells', title: `Pearl CVD · Laser receive (PKT) · ${pieceNo}`, cols: PKT_COLS,
    examples: [[cells[0]?.cell_no ?? 1, cells[0]?.piece_no ?? '', 0.62, 6.51, 6.48, 1.32]],
    rows: cells.map((c) => [c.cell_no, c.piece_no ?? '']),
    notes: ['The rows below the example are the real cells of this chocolate: fill Cts, L, W, H on each.'],
  };
}
