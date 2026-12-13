// Print on iPhone home-screen app → PDF via share sheet (owner 09-12-2026 "print option in mobile not working").
// ?pdf forces the PDF path on a desktop browser; the PDF is checked for page count, paper size and real content.
import * as E from './engine.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const q = (sql) => execFileSync('psql', ['postgresql://postgres:postgres@127.0.0.1:54322/postgres', '-qAt', '-c', sql], { encoding: 'utf8' }).trim();
const job = q(`select id from laser_jobs order by issued_at desc limit 1`);
const batch = q(`select batch_no from batches b where exists (select 1 from cycles c where c.batch_id = b.id) order by created_at desc limit 1`);
const P = await E.floorPhone('pdfprint', new Date()); const { page } = P;
await E.as(P, 'Jaivik'); await E.onlineSession(P, 'Jaivik');

const grab = async (click) => {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), click()]);
  const f = `screenshots/${d.suggestedFilename()}`; await d.saveAs(f); const b = fs.readFileSync(f);
  const s = b.toString('latin1'); const boxes = [...s.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [Math.round(+m[1] / 72 * 25.4), Math.round(+m[2] / 72 * 25.4)]);
  return { name: d.suggestedFilename(), bytes: b.length, pages: boxes.length, boxes, ok: s.startsWith('%PDF-1.4') && s.trimEnd().endsWith('%%EOF') };
};

await E.go(P, '/labels?choc=C1066,C1001&pdf'); await page.locator('.label').nth(1).waitFor({ timeout: 20000 }); await page.waitForTimeout(1500);
let r = await grab(() => page.getByRole('button', { name: 'Print', exact: true }).click());
E.check('PDF', 'thermal labels: one 50 × 30 mm page per label', r.ok && r.pages === 2 && r.boxes.every(([w, h]) => w === 50 && h === 30) && r.bytes > 20000, JSON.stringify(r));
E.check('PDF', 'page looks normal again after making the PDF', await page.getByRole('button', { name: 'Print', exact: true }).isVisible());

await E.go(P, `/challan?type=laser&ids=${job}&pdf`); await page.locator('.challan').first().waitFor({ timeout: 20000 }); await page.waitForTimeout(1500);
r = await grab(() => page.getByRole('button', { name: 'Print / PDF' }).click());
E.check('PDF', 'challan: A4 PDF', r.ok && r.pages >= 1 && r.boxes.every(([w, h]) => w === 210 && h === 297) && r.bytes > 50000, JSON.stringify(r));

if (batch) {
  await E.go(P, `/result?q=${encodeURIComponent(batch)}&pdf`); await page.waitForTimeout(4000);
  const btn = page.getByRole('button', { name: 'Print', exact: true });
  if (await btn.isVisible().catch(() => false)) {
    r = await grab(() => btn.click());
    E.check('PDF', 'batch result: A4 landscape PDF', r.ok && r.boxes.every(([w, h]) => w === 297 && h === 210), JSON.stringify(r));
  }
}

// without ?pdf on a desktop the normal print dialog is used (no PDF made)
await E.go(P, '/labels?choc=C1066'); await page.locator('.label').first().waitFor({ timeout: 20000 });
await page.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
await page.getByRole('button', { name: 'Print', exact: true }).click(); await page.waitForTimeout(500);
E.check('PDF', 'desktop / Android: normal print dialog', await page.evaluate(() => window.__printed) === 1);

await P.browser.close(); process.exit(0);
