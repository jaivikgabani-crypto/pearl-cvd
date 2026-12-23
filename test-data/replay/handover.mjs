// Hand-over confirmation (owner 11-12-2026): the person who takes the stock confirms on their own phone with their PIN,
// or marks it "Not received" with a reason (stock goes back). Until then the next step (receive back) is blocked.
// Two phones: the lab (Gopal) and the laser person (Lalit). Run: NO_SW=1 node test-data/replay/handover.mjs
import * as E from './engine.mjs';
const one = (s) => E.sql(s)[0] ?? {};
const now = new Date();
const blocks = E.sql(`select block_no from blocks where status = 'available' and deleted_at is null and location_id is not null
  order by block_no limit 2`).map((r) => r.block_no);
if (blocks.length < 2) { console.log('need 2 available blocks'); process.exit(1); }
const b2 = blocks[1];
// the laser issue uses a chocolate with a machine and a run name: the receiver checks those too (owner 11-12-2026)
const choc = one(`select ch.chocolate_no no, coalesce(ch.short_code, ch.chocolate_no) code, handover_piece('chocolate', ch.id) info from chocolates ch
  where ch.status = 'available' and ch.deleted_at is null and handover_piece('chocolate', ch.id)->>'run' is not null order by ch.created_at desc limit 1`);
if (!choc.no) { console.log('need an available chocolate with a run name'); process.exit(1); }
const b1 = choc.no;

const A = await E.floorPhone('ho-lab', now); await E.as(A, 'Gopal');
const L = await E.floorPhone('ho-laser', now); await E.as(L, 'Lalit');

// 1. lab issues a block to Lalit → a pending hand-over for Lalit
await E.laserIssue(A, { pieces: [choc.code], processes: ['Same Ht Facing'], to: 'Lalit', where: 'HO issue' });
await E.settle(A, 'HO issue');
const job = one(`select j.id, j.job_no from laser_jobs j join laser_job_inputs i on i.job_id = j.id where i.piece_no = '${b1}' order by j.created_at desc limit 1`);
const h = () => one(`select status, reason from handovers where id = '${job.id}'`);
E.check('HO', 'laser issue makes a hand-over waiting for Lalit', h().status === 'pending_receipt', JSON.stringify(h()));

// 2. lab: the job shows "waiting for Lalit", receive is closed
await E.go(A, '/laser'); await A.page.getByText(/Waiting for Lalit to confirm/).first().waitFor({ timeout: 30000 });
E.check('HO', 'laser list tags the job "Waiting for Lalit to confirm"', true);
await A.page.getByRole('button').filter({ hasText: /Waiting for Lalit to confirm/ }).first().click();
await A.page.getByText(/The work can be entered after that/).waitFor({ timeout: 15000 });
E.check('HO', 'receive screen is closed until Lalit confirms', !(await A.page.getByRole('button', { name: /^Send.* · PIN$/ }).isVisible().catch(() => false)));
await E.shot(A.page, 'HO_lab_waiting');

// 3. Lalit's phone: banner → To receive → "I have received it" + PIN
await E.go(L, '/'); const banner = L.page.getByRole('link', { name: /1 to receive/ });
await banner.waitFor({ timeout: 40000 }); E.check('HO', 'Lalit sees "1 to receive" on his phone', true);
await E.shot(L.page, 'HO_laser_banner');
{ // laser home list: machine + run name is the title of the job, the job number under it (owner 12-12-2026)
  const row = L.page.locator('section').filter({ hasText: /^At the laser/ }).getByRole('link').filter({ hasText: job.job_no }).first();
  await row.waitFor({ timeout: 20000 }); const t = (await row.innerText()).trim();
  E.check('HO', 'laser home: job titled by machine + run, job number under it', t.startsWith(choc.info.machine) && t.indexOf(job.job_no) > t.indexOf(choc.info.machine), t.replace(/\s+/g, ' ')); }
await banner.click(); await L.page.getByText(`Laser issue · ${job.job_no}`).waitFor({ timeout: 15000 });
{ const t = await L.page.locator('main').innerText(); const w = Number(one(`select issue_weight w from laser_job_inputs where job_id = '${job.id}'`).w).toFixed(2);
  E.check('HO', 'To receive shows the chocolate number, carats, machine, run and a total', t.includes(b1) && t.includes(`${w} ct`) && /Total\s+1 pc · /.test(t), t.slice(0, 400));
  // machine + run name is the title of the piece, the CH number under it (owner 10-12-2026)
  const title = L.page.getByRole('list', { name: 'Pieces' }).locator('li').first().locator('div').first();
  E.check('HO', 'piece title is its machine + run name', (await title.getAttribute('class').then(() => title.innerText())).startsWith(choc.info.machine)
    && await L.page.getByLabel(new RegExp(`^Batch ${choc.info.machine}`)).count() > 0, await title.innerText()); }
