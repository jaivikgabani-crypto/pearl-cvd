// Laser / polish operator screens (owner 09-12-2026): no "Waiting for laser/polish", no Dept transfer; the plant head still sees them
import * as E from './engine.mjs';
const P = await E.floorPhone('opscreens', new Date()); const { page } = P;
const txt = async () => (await page.locator('main').innerText()).replace(/\s+/g, ' ');
await E.as(P, 'Lalit'); await E.go(P, '/'); await page.waitForTimeout(2500);
let t = await txt();
E.check('OPS', 'laser operator home: no Waiting for laser, no Dept transfer, still "At the laser"', !/Waiting for laser/.test(t) && !/Dept transfer/.test(t) && /At the laser/i.test(t), t.slice(0, 200));
await E.shot(page, 'OPS_laser_home');
await E.go(P, '/laser'); await page.waitForTimeout(2000); t = await txt();
E.check('OPS', 'laser operator Laser page: no waiting / older list, no Dept transfer', !/Waiting for laser|older chocolate|Dept transfer/i.test(t) && /At the laser/i.test(t), t.slice(0, 200));
await E.as(P, 'Pinal'); await E.go(P, '/'); await page.waitForTimeout(2500); t = await txt();
E.check('OPS', 'polish operator home: no Waiting for polish, still "At polish"', !/Waiting for polish/.test(t) && /At polish/i.test(t), t.slice(0, 200));
await E.shot(page, 'OPS_polish_home');
await E.go(P, '/polish'); await page.waitForTimeout(2000); t = await txt();
E.check('OPS', 'polish operator Polish page: no Waiting for polish', !/Waiting for polish/.test(t) && /At polish/i.test(t));
await E.as(P, 'Gopal'); await E.go(P, '/laser'); await page.waitForTimeout(2000); t = await txt();
E.check('OPS', 'plant head still sees the waiting list and Dept transfer', /Waiting for laser|older (or boxed )?chocolate/i.test(t) && /Dept transfer/.test(t));
await P.browser.close(); process.exit(0);
