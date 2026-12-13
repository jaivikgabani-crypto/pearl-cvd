// A sign-in belongs to the device it was made on (owner 10-12-2026: after the phone was set up again as a new device, two readings
// were refused NO_VALID_PERSON_SESSION). The saved sign-in carries the device id; when it does not match this device the PIN is asked again.
import * as E from './engine.mjs';
const P = await E.floorPhone('sessiondevice', new Date()); const { page } = P;
await E.onlineSession(P, 'Jaivik');
const kv = (fn) => page.evaluate(async (src) => {
  const db = await new Promise((ok) => { const r = indexedDB.open('pearl-cvd'); r.onsuccess = () => ok(r.result); });
  const get = (k) => new Promise((ok) => { const r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => ok(r.result?.value); });
  const put = (v) => new Promise((ok) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v); t.oncomplete = () => ok(true); });
  return (new Function('get', 'put', `return (${src})(get, put)`))(get, put);
}, fn.toString());
const ids = await kv(async (get) => { const s = await get('person_session'), b = await get('boot'); return [s?.deviceId, b?.device?.id]; });
E.check('SESSION', 'the sign-in remembers this device', !!ids[0] && ids[0] === ids[1], ids.join(' / '));
await kv(async (get, put) => { const s = await get('person_session'); s.deviceId = '00000000-0000-0000-0000-000000000000'; return put({ key: 'person_session', value: s }); });
await page.reload();
const asked = await page.getByText('Who are you?').waitFor({ timeout: 20000 }).then(() => true, () => false);
E.check('SESSION', 'a sign-in from another device is not used: PIN asked again', asked);
await P.browser.close(); process.exit(0);
