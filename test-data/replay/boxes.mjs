// Storage boxes (owner 09-12-2026): make a box, put chocolates in by scanning / typing their codes, the box label opens it,
// each chocolate shows its box (piece page, Laser list), taking one out, and issuing to the laser empties it from the box.
import * as E from './engine.mjs';
import { execFileSync } from 'node:child_process';
const q = (sql) => execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-qAt', '-c', sql], { encoding: 'utf8' }).trim();
const P = await E.floorPhone('boxes', new Date()); const { page } = P;
await E.as(P, 'Gopal'); await E.onlineSession(P, 'Gopal');
const waitDb = async (s, ok, n = 30) => { for (let i = 0; i < n; i++) { const r = q(s); if (ok(r)) return r; await page.waitForTimeout(1000); } return q(s); };
const NAME = `Laser holder ${Date.now() % 10000}`;
const [c1, c2, c3] = q("select string_agg(short_code, ',' order by chocolate_no) from (select short_code, chocolate_no from chocolates where status='available' and box_id is null order by chocolate_no limit 3) x").split(',');

await E.go(P, '/boxes');
await page.getByRole('button', { name: '+ New box' }).click();
await page.getByLabel('Box name').fill(NAME);
await page.getByRole('button', { name: /^Create/ }).click(); await E.signAs(page, 'Gopal');
await page.getByRole('region', { name: 'Put chocolates in this box' }).waitFor({ timeout: 20000 });
const bx = await waitDb(`select box_no || '|' || id from storage_boxes where name = '${NAME}'`, (r) => r.startsWith('BOX-'));
const [boxNo, boxId] = bx.split('|');
E.check('BOX', 'box created with a BOX number', /^BOX-\d+$/.test(boxNo), bx);
await page.getByLabel('Scan or type chocolate').fill(`${c1}, ${c2}`); await page.getByRole('button', { name: 'Add', exact: true }).click();
await page.getByLabel('Scan or type chocolate').fill(`PEARL|x|${c3.replace('C', 'CH_')}|1ct|`); await page.keyboard.press('Enter');   // a label QR read by the gun
await page.getByLabel('Scan or type chocolate').fill('C99999'); await page.keyboard.press('Enter');
const warn = await page.getByRole('alert').filter({ hasText: 'Not in stock' }).innerText();
await page.getByRole('button', { name: /^Put 3 in/ }).click(); await E.signAs(page, 'Gopal');
const inBox = await waitDb(`select string_agg(short_code, ',' order by chocolate_no) from chocolates where box_id = '${boxId}'`, (r) => r.split(',').length === 3);
E.check('BOX', 'three chocolates put in the box (typed codes + a label scan); an unknown code is named', inBox === [c1, c2, c3].join(',') && warn.includes('C99999'), `${inBox} · ${warn}`);

// the box label (scan) opens the box with its list
await E.go(P, '/scan');
await page.getByRole('textbox', { name: 'Code' }).fill(`PEARLBOX|${boxId}|${boxNo}`); await page.getByRole('button', { name: 'Open' }).click();
await page.getByText(`${boxNo} · ${NAME}`).first().waitFor({ timeout: 20000 });
let t = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
E.check('BOX', 'scanning the box label opens the box with its 3 chocolates', /3 chocolates/i.test(t) && t.includes(c1) && t.includes(c3), t.slice(0, 200));
await E.shot(page, 'BOX_open', true);
await page.getByRole('button', { name: 'Print box label' }).click(); await page.getByText(`Box label · ${boxNo}`).waitFor();
await page.emulateMedia({ media: 'print' }); await page.setViewportSize({ width: 190, height: 114 }); await E.shot(page, 'BOX_label', true);
await page.emulateMedia({ media: 'screen' }); await page.setViewportSize({ width: 412, height: 915 });
await E.go(P, `/boxes?box=${boxId}&print=list`); await page.getByText(`Box contents · ${boxNo}`).waitFor();
t = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
E.check('BOX', 'contents sheet lists the 3 chocolates with ct', t.includes(c2) && /\d+\.\d{2}/.test(t), t.slice(0, 200));

