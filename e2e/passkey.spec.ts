// PR 163 with made-up data and Chromium's virtual fingerprint reader: the real browser answers go through the real verifier.
// Run like screens.spec.ts (E2E_MOCK=1, app built with the mock address).
import { type CDPSession, expect, type Page, test } from '@playwright/test';
import { verifyAssertion, verifyRegistration, unb64u } from '../src/lib/passkey/webauthn';
import { BOOT, mockServer, openAs, PIN, SAVED } from './mock/data';

test.skip(!process.env.E2E_MOCK, 'needs an app built for made-up data (E2E_MOCK=1)');
test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: 'block', bypassCSP: true });

/** the server: a personal (or shared) phone of the Test Admin, and the five passkey routes with real checks */
async function server(page: Page, base: string, mode: 'personal' | 'shared') {
  await mockServer(page, base);
  const me = 'p-admin', keys = new Map<string, { spki: string; count: number }>(), seen: string[] = [];
  let n = 0;
  await page.route('**/rest/v1/rpc/device_bootstrap', (route) => route.fulfill({ json: { ...BOOT, device: { ...BOOT.device, mode, person_id: mode === 'personal' ? me : null } } }));
  await page.route('**/rest/v1/rpc/passkey_status', (route) => route.fulfill({ json: mode === 'shared' ? { eligible: false, armed: false, credentials: [] }
    : { eligible: true, armed: true, person_id: me, device_id: 'dev', credentials: [...keys].map(([id, k]) => ({ id, credential_id: id, public_key_spki: k.spki, sign_count: k.count })) } }));
  await page.route('**/rest/v1/rpc/open_person_session', (route) => route.fulfill({ json: route.request().postDataJSON().p_pin === PIN ? { ok: true, role: 'admin' } : { ok: false, error: 'WRONG_PIN', tries_left: 4 } }));
  await page.route('**/api/passkey/*', async (route) => {
    const step = new URL(route.request().url()).pathname.split('/').pop()!; const b = route.request().postDataJSON(); seen.push(step);
    const want = () => ({ challenge: JSON.parse(new TextDecoder().decode(unb64u(b.clientDataJSON))).challenge as string, origin: new URL(base).origin, rpId: new URL(base).hostname });
    if (step.endsWith('start')) return route.fulfill({ json: { challenge: Buffer.from(`challenge-${++n}-0123456789abcdef`).toString('base64url'), person_id: me, person_name: 'Test Admin', rp_id: new URL(base).hostname } });
    if (step === 'register-finish') { const r = await verifyRegistration({ attestationObject: unb64u(b.attestationObject), clientDataJSON: unb64u(b.clientDataJSON), ...want() });
      keys.set(r.credentialId, { spki: r.publicKeySpki, count: r.signCount }); return route.fulfill({ json: { id: r.credentialId, credential_id: r.credentialId, public_key_spki: r.publicKeySpki, sign_count: r.signCount } }); }
    if (step === 'auth-finish') { const k = keys.get(b.credentialId)!; const r = await verifyAssertion({ publicKeySpki: k.spki, signCount: k.count, authenticatorData: unb64u(b.authenticatorData), clientDataJSON: unb64u(b.clientDataJSON), signature: unb64u(b.signature), ...want() });
      k.count = r.signCount; return route.fulfill({ json: { ok: true, role: 'admin' } }); }
    return route.fulfill({ json: { ok: true } });
  });
  return { seen, keys };
}
async function reader(page: Page) {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  return { fails: () => cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false }) };
}
const shot = async (page: Page, name: string) => { if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` }); };
const chrome = async (page: Page) => { await expect(page.locator('header')).toHaveCount(0); await expect(page.getByRole('navigation')).toHaveCount(0); };
async function turnOn(page: Page) {
  await openAs(page, 'admin', 'light', '/more');
  await page.getByRole('button', { name: /Turn on Face ID/ }).first().click();
  await expect(page.getByText('Test Face ID')).toBeVisible();
}
const signOut = async (page: Page) => { await page.getByRole('button', { name: 'Sign out', exact: true }).last().click(); await expect(page.getByRole('main', { name: 'Locked' })).toBeVisible(); };
/** a sign-off: send a gas cylinder */
async function send(page: Page) {
  await page.goto('/cylinders?send');
  await page.getByLabel('Cylinder 1').selectOption('ct-ch4'); await page.getByLabel('Quantity 1').fill('2');
  await page.getByRole('button', { name: /sign with PIN/ }).click();
}

test('turn on, lock screen with no app around it, unlock, sign off', async ({ page, baseURL }) => {
  const s = await server(page, baseURL!, 'personal'); await reader(page);
  await turnOn(page); expect(s.keys.size).toBe(1); await shot(page, 'passkey-settings');
  await signOut(page); await chrome(page);
  await expect(page.getByRole('heading', { name: 'Test Admin' })).toBeVisible(); await expect(page.getByLabel('PIN')).toHaveCount(0); await shot(page, 'lock-light');
  await page.emulateMedia({ colorScheme: 'dark' }); await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await shot(page, 'lock-dark');
  await page.getByRole('button', { name: 'Unlock with Face ID' }).click();
  await expect(page.locator('header')).toBeVisible(); expect(s.seen).toContain('auth-finish');
  await send(page);
  await expect(page.getByText('Sent for refilling', { exact: true })).toBeVisible();
  expect(SAVED.filter((x) => x.kind === 'cylinder.issue')).toHaveLength(1);
});

test('two failed tries on the lock screen, then the PIN on the same screen', async ({ page, baseURL }) => {
  await server(page, baseURL!, 'personal'); const r = await reader(page);
  await turnOn(page); await signOut(page); await r.fails();
  const unlock = page.getByRole('button', { name: 'Unlock with Face ID' });
  await unlock.click(); await expect(page.getByText('Face ID did not work. Try again.')).toBeVisible();
  await unlock.click(); await expect(page.getByLabel('PIN')).toBeVisible(); await chrome(page); await shot(page, 'lock-pin');
  await page.getByLabel('PIN').fill(PIN); await expect(page.locator('header')).toBeVisible();
});

test('a sign-off the reader refuses falls back to the PIN pad', async ({ page, baseURL }) => {
  await server(page, baseURL!, 'personal'); const r = await reader(page);
  await turnOn(page); await r.fails(); await send(page);
  const confirm = page.getByRole('button', { name: 'Confirm with Face ID' });
  await expect(confirm).toBeEnabled(); await page.waitForTimeout(600); await shot(page, 'signoff-bio');
  await confirm.click();
  if (await confirm.isVisible()) await confirm.click().catch(() => {});
  await page.getByLabel('PIN').fill(PIN); await expect(page.getByText('Sent for refilling', { exact: true })).toBeVisible();
});

test('a shared floor phone never shows or asks anything biometric', async ({ page, baseURL }) => {
  const s = await server(page, baseURL!, 'shared'); await reader(page);
  await openAs(page, 'admin', 'light', '/more');
  await expect(page.getByText('Appearance')).toBeVisible(); await page.waitForTimeout(800);
  await expect(page.getByText(/Face ID|Fingerprint|Biometric/i)).toHaveCount(0);
  await send(page); await expect(page.getByLabel('PIN')).toBeVisible();
  expect(s.seen).toEqual([]);
});

/** the phone's prompt that is never answered (an iPhone prompt left behind), counted; `answer()` brings the real one back */
async function hang(page: Page) {
  await page.evaluate(() => { const w = window as unknown as { asked: number; answer: () => void }; const real = navigator.credentials.get.bind(navigator.credentials); w.asked = 0;
    w.answer = () => { navigator.credentials.get = real; }; navigator.credentials.get = () => { w.asked++; return new Promise<null>(() => {}); }; });
  return { asked: () => page.evaluate(() => (window as unknown as { asked: number }).asked), answer: () => page.evaluate(() => (window as unknown as { answer: () => void }).answer()) };
}

test('Settings: one biometric action at a time, a second tap does nothing', async ({ page, baseURL }) => {
  const s = await server(page, baseURL!, 'personal'); await reader(page); await turnOn(page);
  const prompt = await hang(page);
  await page.getByRole('button', { name: /Test Face ID/ }).dblclick(); await expect(page.getByText('Waiting…')).toBeVisible();
  await page.getByRole('button', { name: /Remove Face ID/ }).click(); await page.waitForTimeout(500);
  expect(await prompt.asked(), 'one prompt only').toBe(1);
  await expect(page.getByRole('button', { name: /Remove Face ID/ })).toBeVisible(); expect(s.seen).not.toContain('remove');
});

test('a prompt that is never answered does not wedge the lock screen', async ({ page, baseURL }) => {
  const s = await server(page, baseURL!, 'personal'); await reader(page); await turnOn(page); await signOut(page);
  const prompt = await hang(page); const unlock = page.getByRole('button', { name: 'Unlock with Face ID' });
  await unlock.click(); await expect(page.getByRole('button', { name: 'Unlocking…' })).toBeDisabled();
  // back in the app and still no answer: the screen is free again
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('Face ID was closed. Try again.')).toBeVisible(); await expect(unlock).toBeEnabled();
  // left with "Use PIN" while it hangs, then back
  await unlock.click(); await page.getByRole('button', { name: 'Use PIN' }).click(); await expect(page.getByLabel('PIN')).toBeVisible();
  await page.getByRole('button', { name: 'Use Face ID' }).click(); await expect(unlock).toBeEnabled();
  expect(await prompt.asked()).toBe(2); await prompt.answer();
  await unlock.click(); await expect(page.locator('header')).toBeVisible();
  expect(s.seen.filter((x) => x === 'auth-start').length, 'a new challenge after each dropped try').toBeGreaterThanOrEqual(3);
});
