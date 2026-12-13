// Photos on a challan (owner 10-12-2026): add from camera / gallery, shown and printed with the challan, × removes a wrong one.
import * as E from './engine.mjs';
const job = E.sql(`select id, coalesce(challan_no, job_no) no from laser_jobs where deleted_at is null order by issued_at desc limit 1`)[0];
if (!job) { console.log('no laser job locally'); process.exit(0); }
const P = await E.floorPhone('chphoto', new Date()); const { page } = P;
await E.as(P, 'Jaivik'); await E.onlineSession(P, 'Jaivik');
await E.go(P, `/challan?type=laser&ids=${job.id}`);
await page.getByText('Delivery challan', { exact: true }).waitFor({ timeout: 60000 });
const sec = page.getByRole('region', { name: 'Challan photos' });
E.check('CHPH', 'challan offers "Add photos"', await sec.getByText('Add photos to this challan').isVisible());
await sec.locator('input[type="file"]').setInputFiles(process.env.CH_PHOTO ?? E.PHOTO);
await sec.getByRole('button', { name: /Add 1 photo to the challan/ }).click();
const img = sec.getByRole('img', { name: 'Challan photo' });
E.check('CHPH', 'photo appears on the challan', await img.first().waitFor({ timeout: 30000 }).then(() => true, () => false));
E.check('CHPH', 'DB: photo linked to the job', E.sql(`select count(*)::int n from photos where entity_type = 'challan_laser' and entity_id = '${job.id}' and deleted_at is null`)[0].n >= 1);
await page.emulateMedia({ media: 'print' }); await page.screenshot({ path: 'screenshots/CHALLAN_photo_print.png', fullPage: true });
E.check('CHPH', 'photo is on the printed challan; add box is not', await img.first().isVisible() && !(await sec.getByText('Add photos to this challan').isVisible()));
await page.emulateMedia({ media: 'screen' });
page.on('dialog', (d) => void d.accept());
const n0 = await img.count();
await sec.getByRole('button', { name: 'Remove photo' }).first().click(); await page.waitForTimeout(1500);
E.check('CHPH', '× takes the photo off', await img.count() === n0 - 1);
await P.browser.close(); process.exit(0);
