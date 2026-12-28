// When to stop asking for the face or finger and show the PIN (owner, PR 163).
export const BIO_TRIES = 2;
/** a refusal this fast on an attempt nobody tapped for means the phone would not open the prompt: nobody failed anything */
export const BLOCKED_MS = 700;

export interface Fail { auto: boolean; ms: number }
/** failures so far after one more; a blocked automatic attempt does not count */
export const countFail = (fails: number, f: Fail) => (f.auto && f.ms < BLOCKED_MS ? fails : fails + 1);
export const pinNow = (fails: number) => fails >= BIO_TRIES;

/** what the phone calls it */
export function bioName(ua: string): 'Face ID' | 'Fingerprint' | 'biometrics' {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'Face ID';
  return /Android/i.test(ua) ? 'Fingerprint' : 'biometrics';
}

/** biometrics are for the one person of a personal phone, on the phone they were set up on */
export function passkeyFor<K extends { deviceId: string; personId: string }>(k: K | null | undefined,
  device: { id: string; mode?: string; person_id?: string | null } | null | undefined): K | null {
  return k && device?.mode === 'personal' && k.deviceId === device.id && k.personId === device.person_id ? k : null;
}
/** may this signer use the phone's biometric? Only the person signed in, who is the person enrolled; anyone else types their own PIN */
export const mayUseBio = (k: { personId: string } | null, whoId: string, meId: string | undefined) => !!k && whoId === meId && whoId === k.personId;
