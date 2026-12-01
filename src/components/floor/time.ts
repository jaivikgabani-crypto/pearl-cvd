// <input type="datetime-local"> helpers (phone clock is IST on the floor).
export const toLocalInput = (d: Date) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60_000); return z.toISOString().slice(0, 16); };
export const fromLocalInput = (v: string) => new Date(v);
