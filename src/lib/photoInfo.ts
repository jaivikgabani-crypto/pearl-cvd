// What the viewer's Info panel says about a photo (PR 162). Callers fill it from what they already hold: nothing here reads the database.
export interface PhotoInfo { title?: string; process?: string | null; at?: string | null; by?: string | null; machine?: string | null;
  /** Pearl Exim code first (peText) */ batch?: string | null; details?: { k: string; v: string }[]; note?: string | null }

/** a photo of one piece or lot: what it shows, when, and whose it is (`label` leads with its Pearl Exim code) */
export const itemInfo = (what: string, label: string, caption: string, at?: string | null): PhotoInfo => ({ title: caption, at: at ?? null, details: [{ k: what, v: label }] });

export const infoMoment = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
