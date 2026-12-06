// Polish section (owner 05-12-2026) on a phone: issue seeds / blocks from stock to polish with the side per piece
// (job growth side; a thin seed plate defaults to both sides; one block changed to seed side), one PIN → At polish →
// receive heights one at a time (one held) → pieces back in stock with the new heights; history on the piece page.
// Uses temporary pieces E2EP/…; removes everything afterwards.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { sql } from './db_apply.mjs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const stamp = Date.now(); const email = `e2ep-${stamp}@test.pearl.local`; const password = `T${stamp}x!`;
const results = []; const check = (name, ok, extra = '') => { results.push(ok); console.log(ok ? 'PASS' : 'FAIL', name, extra); };
let page, userId, seqBefore; const t0 = new Date().toISOString();
try {
  seqBefore = await sql(`select kind, last_value from number_sequences where scope = '' and kind in ('polish_job')`);
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (error) throw error; userId = u.user.id;
  await sql(`do $$ declare masma uuid := (select id from sites where code='MASMA'); begin
    insert into devices(auth_user_id, site_id, label) values ('${userId}', masma, 'E2EP phone');
    insert into people(name, role, home_site_id, pin_hash) values ('E2EP Lab', 'supervisor', masma, extensions.crypt('4444', extensions.gen_salt('bf', 6)));
    insert into blocks(block_no, barcode, site_id, weight, length, width, height, status) values
      ('E2EP/B/1', '3999999951', masma, 1.1, 10, 10, 1.50, 'available'), ('E2EP/B/2', '3999999952', masma, 1.2, 10, 10, 1.60, 'available');
    insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('E2EP/S/1', '1999999951', masma, 0.3, 10, 10, 0.80, 'available');
  end $$;`);

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  page = await ctx.newPage(); page.on('pageerror', (e) => console.log('pageerror', e.message));
  const pin = async (d) => { const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last(); await box.waitFor(); await box.fill(d); await page.waitForTimeout(150); };
  const card = async (title) => { const c = page.getByRole('alertdialog', { name: new RegExp(title) }); const ok = await c.waitFor({ timeout: 5000 }).then(() => true, () => false); if (ok) await c.click().catch(() => {}); return ok; };
  const syncWait = async () => {
    await page.waitForTimeout(300);
    await page.waitForFunction(async () => {
      const db = await new Promise((ok) => { const r = indexedDB.open('pearl-cvd'); r.onsuccess = () => ok(r.result); });
      const n = await new Promise((ok) => { const g = db.transaction('outbox').objectStore('outbox').index('status').count('pending'); g.onsuccess = () => ok(g.result); });
      db.close(); if (n) window.dispatchEvent(new Event('pearl-sync')); return n === 0;
    }, null, { timeout: 60000, polling: 1000 });
    const bad = await sql(`select kind, error from sync_inbox where device_id in (select id from devices where label = 'E2EP phone') and status <> 'applied'`);
    if (bad.length) console.log('SYNC NOT APPLIED', JSON.stringify(bad));
  };
  const heights = async (what, vals) => {   // one piece at a time; 'hold:<reason>' holds that piece
    for (const v of vals) {
      if (String(v).startsWith('hold:')) { await page.getByRole('button', { name: /^Hold this piece/ }).click(); await page.getByLabel('Hold reason').fill(v.slice(5)); await page.getByRole('button', { name: 'Hold', exact: true }).click(); }
      else { const box = page.getByLabel(new RegExp(`^${what} piece \\d+$`)); await box.fill(String(v)); await box.press('Enter'); }
      await page.waitForTimeout(150);
    }
  };

  await page.goto('http://localhost:3000/setup');
  await page.getByLabel('Device email').fill(email); await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in device' }).click();
  await page.getByRole('button', { name: /E2EP Lab/ }).click(); await pin('4444');
  await page.waitForTimeout(2500);

  // 1. Polish in the bottom bar → Issue
  check('bottom bar has "Polish"', await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Polish' }).isVisible());
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Polish' }).click();
  await page.getByRole('heading', { name: 'Polish', exact: true }).waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Issue' }).click();
  const pick = async (q) => { await page.getByLabel('Search pieces').fill(q); await page.getByRole('button').filter({ hasText: q }).first().click(); };
  await pick('E2EP/B/1'); await pick('E2EP/B/2'); await pick('E2EP/S/1');
  check('3 stock pieces picked; the thin seed plate defaults to both sides', await page.getByText('3 pcs · 2 × growth side, 1 × both sides').isVisible());
  await page.getByRole('group', { name: 'Side for B999999952' }).getByRole('button', { name: 'Seed' }).click();
  check('block 2 changed to seed side → "1 × growth side, 1 × seed side, 1 × both sides"', await page.getByText('3 pcs · 1 × growth side, 1 × seed side, 1 × both sides').isVisible());
  await page.getByRole('button', { name: /Send 3 pcs to polish · PIN/ }).click();
  check('"Given to" is required', await page.getByRole('alert').filter({ hasText: 'Choose who takes it' }).isVisible());
  await page.getByLabel('Given to').selectOption({ label: 'E2EP Lab' });
  await page.screenshot({ path: 'scripts/.shots/polish-issue.png', fullPage: true });
  await page.getByRole('button', { name: /Send 3 pcs to polish · PIN/ }).click(); await page.getByText(/Taken by E2EP Lab · handed over by E2EP Lab/).waitFor(); await pin('4444');
  check('big card: "Sent to polish · 3 pcs · …"', await page.getByRole('alertdialog').getByText(/3 pcs · 1 × growth side, 1 × seed side, 1 × both sides/).isVisible().catch(() => false) || await card('Sent to polish'));
  await page.getByRole('alertdialog').click().catch(() => {}); await syncWait();
  const r1 = (await sql(`select (select string_agg(status, ',' order by block_no) from blocks where block_no like 'E2EP/%') b, (select status from seeds where seed_no = 'E2EP/S/1') s,
    (select job_no from polish_jobs where issued_by in (select id from people where name = 'E2EP Lab')) j,
    (select string_agg(side, ',' order by cell_no) from polish_job_pieces where job_id in (select id from polish_jobs where issued_by in (select id from people where name = 'E2EP Lab'))) sides`))[0];
  check('server: pieces at polish, job PJ/…, sides growth/seed/both', r1.b === 'at_polish,at_polish' && r1.s === 'at_polish' && /^PJ\/\d{4}$/.test(r1.j ?? '') && r1.sides === 'growth,seed,both', JSON.stringify(r1));

  // 2. At polish list → receive
  await page.goto('http://localhost:3000/polish');
  const row = page.getByRole('region', { name: 'At polish' }).getByRole('button').filter({ hasText: r1.j ?? 'PJ/' });
  await row.waitFor({ timeout: 15000 });
  check('At polish: "PJ/… · stock · 3 pcs" with "1 × growth side, 1 × seed side, 1 × both sides · E2EP Lab"', await row.getByText(/· stock · 3 pcs$/).isVisible() && await row.getByText('1 × growth side, 1 × seed side, 1 × both sides · E2EP Lab').isVisible());
  await page.screenshot({ path: 'scripts/.shots/polish-board.png', fullPage: true });
  await row.click(); await page.getByText('Entering piece 1').waitFor({ timeout: 10000 });
  check('receive: piece 1 shows "Growth side · B999999951"', await page.getByText('Growth side · B999999951').isVisible());
  await heights('Height after polish', ['1.40']);
  check('receive: "Piece 1 saved" note; piece 2 shows "Seed side"', await page.getByRole('status').filter({ hasText: 'Piece 1 saved · 1.40 mm' }).isVisible() && await page.getByText(/^Seed side · /).isVisible());
  await heights('Height after polish', ['hold:chip', '0.70']);
  await page.screenshot({ path: 'scripts/.shots/polish-receive.png', fullPage: true });
  await page.getByRole('button', { name: /Receive 2 pcs from polish · PIN/ }).click(); await pin('4444');
  check('big card: "Received from polish"', await card('Received from polish')); await page.getByRole('button', { name: 'Later' }).click({ timeout: 3000 }).catch(() => {});
  await syncWait();
  const r2 = (await sql(`select (select string_agg(status || ' ' || height, ',' order by block_no) from blocks where block_no like 'E2EP/%') b, (select status || ' ' || height from seeds where seed_no = 'E2EP/S/1') s`))[0];
  check('server: back in stock: block 1 at 1.40, block 2 (held) unchanged 1.60, seed at 0.70', r2.b === 'available 1.40,available 1.60' && r2.s === 'available 0.70', JSON.stringify(r2));

  // 2b. a job sent by mistake: cancel it (reason required) → the block is back in stock
  await page.goto('http://localhost:3000/polish'); await page.getByRole('button', { name: 'Issue' }).click();
  await pick('E2EP/B/1'); await page.getByLabel('Given to').selectOption({ label: 'E2EP Lab' });
  await page.getByRole('button', { name: /Send 1 pcs to polish · PIN/ }).click(); await page.getByText(/Taken by E2EP Lab/).waitFor(); await pin('4444');
  await card('Sent to polish'); await syncWait();
  await page.goto('http://localhost:3000/polish');
  const row2 = page.getByRole('region', { name: 'At polish' }).getByRole('button').filter({ hasText: '· stock · 1 pc' }).filter({ hasText: 'E2EP Lab' });
  await row2.waitFor({ timeout: 15000 }); await row2.click();
  await page.getByRole('button', { name: /Cancel this job/ }).click();
  check('cancel: needs a reason', await page.getByRole('button', { name: 'Cancel job · PIN' }).isDisabled());
  await page.getByLabel('Cancel reason').fill('wrong piece'); await page.getByRole('button', { name: 'Cancel job · PIN' }).click(); await pin('4444');
  check('big card: "Polish job cancelled"', await card('Polish job cancelled'));
  await syncWait();
  const r3 = (await sql(`select (select status from blocks where block_no = 'E2EP/B/1') b, (select string_agg(status || ':' || coalesce(cancel_reason, '-'), ',' order by issued_at) from polish_jobs where issued_by in (select id from people where name = 'E2EP Lab')) j`))[0];
  check('server: job cancelled (wrong piece), block back in stock', r3.b === 'available' && r3.j === 'received:-,cancelled:wrong piece', JSON.stringify(r3));

  // 3. back from polish list + piece history
  await page.goto('http://localhost:3000/polish');
  check('"Back from polish" lists the job (2 pcs · 1 held)', await page.getByRole('region', { name: 'Back from polish' }).getByText(/2 pcs · 1 held/).first().waitFor({ timeout: 15000 }).then(() => true, () => false));
  await page.goto('http://localhost:3000/piece?q=' + encodeURIComponent('E2EP/B/1'));
  await page.getByText('Polished').first().waitFor({ timeout: 15000 }).catch(() => {});
  check('piece page: "Sent to polish" and "Polished growth side: 1.50 → 1.40 mm"', await page.getByText('Sent to polish').first().isVisible() && await page.getByText(/Polished growth side: 1\.50 → 1\.4/).first().isVisible());
  await browser.close();
} catch (e) { console.log('ERROR', e.message); results.push(false); if (page) await page.screenshot({ path: 'scripts/.shots/polish-error.png', fullPage: true }).catch(() => {}); }
finally {
  try {
    await sql(`do $$ declare ppl uuid[] := array(select id from people where name like 'E2EP %'); begin
      delete from audit_log where at >= '${t0}'::timestamptz and (device_id in (select id from devices where label='E2EP phone') or person_id = any(ppl));
      delete from photos where entity_type = 'polish_job' and entity_id in (select id from polish_jobs where issued_by = any(ppl));
      delete from polish_job_pieces where job_id in (select id from polish_jobs where issued_by = any(ppl)); delete from polish_jobs where issued_by = any(ppl);
      delete from piece_events where piece_id in (select id from seeds where seed_no like 'E2EP/%' union select id from blocks where block_no like 'E2EP/%');
      delete from blocks where block_no like 'E2EP/%'; delete from seeds where seed_no like 'E2EP/%';
      delete from sync_inbox where device_id in (select id from devices where label = 'E2EP phone');
      delete from person_sessions where person_id = any(ppl); delete from people where id = any(ppl); delete from devices where label = 'E2EP phone';
    end $$;`);
    await sql(`delete from audit_log where at >= '${t0}'::timestamptz and person_id is null and device_id is null and table_name in ('seeds','blocks','people','devices','photos','polish_jobs','polish_job_pieces')`);
    for (const s of seqBefore ?? []) await sql(`update number_sequences set last_value = ${s.last_value} where kind = '${s.kind}' and scope = ''`);
    if (seqBefore && !seqBefore.length) await sql(`delete from number_sequences where kind = 'polish_job' and scope = ''`);   // made by this run
  } catch (e) { console.log('cleanup error', e.message); }
  if (userId) await admin.auth.admin.deleteUser(userId);
}
const pass = results.filter(Boolean).length; console.log(`\n${pass} passed, ${results.length - pass} failed`); process.exit(results.every(Boolean) ? 0 : 1);
