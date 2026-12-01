'use client';
// Hand-off of the pieces to print as barcode labels (kept in sessionStorage for the /labels page).
export interface LabelItem { no: string; barcode: string | null; line2?: string; code?: string | null }
export function openLabels(items: LabelItem[], router: { push: (u: string) => void }) {
  try { sessionStorage.setItem('pearl-labels', JSON.stringify(items)); } catch { /* storage blocked: nothing to print */ }
  router.push('/labels');
}
export function readLabels(): LabelItem[] {
  try { return JSON.parse(sessionStorage.getItem('pearl-labels') ?? '[]'); } catch { return []; }
}