await E.shot(L.page, 'HO_laser_to_receive');
await L.page.getByRole('button', { name: /^I have received 1 pc · \d+\.\d{2} ct$/ }).click(); await E.signAs(L.page, 'Lalit');
await E.settle(L, 'HO confirm');
E.check('HO', 'Lalit confirmed with his PIN → hand-over confirmed', h().status === 'accepted', JSON.stringify(h()));
await L.page.getByText('Nothing waiting for you.').waitFor({ timeout: 15000 });

// 4. lab: receive opens now
await A.page.waitForTimeout(11000); await E.go(A, '/laser');
await A.page.getByRole('button').filter({ hasText: new RegExp(`Lalit · 1 pc · .*(${b1}|${choc.code})`) }).first().click({ timeout: 30000 });
await A.page.waitForTimeout(1500);
E.check('HO', 'after the confirm the lab can receive the job back', !(await A.page.getByText(/The work can be entered after that/).isVisible().catch(() => false)));
await E.shot(A.page, 'HO_lab_receive_open');
// clean up: cancel the test job (supervisor) so the block is free again
await A.page.getByRole('button', { name: /^Cancel pending pieces/ }).click(); await A.page.getByPlaceholder('Why cancel?').fill('handover test');
await A.page.getByRole('button', { name: 'Cancel job' }).click(); await E.signAs(A.page, 'Gopal'); await E.settle(A, 'HO cleanup');

// 5. transfer to a department, handed to Lalit → Lalit says "Not received" → block back where it was
const loc0 = one(`select location_id from blocks where block_no = '${b2}'`).location_id;
await E.go(A, '/laser?tab=transfer');
await A.page.getByRole('textbox', { name: 'Search pieces' }).fill(b2); await A.page.locator('ul li button').filter({ hasText: b2 }).first().click({ timeout: 15000 });
const dest = (await A.page.getByLabel('To department').locator('option').allTextContents()).find((t) => t !== 'Move to…' && !/Growing Lab/.test(t));
await A.page.getByLabel('To department').selectOption({ label: dest });
E.check('HO', 'transfer cannot be sent without the person who takes it', await A.page.getByRole('button', { name: /^Transfer 1 pcs/ }).isDisabled());
await A.page.getByLabel('Hand over to').selectOption({ label: 'Lalit' });
await E.shot(A.page, 'HO_transfer_form');
await A.page.getByRole('button', { name: /^Transfer 1 pcs/ }).click(); await E.signAs(A.page, 'Gopal'); await E.settle(A, 'HO transfer');
const tr = one(`select t.id from dept_transfers t join dept_transfer_lines l on l.transfer_id = t.id where l.piece_no = '${b2}' order by t.at desc limit 1`);
E.check('HO', 'transfer makes a hand-over waiting for Lalit', one(`select status from handovers where id = '${tr.id}'`).status === 'pending_receipt');
await L.page.waitForTimeout(11000); await E.go(L, '/receive');
await L.page.getByText(/^Transfer · /).first().waitFor({ timeout: 40000 });
await L.page.getByRole('button', { name: 'Not received' }).first().click();
E.check('HO', '"Not received" needs a reason', await L.page.getByRole('button', { name: 'Not received' }).last().isDisabled());
await L.page.getByPlaceholder(/pieces missing/).fill('Box was empty');
await E.shot(L.page, 'HO_laser_not_received');
await L.page.getByRole('button', { name: 'Not received' }).last().click(); await E.signAs(L.page, 'Lalit'); await E.settle(L, 'HO reject');
const r = one(`select status, reason from handovers where id = '${tr.id}'`);
E.check('HO', 'Lalit rejected with a reason → hand-over rejected', r.status === 'rejected' && r.reason === 'Box was empty', JSON.stringify(r));
E.check('HO', 'the block is back where it was', one(`select location_id from blocks where block_no = '${b2}'`).location_id === loc0);

await A.browser.close(); await L.browser.close();
const res = E.results; console.log(`HANDOVER e2e: ${res.filter((x) => x.ok).length} passed, ${res.filter((x) => !x.ok).length} failed`);
process.exit(res.some((x) => !x.ok) ? 1 : 0);
