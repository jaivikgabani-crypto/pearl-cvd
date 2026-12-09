// Old chocolate stock (owner 09-12-2026): a chocolate from an earlier cycle, never entered, piled at the laser. Added from
// Stock → "Add old chocolate"; it gets a batch with one numbered piece per piece and a completed cycle on its machine,
// shows under Laser → "Older chocolates" (oldest first) and issues to the laser like any chocolate.
import * as E from './engine.mjs';
import { execFileSync } from 'node:child_process';
const q = (sql) => execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-qAt', '-c', sql], { encoding: 'utf8' }).trim();
const OLD = `TEST-${Date.now() % 100000}`;
const P = await E.floorPhone('oldstock', new Date()); const { page } = P;
await E.as(P, 'Gopal'); await E.onlineSession(P, 'Gopal');
const waitDb = async (sqlText, ok, tries = 30) => { for (let i = 0; i < tries; i++) { const r = q(sqlText); if (ok(r)) return r; await page.waitForTimeout(1000); } return q(sqlText); };

await E.go(P, '/stock');
await page.getByRole('tab', { name: /Chocolate/ }).click().catch(() => {});
await page.getByRole('link', { name: /Add old chocolate/ }).click();
await page.getByLabel('Machine').selectOption({ label: 'PE16' });
await page.getByLabel('Old batch name').fill(OLD);
await page.getByLabel('Pieces').fill('12'); await page.getByLabel('Weight ct').fill('212.35'); await page.getByLabel('Height mm').fill('4.6');
await page.getByLabel('Cycle ended on').fill('2026-09-20'); await page.getByLabel('Seed size').selectOption('15');
await page.getByLabel('Colour').selectOption('YELLOW').catch(() => {});
await E.shot(page, 'OLD_form', true);
await page.getByRole('button', { name: /^Add chocolate/ }).click(); await E.signAs(page, 'Gopal');
await page.getByText(/Added 1: waiting for the laser/).waitFor({ timeout: 20000 });
const r = await waitDb(`select c.chocolate_no || '|' || c.status || '|' || c.weight || '|' || c.total_pieces || '|' || b.batch_no || '|' || (select count(*) from batch_cells x where x.batch_id = b.id) || '|' || y.status || '|' || m.code || '|' || to_char(y.end_at at time zone 'Asia/Kolkata','YYYY-MM-DD')
  from chocolates c join cycles y on y.id = c.origin_cycle_id join batches b on b.id = y.batch_id join machines m on m.id = y.machine_id where b.former_nos ? '${OLD}'`, (s) => s.includes('|'));
E.check('OLD', 'old chocolate saved: available, 212.35 ct, 12 pieces in a new batch, completed cycle on PE16 ended 20-09-2026', /^CH_\d+\|available\|212\.35\d*\|12\|P\d+\|12\|completed\|PE16\|2026-09-20$/.test(r), r);

const shown = page.getByLabel('New chocolate number').first();
for (let i = 0; i < 30 && !/^C\d+$/.test((await shown.innerText()).trim()); i++) await page.waitForTimeout(1000);
const cno = (await shown.innerText()).trim();
E.check('OLD', 'the new C number is shown after adding, with Print labels', cno === r.split('|')[0].replace('CH_', 'C') && await page.getByRole('link', { name: /Print labels \(1\)/ }).isVisible(), cno);
await E.shot(page, 'OLD_added_number', true);
await E.go(P, '/laser');
const sec = page.getByRole('region', { name: 'Older chocolates' });
await sec.waitFor({ timeout: 20000 });
const t = (await sec.innerText()).replace(/\s+/g, ' ');
E.check('OLD', 'Laser shows older chocolates as one line (no long list), issued by scan / search', /\d+ older or boxed chocolates? not listed/.test(t) && (await sec.getByRole('listitem').count()) === 0, t.slice(0, 300));
await E.shot(page, 'OLD_laser_list', true);
await sec.getByRole('button', { name: 'Scan to issue' }).click();
await page.getByLabel('Search pieces').fill(cno); await page.waitForTimeout(500); await page.getByLabel('Search pieces').press('Enter');
await page.getByText('Issue to laser').first().waitFor({ timeout: 10000 });
const iss = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
E.check('OLD', 'Scan to issue → its C number adds it to the issue list', iss.includes('212.35') && iss.includes(cno), iss.slice(0, 300));
await E.shot(page, 'OLD_issue', true);
await P.browser.close(); process.exit(0);
