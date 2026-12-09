// Device sign-in without an email (owner 09-12-2026): a device signs in with a simple user name or a mobile number.
// The sign-in system needs an email underneath, so we keep one that is never shown or mailed: <id>@pearl-cvd.local.
// Devices made earlier with a real email still sign in with it (anything with an @ is used as is).
export const LOGIN_DOMAIN = 'pearl-cvd.local';

/** "98250 12345" / "+91 98250-12345" → "9825012345"; "Laser Phone 1" → "laser-phone-1" */
export function normLogin(raw: string): string {
  const t = raw.trim();
  if (/^\+?[\d\s-]{10,16}$/.test(t)) { const d = t.replace(/\D/g, ''); return d.length > 10 ? d.slice(-10) : d; }
  return t.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9._-]/g, '');
}
export const isMobile = (id: string) => /^\d{10}$/.test(id);
/** what the sign-in system gets */
export const loginEmail = (raw: string) => (raw.includes('@') ? raw.trim().toLowerCase() : `${normLogin(raw)}@${LOGIN_DOMAIN}`);
/** what people see: the user name / mobile, or the old email for devices made before */
export const loginShown = (email: string | null | undefined) => (!email ? null : email.endsWith(`@${LOGIN_DOMAIN}`) ? email.slice(0, -LOGIN_DOMAIN.length - 1) : email);
/** null when fine, else what is wrong */
export function loginProblem(raw: string): string | null {
  if (raw.includes('@')) return null;
  const id = normLogin(raw);
  if (/^\d+$/.test(id) && id.length !== 10) return 'A mobile number needs 10 digits.';
  if (id.length < 3) return 'Use at least 3 letters or numbers.';
  return null;
}
