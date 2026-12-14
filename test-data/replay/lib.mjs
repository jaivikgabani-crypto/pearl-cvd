// Shared helpers for the real-batch replay. Runs ONLY against the local Supabase stack (127.0.0.1:54321/54322) — never production.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

export const DB = process.env.REPLAY_DB ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
export const APP = process.env.REPLAY_APP ?? 'http://localhost:3000';
const env = Object.fromEntries(fs.readFileSync('.env.replay', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
if (!/127\.0\.0\.1|localhost/.test(env.NEXT_PUBLIC_SUPABASE_URL) || !/127\.0\.0\.1|localhost/.test(DB)) throw new Error('replay must run against a LOCAL database');
export const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

/** run SQL locally; returns rows as objects */
export function sql(q) {
  const out = execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', `select coalesce(json_agg(t), '[]') from (${q}) t`], { encoding: 'utf8' });
  return JSON.parse(out.trim());
}
export function exec(q) { execFileSync('psql', [DB, '-v', 'ON_ERROR_STOP=1', '-q', '-c', q], { encoding: 'utf8' }); }

export const STAFF = JSON.parse(fs.readFileSync(new URL('./staff.json', import.meta.url), 'utf8'));
export const pinOf = (name) => { const s = STAFF.find((x) => x.name === name); if (!s) throw new Error('no staff ' + name); return s.pin; };

/** sheet date "28-09-26" + "12:02 AM" → Date in IST (+05:30) */
export function ist(d, t = '12:00 AM') {
  const [dd, mm, yy] = d.split(/[-/.]/).map(Number); const m = t.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  let h = Number(m[1]); const min = Number(m[2]); const ap = (m[3] || '').toUpperCase();
  if (ap === 'PM' && h < 12) h += 12; if (ap === 'AM' && h === 12) h = 0;
  return new Date(`20${String(yy).padStart(2, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}T${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:00+05:30`);
}

export const results = [];
export function check(id, name, ok, extra = '') { results.push({ id, name, ok, extra }); console.log(ok === 'GAP' ? 'GAP ' : ok ? 'PASS' : 'FAIL', id, name, extra ? '· ' + String(extra).slice(0, 300) : ''); }

const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
export const PHOTO = 'test-data/replay/.photo.jpg'; fs.writeFileSync(PHOTO, jpeg);

/** A phone (Pixel-class 390-ish wide) or desktop session signed in as a device. Browser timezone = IST like the plant. */
export async function phone({ label = 'Replay phone', desktop = false, at } = {}) {
  const email = `replay-${label.replace(/\W/g, '').toLowerCase()}-${Date.now()}@test.pearl.local`; const password = `R${Date.now()}x!`;
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error;
  exec(`insert into devices(auth_user_id, site_id, label) select '${u.user.id}', id, '${label}' from sites where code = 'MASMA'`);
  const browser = await chromium.launch(fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {});
  const vp = desktop ? { viewport: { width: 1440, height: 900 } } : { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } };
  const ctx = await browser.newContext({ ...vp, timezoneId: 'Asia/Kolkata', locale: 'en-IN', ...(process.env.NO_SW ? { serviceWorkers: 'block' } : {}) });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  if (at) await page.clock.install({ time: at });
  await page.goto(`${APP}/setup`);
  await page.getByLabel('Device user name or mobile number').fill(email); await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await page.getByRole('button', { name: /Gopal/ }).waitFor({ timeout: 30000 });
  const P = { browser, ctx, page, label, deviceUser: u.user.id };
  P.deviceId = sql(`select id from devices where label = '${label}' order by created_at desc limit 1`)[0].id;
  return P;
}

/** type a PIN in the PIN box that is open now */
export async function pin(page, who) { const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); await box.waitFor({ timeout: 15000 }); await box.fill(pinOf(who)); await page.waitForTimeout(200); }

/** wait until the outbox is empty; returns rows that did not apply on the server */
export async function syncWait(P, timeout = 90000) {
  const { page } = P; await page.waitForTimeout(300);
  await page.waitForFunction(async () => {
    const db = await new Promise((ok) => { const r = indexedDB.open('pearl-cvd'); r.onsuccess = () => ok(r.result); });
    const n = await new Promise((ok) => { const g = db.transaction('outbox').objectStore('outbox').index('status').count('pending'); g.onsuccess = () => ok(g.result); });
    db.close(); if (n) window.dispatchEvent(new Event('pearl-sync')); return n === 0;
  }, null, { timeout, polling: 1000 });
  return sql(`select kind, error, device_time from sync_inbox where device_id = '${P.deviceId}' and status <> 'applied' order by received_at`);
}

/** set the phone clock to a sheet time (the clock keeps running from there) */
export async function clockTo(P, at) { await P.page.clock.setSystemTime(at); }
export async function shot(page, name, full = false) { await page.screenshot({ path: `screenshots/${name}.png`, fullPage: full }).catch(() => {}); return `screenshots/${name}.png`; }
