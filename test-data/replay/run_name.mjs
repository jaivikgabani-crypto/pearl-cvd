// Start cycle: the run name is at the top of the form, filled in (machine / month + run no. - year), and can be changed
// (owner 10-12-2026: "the batch always has the run name ... attached to the machine number"). Needs PE01 ready and batch P1078 waiting.
import * as E from './engine.mjs';
import { execFileSync } from 'node:child_process';
const q = (sql) => execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-qAt', '-c', sql], { encoding: 'utf8' }).trim();
const P = await E.floorPhone('runname', new Date()); const { page } = P;
await E.as(P, 'Jaivik'); await E.onlineSession(P, 'Jaivik');
await E.openMachine(P, 'PE01');
await page.getByRole('button', { name: /^Start cycle/ }).first().click({ timeout: 20000 });
const r = page.getByRole('radio', { name: 'Batch P1078' }); if (await r.waitFor({ timeout: 3000 }).then(() => true, () => false)) await r.check();
const box = page.getByRole('textbox', { name: 'Run name' });
const pre = await box.inputValue({ timeout: 15000 }).catch(() => '');
const top = await page.evaluate(() => { const i = document.querySelector('input[aria-label="Run name"]'); const t = document.querySelector('input[type=datetime-local]'); return !!i && !!t && !i.closest('details') && (i.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING) > 0; });
E.check('RUNNAME', 'Run name is at the top of Start cycle (not under More details), filled in', top && /^PE01\/[A-Z]{3}\d{2}-\d{2}$/.test(pre), pre);
await page.screenshot({ path: 'screenshots/START_run_name.png' });
await E.startCycle(P, 'PE01', { when: new Date(Date.now() - 3600e3), runNo: 'PE01/DEC09-26', batchNo: 'P1078', where: 'run name test', reopen: false }).catch((e) => E.check('RUNNAME', 'start cycle', false, String(e).slice(0, 120)));
let row = ''; for (let i = 0; i < 30 && !row; i++) { await page.waitForTimeout(1000); row = q("select c.run_no from cycles c join batches b on b.id=c.batch_id where b.batch_no='P1078' and c.status='running'"); }
E.check('RUNNAME', 'the cycle is saved with the run name typed', row === 'PE01/DEC09-26', row);
await P.browser.close(); process.exit(0);
