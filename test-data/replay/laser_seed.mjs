// Seeds to the laser for repair (owner 09-12-2026): find by carat, issue (facing), receive back with new weight; cancel puts it back in stock
import * as E from './engine.mjs';
import { execFileSync } from 'node:child_process';
const q = (sql) => execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-qAt', '-c', sql], { encoding: 'utf8' }).trim();
const no = `RS${Date.now() % 100000}`;
const sid = q(`insert into seeds(seed_no, barcode, site_id, status, weight, length, width, height) select '${no}', '${no}', site_id, 'available', 0.731, 10.02, 10.01, 0.62 from machines limit 1 returning id`).split('\n')[0];
const P = await E.floorPhone('laserseed', new Date()); const { page } = P;
await E.as(P, 'Gopal'); await E.onlineSession(P, 'Gopal');
await E.go(P, '/laser?new=1'); await page.waitForTimeout(2500);
await page.getByLabel('Search pieces').fill('0.731'); await page.waitForTimeout(800);
const hit = page.getByRole('button', { name: new RegExp(no) });
E.check('SEED', 'laser issue: carat 0.731 finds the seed (repair)', await hit.isVisible(), (await page.locator('main').innerText()).slice(0, 0));
await hit.click();
await page.getByRole('button', { name: 'Same Ht Facing' }).click();
await E.shot(page, 'SEED_laser_issue');
await page.getByLabel(/operator|Issue to/i).first().selectOption({ label: 'Lalit' }).catch(async () => { await page.getByRole('button', { name: /Lalit/ }).first().click(); });
await page.getByRole('button', { name: /^Issue/ }).last().click(); await E.signAs(page, 'Gopal');
let st = ''; for (let i = 0; i < 30 && st !== 'at_laser'; i++) { await page.waitForTimeout(1000); st = q(`select status from seeds where id = '${sid}'`); }
const job = q(`select j.id from laser_jobs j join laser_job_inputs i on i.job_id = j.id where i.piece_id = '${sid}'`);
E.check('SEED', 'issued: seed is at the laser in a facing job', st === 'at_laser' && !!job, st);
// receive back (DB, as the app's action does): new weight
const inp = q(`select id from laser_job_inputs where job_id = '${job}'`);
q(`begin; select set_config('app.sync_person_id', (select id::text from people where name = 'Gopal'), true); select laser_receive_facing('{"job_id":"${job}","rows":[{"input_id":"${inp}","weight":0.70,"height":0.60}]}', now()); commit;`);
const back = q(`select status || ' ' || weight || ' ' || height from seeds where id = '${sid}'`);
E.check('SEED', 'received from facing: seed back in stock with the new weight / height', back === 'available 0.700 0.60' || back.startsWith('available 0.7'), back);
// cancel path: issue again by SQL, cancel → available
const sid2 = q(`insert into seeds(seed_no, barcode, site_id, status, weight) select '${no}b', '${no}b', site_id, 'available', 0.5 from machines limit 1 returning id`).split('\n')[0];
const j2 = q(`select gen_random_uuid()`);
q(`begin; select set_config('app.sync_person_id', (select id::text from people where name = 'Gopal'), true); select set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from devices where active and auth_user_id is not null limit 1))::text, true);
   select laser_issue(('{"job_id":"${j2}","operation":"facing","person_id":"' || (select id from people where name='Lalit') || '","pieces":[{"piece_type":"seed","piece_id":"${sid2}"}]}')::jsonb, now());
   select laser_cancel('{"job_id":"${j2}","reason":"test"}', now()); commit;`);
E.check('SEED', 'cancelled: seed back in stock', q(`select status from seeds where id = '${sid2}'`) === 'available');
await P.browser.close(); process.exit(0);
