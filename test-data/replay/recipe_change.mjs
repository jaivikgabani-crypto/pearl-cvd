// Change the recipe while a cycle runs (owner 10-12-2026): the machine page shows the running recipe; Change recipe → pick →
// PIN → the batch has the new recipe and the change is logged (from, to, who, note) and listed on the machine.
// Needs a running machine (RUN_MACHINE, default PE01).
import * as E from './engine.mjs';
import { execFileSync } from 'node:child_process';
const q = (sql) => execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-qAt', '-c', sql], { encoding: 'utf8' }).trim();
const code = process.env.RUN_MACHINE || 'PE01';
const P = await E.floorPhone('recipechange', new Date()); const { page } = P;
await E.as(P, 'Jaivik'); await E.onlineSession(P, 'Jaivik');
await E.go(P, `/machine?code=${code}`);
const badge = page.getByLabel(/^Recipe /).first();
E.check('RECIPE', 'running machine shows which recipe is running', await badge.waitFor({ timeout: 20000 }).then(() => true, () => false), await badge.getAttribute('aria-label').catch(() => ''));
await page.getByRole('button', { name: 'Change recipe' }).click();
await page.getByRole('radio', { name: 'Main Run' }).click();
await page.getByLabel('Reason for recipe change').fill('growth slow');
await page.getByRole('button', { name: 'Change to Main Run' }).click(); await E.signAs(page, 'Jaivik');
await page.getByText('Tap anywhere to close').click().catch(() => {});
await page.getByText(/not synced yet/).first().waitFor({ timeout: 5000 }).catch(() => {});
// the 'not synced' note clears on the next floor refresh (60 s poll), same as every floor action
const synced = await page.getByText(/not synced yet/).waitFor({ state: 'detached', timeout: 75000 }).then(() => true, () => false);
E.check('RECIPE', 'the change syncs (no entry left on the phone)', synced);
let row = ''; for (let i = 0; i < 30 && !row.includes('Main Run'); i++) { await page.waitForTimeout(1000);
  row = q(`select (select name from recipes where id = rc.to_recipe_id)||'|'||coalesce(rc.note,'')||'|'||(select name from people where id = rc.person_id)||'|'||(select name from recipes r join batches b on b.recipe_id = r.id where b.id = rc.batch_id)
    from recipe_changes rc join machines m on m.id = rc.machine_id where m.code = '${code}' order by rc.created_at desc limit 1`); }
E.check('RECIPE', 'change saved: batch now Main Run, logged with reason and who', /^Main Run\|growth slow\|Jaivik[^|]*\|Main Run$/.test(row), row);
await page.reload(); await page.getByLabel('Recipe Main Run').first().waitFor({ timeout: 20000 }).catch(() => {});
const list = page.getByRole('list', { name: 'Recipe changes this cycle' });
E.check('RECIPE', 'machine page lists the change (→ Main Run · growth slow)', /Main Run.*growth slow/.test(await list.innerText().catch(() => '')), (await list.innerText().catch(() => '')).replace(/\s+/g, ' '));
await page.screenshot({ path: 'screenshots/RECIPE_change.png' });
await P.browser.close(); process.exit(0);
