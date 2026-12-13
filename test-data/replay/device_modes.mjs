// Devices for the pilot run (owner 09-12-2026): area + personal / shared, enforced on the server
import * as E from './engine.mjs';
import { execFileSync } from 'node:child_process';
const q = (sql) => execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' }).trim();
const pid = (n) => q(`select id from people where name = '${n}' and active`);
const asDev = (devId, sql, person = null) => q(`begin; select set_config('request.jwt.claims', json_build_object('sub', (select auth_user_id from devices where id = '${devId}'), 'role', 'authenticated')::text, true);
  ${person ? `select set_config('app.sync_person_id', '${person}', true);` : ''} ${sql}; commit;`).split('\n').filter((l) => l && l !== 'BEGIN' && l !== 'COMMIT' && !/^set_config|^[0-9a-f-]{36}$|^authenticated|^\{"sub/.test(l)).pop();
const admin = pid('Jaivik');
// a shared laser phone
const L = await E.floorPhone('devlaser', new Date()); const devL = q(`select id from devices where label = 'devlaser' order by created_at desc limit 1`);
const cfg = (dev, p) => { try { return asDev(dev, `select device_configure('${JSON.stringify({ device_id: dev, ...p })}')`, admin); } catch (e) { return 'ERR ' + String(e.stderr ?? e).split('\n').find((l) => l.startsWith('ERROR')); } };
E.check('DEV', 'admin cannot be put on a shared device', /ADMIN_NEVER_ON_SHARED_DEVICE/.test(cfg(devL, { area: 'laser', mode: 'shared', roles: ['laser', 'admin'] })));
E.check('DEV', 'a personal device cannot be for a lab operator', /PERSONAL_DEVICE_IS_FOR_OWNER_ADMIN_OR_PLANT_HEAD/.test(cfg(devL, { area: 'lab', mode: 'personal', person_id: pid('Roshan') })));
cfg(devL, { area: 'laser', mode: 'shared', roles: ['laser'] });
const people = JSON.parse(asDev(devL, `select (device_bootstrap('t')->'people')::text`)).map((p) => p.name);
E.check('DEV', 'shared laser device lists only laser people (no admin, owner, lab, polish)', people.length > 0 && people.every((n) => n === 'Lalit'), people.join(', '));
const sess = (dev, who) => asDev(dev, `select open_person_session(gen_random_uuid(), '${pid(who)}', '0000')::text`);
E.check('DEV', 'server refuses PIN sign-in of a polish person on the laser device', /NOT_ALLOWED_ON_DEVICE/.test(sess(devL, 'Pinal')));
E.check('DEV', 'server refuses the owner on a shared device', /NOT_ALLOWED_ON_DEVICE/.test(sess(devL, 'Jaivik')));
const off = asDev(devL, `select sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'person_session.open_offline', 'payload', jsonb_build_object('session_id', gen_random_uuid(), 'person_id', '${pid('Roshan')}'))))::text`);
E.check('DEV', 'an offline sign-in of a lab operator on the laser device is refused at sync', /conflict/.test(off) && /PERSON_NOT_ALLOWED_ON_DEVICE/.test(off));
// the screen: only Lalit listed; after sign-in, the laser desk
await L.page.reload(); await L.page.getByText('Who are you?').waitFor({ timeout: 30000 });
const names = (await L.page.locator('main, body').first().innerText());
E.check('DEV', 'laser phone shows only Lalit to pick', names.includes('Lalit') && !/Jaivik|Gopal|Roshan|Pinal/.test(names));
await E.shot(L.page, 'DEV_shared_laser_picker');
await E.as(L, 'Lalit'); await E.go(L, '/'); await L.page.waitForTimeout(2000);
E.check('DEV', 'laser phone opens the Laser desk', /Laser desk/.test(await L.page.locator('main').innerText()));
await L.browser.close();
// owner personal phone
const O = await E.floorPhone('devowner', new Date()); const devO = q(`select id from devices where label = 'devowner' order by created_at desc limit 1`);
E.check('DEV', 'owner device needs the owner', /OWNER_DEVICE_NEEDS_THE_OWNER/.test(cfg(devO, { area: 'owner', mode: 'personal', person_id: pid('Amit') })));
cfg(devO, { area: 'owner', mode: 'personal', person_id: admin });
const op = JSON.parse(asDev(devO, `select (device_bootstrap('t')->'people')::text`)).map((p) => p.name);
E.check('DEV', 'owner personal device lists only the owner', op.join() === 'Jaivik', op.join());
E.check('DEV', 'server refuses anyone else on the owner device', /NOT_ALLOWED_ON_DEVICE/.test(sess(devO, 'Gopal')));
await O.page.reload(); await O.page.waitForTimeout(3000);
const t = await O.page.locator('body').innerText();
E.check('DEV', 'owner device opens with Jaivik already picked, PIN only (no list)', t.includes('Jaivik') && !t.includes('Who are you?') && /PIN/i.test(t), t.slice(0, 120));
await E.shot(O.page, 'DEV_personal_owner_pin');
// Admin → Devices set-up form (as the owner on the owner device)
await O.page.route('**/rest/v1/rpc/open_person_session', (r) => r.continue());
await O.browser.close();
await P2();
async function P2() {
  const A = await E.floorPhone('devadmin', new Date()); await E.as(A, 'Jaivik'); await E.onlineSession(A, 'Jaivik');
  await E.go(A, '/admin?tab=devices'); await A.page.getByText('Add device (phone / PC)').waitFor({ timeout: 30000 });
  await A.page.getByLabel('Used for').first().selectOption('laser'); await A.page.waitForTimeout(300);
  E.check('DEV', 'Admin → Devices: area picks shared + the laser role by default', await A.page.getByRole('checkbox', { name: 'Laser' }).first().isChecked());
  await E.shot(A.page, 'DEV_admin_add_device');
  await A.browser.close();
}
process.exit(0);
