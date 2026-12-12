// Machine maintenance (reason, hours, back to ready), parts replaced with serials, other changes, parts sent for repair
// with a returnable challan (scan to receive back), and ONE challan for several jobs of the same party (owner 09-12-2026)
import * as E from './engine.mjs';
import { execFileSync } from 'node:child_process';
const q = (sql) => execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-qAt', '-c', sql], { encoding: 'utf8' }).trim();
const MC = process.env.MC ?? 'PE02';
const P = await E.floorPhone('maintenance', new Date()); const { page } = P;
await E.as(P, 'Gopal'); await E.onlineSession(P, 'Gopal');
const body = async () => (await page.locator('main').innerText()).replace(/\s+/g, ' ');
const scanCode = async (code) => { await E.go(P, '/scan'); await page.getByRole('textbox', { name: 'Code' }).fill(code); await page.getByRole('button', { name: 'Open' }).click(); };
const waitDb = async (sqlText, ok, tries = 30) => { for (let i = 0; i < tries; i++) { const r = q(sqlText); if (ok(r)) return r; await page.waitForTimeout(1000); } return q(sqlText); };

// 1. put the machine in maintenance: Vacuum issue + details
await E.go(P, `/machine?code=${MC}`);
await page.getByRole('button', { name: /Put in maintenance/ }).first().click();
await page.getByLabel('Maintenance reason').selectOption({ label: 'Vacuum issue / leak' });
await page.getByLabel('Maintenance details').fill('pump not reaching base pressure');
await page.getByRole('button', { name: 'Put in maintenance', exact: true }).click(); await E.signAs(page, 'Gopal');
await page.getByText('In maintenance', { exact: true }).first().waitFor({ timeout: 20000 });
await E.shot(page, 'MAINT_machine_down', true);
const mt = await waitDb(`select mt_no, reason_code, reason, ended_at is null from machine_maintenance m join machines x on x.id = m.machine_id where x.code = '${MC}' order by started_at desc limit 1`, (r) => r.includes('MT/'));
E.check('MAINT', `${MC} in maintenance: reason vacuum + details, open record`, /MT\/\d+\|vacuum\|pump not reaching base pressure\|t/.test(mt), mt);
const st = q(`select state, down_reason from machine_state s join machines x on x.id = s.machine_id where x.code = '${MC}'`);
E.check('MAINT', 'machine state down with the reason shown', st.startsWith('down|Vacuum issue / leak · pump not reaching base pressure'), st);

// 2. part replaced with serials
await page.getByRole('link', { name: /Log part changed/ }).click();
await page.getByLabel('Part', { exact: true }).fill('Vacuum pump');
await page.getByLabel('Old serial no').fill('VP-111'); await page.getByLabel('New serial no').fill('VP-222'); await page.getByLabel('Notes').fill('spare from store');
await page.getByRole('button', { name: /^Save/ }).click(); await E.signAs(page, 'Gopal');
await page.getByText('In maintenance now').waitFor({ timeout: 20000 });
// 3. other change
await page.getByRole('button', { name: 'Log part / change' }).click();
await page.getByLabel('Machine').selectOption({ label: `${MC} · in maintenance` });
await page.getByRole('tab', { name: 'Other change' }).click().catch(async () => page.getByText('Other change').click());
await page.getByLabel('What was changed').fill('Base pressure setpoint 0.02 torr');
await page.getByRole('button', { name: /^Save/ }).click(); await E.signAs(page, 'Gopal');
const parts = await waitDb(`select string_agg(kind || ':' || part_name || ':' || coalesce(old_serial,'') || '>' || coalesce(new_serial,'') || ':' || (maintenance_id is not null), ' ; ' order by at) from machine_parts_log l join machines x on x.id = l.machine_id where x.code = '${MC}'`, (r) => r.includes('change:'));
E.check('PARTS', 'part replaced VP-111 → VP-222 and a change, both tied to the open maintenance', parts.includes('replaced:Vacuum pump:VP-111>VP-222:true') && parts.includes('change:Base pressure setpoint 0.02 torr:>:true'), parts);

// 4. send two parts for repair (party typed) → returnable challan
await E.go(P, `/maintenance?repair=${MC}`);
await page.getByLabel('Repaired by').selectOption('other'); await page.getByLabel('Repair party name').fill('Shree Vacuum Services');
await page.getByLabel('Part 1').fill('Vacuum pump'); await page.getByLabel('Serial no 1').fill('VP-111'); await page.getByLabel('Problem 1').fill('not holding vacuum');
await page.getByRole('button', { name: '+ Another part' }).click();
await page.getByLabel('Part 2').fill('Pressure gauge'); await page.getByLabel('Serial no 2').fill('PG-9'); await page.getByLabel('Quantity 2').fill('2');
await page.getByLabel('Taken by').fill('Mahesh'); await page.getByLabel('Vehicle no').fill('GJ05 CD 4321');
await page.getByRole('button', { name: /^Send for repair/ }).click(); await E.signAs(page, 'Gopal');
await page.getByText('Sent for repair', { exact: true }).first().waitFor({ timeout: 20000 });
await page.getByRole('link', { name: 'Print challan' }).click(); await page.getByText('Delivery challan', { exact: true }).waitFor({ timeout: 60000 });
let b = await body(); const rp1 = (b.match(/RP\/\d+/) ?? [''])[0];
const qr = await page.locator('[aria-label^="QR code"] svg').count();
E.check('REPAIR', 'repair challan: RP number, returnable, party, both parts with serials and problem, qty total 3, vehicle, scan code',
  !!rp1 && /returnable/.test(b) && b.includes('Shree Vacuum Services') && b.includes('VP-111') && b.includes('not holding vacuum') && b.includes('PG-9') && /Total 3/.test(b) && b.includes('GJ05 CD 4321') && qr > 0, `${rp1} · ${b.slice(0, 300)}`);