// the chocolate knows its box
await E.go(P, `/piece?q=${c1.replace('C', 'CH_')}`);
await page.getByText(`In box:`).waitFor({ timeout: 20000 });
t = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
E.check('BOX', 'piece page shows the box', t.includes(`In box: ${boxNo}`), t.match(/In box:[^·]+/)?.[0]);
await E.go(P, '/laser'); await page.waitForTimeout(1500);
t = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
E.check('BOX', 'Laser list shows the box on the chocolate', t.includes(`📦 ${boxNo}`), (t.match(new RegExp(`.{0,40}📦 ${boxNo}.{0,40}`)) ?? [''])[0]);

// take one out; one leaving stock leaves the box by itself
await E.go(P, `/boxes?box=${boxId}`);
await page.getByRole('button', { name: 'Take out' }).first().click(); await E.signAs(page, 'Gopal');
const after = await waitDb(`select count(*) from chocolates where box_id = '${boxId}'`, (r) => r === '2');
q(`update chocolates set status = 'at_laser' where box_id = '${boxId}' and short_code = '${c3}'`);
const after2 = q(`select count(*) from chocolates where box_id = '${boxId}'`);
q(`update chocolates set status = 'available' where short_code = '${c3}'`);
E.check('BOX', 'take out → 2 left; issued to the laser → out of the box (1 left)', after === '2' && after2 === '1', `${after} → ${after2}`);

// box rules: make it "Hold for laser" that fills by itself; serial numbers, by machine, totals
await E.go(P, `/boxes?box=${boxId}`);
await page.getByRole('button', { name: 'Change rules' }).click();
await page.getByLabel('What goes in this box').selectOption('laser'); await page.getByLabel('Fill by itself').check();
await page.getByRole('button', { name: /^Save/ }).click(); await E.signAs(page, 'Gopal');
const rule = await waitDb(`select purpose || '|' || auto_fill from storage_boxes where id = '${boxId}'`, (r) => r === 'laser|true');
E.check('BOX', 'rules saved: Hold for laser, fills by itself', rule === 'laser|true', rule);
const cid = q("select gen_random_uuid()");
q(`select old_chocolate_add('{"chocolate_id":"${cid}","machine_code":"PE03","pieces":4,"weight":44.4,"ended_on":"2026-11-20"}', now())`);
const auto = q(`select box_id = '${boxId}' from chocolates where id = '${cid}'`);
E.check('BOX', 'a new chocolate (cycle ended / old stock) goes into the box by itself', auto === 't', auto);
await E.go(P, `/boxes?box=${boxId}`); await page.getByRole('region', { name: 'Box rule' }).waitFor({ timeout: 20000 }); await page.waitForTimeout(1500);
t = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
const tot = q(`select count(*) || ' ' || sum(total_pieces) || ' ' || to_char(sum(coalesce(current_weight, weight)), 'FM99999990.00') from chocolates where box_id = '${boxId}'`).split(' ');
const order = [...t.matchAll(/\b(PE\d\d) \d+ · [\d.]+ ct/g)].map((m) => m[1]);
E.check('BOX', 'box shows totals (chocolates, pieces, ct), serial numbers and machines in order (PE03 before PE16)',
  t.includes(`${tot[0]} Chocolates`) && t.includes(`${tot[1]} Pieces`) && t.includes(`${tot[2]} Total ct`) && /\b1\. C\d+/.test(t) && order.join(',') === [...order].sort().join(',') && order[0] === 'PE03', `${tot.join('/')} · ${order.join(',')} · ${t.slice(0, 260)}`);
await E.shot(page, 'BOX_rules', true);
await P.browser.close(); process.exit(0);
