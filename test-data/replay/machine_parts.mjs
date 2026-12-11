// Machine parts register (owner 11-12-2026, 0105/0106): serials per machine from the owner's Excel, picked when a part is
// replaced (old → removed, new → fitted), sent for repair (at repair) and back (fitted again), full serial history.
import * as E from './engine.mjs';
import { execFileSync } from 'node:child_process';
const q = (sql) => execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-qAt', '-c', sql], { encoding: 'utf8' }).trim();
const P = await E.floorPhone('parts', new Date()); const { page } = P;
await E.as(P, 'Gopal'); await E.onlineSession(P, 'Gopal');
const body = async () => (await page.locator('main').innerText()).replace(/\s+/g, ' ');
const waitDb = async (sqlText, ok, tries = 30) => { for (let i = 0; i < tries; i++) { const r = q(sqlText); if (ok(r)) return r; await page.waitForTimeout(1000); } return q(sqlText); };
const reg = (s) => q(`select coalesce(m.code,'') || '|' || p.slot || '|' || p.status from machine_parts p left join machines m on m.id = p.machine_id where p.serial = '${s}' and p.deleted_at is null order by p.updated_at desc limit 1`);

// 1. one machine's parts from the Excel
await E.go(P, '/maintenance?machine=PE04');
await page.getByLabel('Parts register').waitFor({ timeout: 30000 });
let b = await body();
E.check('REG', 'PE04: 9 parts in the register, serials shown, Plenum PC at repair (no serial)',
  /Parts & serial numbers \(9\)/.test(b) && b.includes('2200536195') && b.includes('405724') && /Plenum PC.*At repair/.test(b), b.slice(0, 400));
await page.getByRole('button', { name: /CH4 MFC/ }).click();
b = await body();
E.check('REG', 'part details: model, calibrated by, tape tag note', b.includes('MC-100SCCM-D-DB9M-485-DS-.25VCRM-SL/5M') && b.includes('Tape tag PE07'), '');
await E.shot(page, 'PARTS_machine', true);

// 2. search a serial across machines
await E.go(P, '/maintenance');
await page.getByLabel('Find serial no').fill('441665');
b = await body();
E.check('REG', 'serial search finds PE09 N2 MFC', /PE09 · N2 MFC/.test(b) && b.includes('441665'), '');
await page.getByLabel('Find serial no').fill('3426781307');
b = await body();
E.check('REG', 'serial with spaces found without typing spaces (PE30 N2 MFC 1)', /PE30 · N2 MFC 1/.test(b) && b.includes('34 2678 1307'), '');

// 3. part replaced, picked from the register
await E.go(P, '/maintenance?part=PE01');
await page.getByLabel('Part from register').selectOption({ label: 'H2 MFC · 441626' });
E.check('REPL', 'picking fills part and old serial', (await page.getByLabel('Part', { exact: true }).inputValue()) === 'H2 MFC' && (await page.getByLabel('Old serial no').inputValue()) === '441626', '');
await page.getByLabel('New serial no').fill('T-H2-777');
await page.getByRole('button', { name: /^Save/ }).click(); await E.signAs(page, 'Gopal');
const oldR = await waitDb(`select status from machine_parts where serial = '441626'`, (r) => r === 'removed');
E.check('REPL', 'old serial removed, new serial fitted on PE01 H2 MFC (model copied)', oldR === 'removed' && reg('T-H2-777') === 'PE01|H2 MFC|fitted'
  && q(`select model from machine_parts where serial = 'T-H2-777'`) === 'MC-15LPM-D-DB9M-485-.25VCRM-SL2/5M', `${oldR} ${reg('T-H2-777')}`);

// 4. send a register part for repair → at repair; receive back → fitted again
await E.go(P, '/maintenance?repair=PE03');
await page.getByLabel('Repaired by').selectOption('other'); await page.getByLabel('Repair party name').fill('Alicat service');
await page.getByLabel('Serial no 1').fill('439494');
E.check('REP', 'serial from the register fills the part name', (await page.getByLabel('Part 1').inputValue()) === 'Chamber PC', '');
await page.getByLabel('Problem 1').fill('drifting');
await page.getByRole('button', { name: /^Send for repair/ }).click(); await E.signAs(page, 'Gopal');
await page.getByText('Sent for repair', { exact: true }).first().waitFor({ timeout: 20000 });
const at = await waitDb(`select status from machine_parts where serial = '439494'`, (r) => r === 'at_repair');
E.check('REP', 'Chamber PC 439494 at repair', at === 'at_repair', at);
const rid = q(`select r.id from repair_jobs r join repair_job_lines l on l.repair_id = r.id where l.serial = '439494' and r.status = 'out' order by r.sent_at desc limit 1`);
await E.go(P, `/maintenance?receive=${rid}`);
await page.getByRole('button', { name: /^Received back/ }).click(); await E.signAs(page, 'Gopal');
const back = await waitDb(`select status from machine_parts where serial = '439494'`, (r) => r === 'fitted');
E.check('REP', 'back from repair → fitted on PE03 again', reg('439494') === 'PE03|Chamber PC|fitted', back);

// 5. history of a serial
await E.go(P, '/maintenance');
await page.getByLabel('Find serial no').fill('439494'); await page.getByRole('button', { name: 'History' }).click();
await page.getByText(/Back from repair · 439494/).first().waitFor({ timeout: 20000 });
b = await body();
E.check('HIST', 'history: in register, sent for repair, back', b.includes('In register (Excel v30)') && /Sent for repair · 439494/.test(b) && b.includes('Alicat service'), b.slice(0, 500));
await E.shot(page, 'PARTS_history', true);
await P.browser.close(); process.exit(0);