await page.emulateMedia({ media: 'print' }); await page.setViewportSize({ width: 794, height: 1123 }); await E.shot(page, 'MAINT_repair_challan', true);
await page.emulateMedia({ media: 'screen' }); await page.setViewportSize({ width: 412, height: 915 });

// 5. a second repair to the same party (not for one machine) → ONE challan for both
await E.go(P, '/maintenance?repair=');
await page.getByLabel('Repaired by').selectOption('other'); await page.getByLabel('Repair party name').fill('Shree Vacuum Services');
await page.getByLabel('Part 1').fill('Gate valve'); await page.getByLabel('Serial no 1').fill('GV-5');
await page.getByRole('button', { name: /^Send for repair/ }).click(); await E.signAs(page, 'Gopal');
await page.getByText('Sent for repair', { exact: true }).first().waitFor({ timeout: 20000 }); await page.getByRole('button', { name: 'Done' }).click();
await waitDb(`select count(*) from repair_jobs where party_name = 'Shree Vacuum Services' and status = 'out'`, (r) => Number(r) >= 2);
await E.go(P, '/maintenance'); await page.waitForTimeout(2500); await E.go(P, '/maintenance');
await page.getByRole('button', { name: 'One challan for several repairs' }).click({ timeout: 20000 });
await page.getByRole('button', { name: /^All \d/ }).first().click();
await E.shot(page, 'MAINT_one_challan_pick', true);
await page.getByRole('link', { name: /Print one challan/ }).click(); await page.getByText('Delivery challan', { exact: true }).waitFor({ timeout: 60000 });
b = await body(); const nos = [...new Set(b.match(/RP\/\d+/g) ?? [])];
const articles = await page.locator('article.challan').count();
E.check('ONE', 'one challan for 2 repairs of the same party: one document, both RP numbers, Job column, all 3 lines, a scan code per job',
  articles === 1 && nos.length >= 2 && /JOB/i.test(b) && b.includes('GV-5') && b.includes('VP-111') && (await page.locator('[aria-label^="QR code"] svg').count()) >= 2, `${articles} doc · ${nos.join(', ')}`);
await E.shot(page, 'MAINT_one_challan', true);

// 6. scan the first repair challan → receive back (pump repaired with a new serial, gauge not repaired)
await scanCode(rp1); await page.getByRole('button', { name: /Received back/ }).waitFor({ timeout: 20000 });
E.check('REPAIR', `scanning ${rp1} opens its receive screen`, new URL(page.url()).pathname === '/maintenance', page.url());
await page.getByLabel('Vacuum pump serial back').fill('VP-111R'); await page.getByLabel('Pressure gauge repaired').uncheck(); await page.getByLabel('Repair cost').fill('4500');
await page.getByRole('button', { name: /Received back/ }).click(); await E.signAs(page, 'Gopal');
const back = await waitDb(`select r.status || ':' || r.cost || ':' || string_agg(l.part_name || '=' || coalesce(l.back_serial,'') || '/' || l.back_ok, ',' order by l.part_name) from repair_jobs r join repair_job_lines l on l.repair_id = r.id where r.repair_no = '${rp1}' group by r.status, r.cost`, (r) => r.startsWith('back'));
E.check('REPAIR', 'received back: pump serial VP-111R ok, gauge not repaired, cost 4500', back === 'back:4500:Pressure gauge=PG-9/false,Vacuum pump=VP-111R/true', back);

// 7. back from maintenance → prep needed; hours recorded and shown
await E.go(P, `/machine?code=${MC}`);
await page.getByRole('button', { name: /Back from maintenance/ }).click(); await E.signAs(page, 'Gopal'); await page.waitForTimeout(1500);
const end = await waitDb(`select ended_at is not null, s.state from machine_maintenance m join machines x on x.id = m.machine_id join machine_state s on s.machine_id = x.id where x.code = '${MC}' order by m.started_at desc limit 1`, (r) => r.startsWith('t'));
E.check('MAINT', 'back from maintenance: record closed, machine needs the prep checklist', end === 't|prep_needed', end);
await E.go(P, `/maintenance?machine=${MC}`); await page.waitForTimeout(2500); await E.go(P, `/maintenance?machine=${MC}`); await page.waitForTimeout(1000);
b = await body(); let missing = [];
E.check('MAINT', 'machine history: hours per machine, maintenance with reason, part VP-111 → VP-222, change, repair back',
  !(missing = ['HOURS IN MAINTENANCE', 'Vacuum issue / leak', 'VP-111 → VP-222', 'Base pressure setpoint', 'back from Shree Vacuum Services'].filter((t) => !b.toUpperCase().includes(t.toUpperCase()))).length, `missing: ${missing.join(', ') || 'none'}`);
await E.shot(page, 'MAINT_history', true);

// 8. ONE laser challan for the 2 jobs at the same laser operator
await E.go(P, '/laser'); await page.getByRole('button', { name: 'One challan for several jobs' }).click({ timeout: 20000 });
await page.getByRole('button', { name: /^All \d/ }).first().click();
await page.getByRole('link', { name: /Print one challan/ }).click(); await page.getByText('Delivery challan', { exact: true }).waitFor({ timeout: 60000 });
b = await body();
E.check('ONE', 'one laser challan for 2 jobs of the same operator: one document, both LJ numbers, Job column', (await page.locator('article.challan').count()) === 1 && new Set(b.match(/LJ\/\d+/g) ?? []).size >= 2 && /JOB/i.test(b), b.slice(0, 260));
await E.shot(page, 'MAINT_one_laser_challan', true);
await P.browser.close(); process.exit(0);
