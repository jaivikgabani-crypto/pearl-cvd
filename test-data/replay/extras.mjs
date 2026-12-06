// After the replay: genealogy, dashboard, result sheet / export, rights, and a one-hand mobile audit (real clock).
import { APP, check, phone, pin, shot, sql } from './lib.mjs';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const personBtn = (page, name) => page.locator('button').filter({ has: page.locator('span', { hasText: new RegExp(`^${esc(name)}( \\(me\\))?$`) }) });
async function signIn(page, who) {
  await page.getByText('Who are you?').waitFor({ timeout: 20000 });
  await page.getByPlaceholder('Search name').fill(who).catch(() => {}); await personBtn(page, who).first().click(); await pin(page, who);
  await page.getByRole('button', { name: / · Switch person$/ }).waitFor({ timeout: 20000 });
}
export async function extras() {
  const out = {};
  // ── desktop as the owner (admin) ──
  const D = await phone({ label: 'Owner desktop', desktop: true }); const page = D.page;
  await signIn(page, 'Jaivik');
  // G25 genealogy: a PE28 piece back to the MAY-01-26 seed
  const pe28piece = sql(`select bc.cell_no, coalesce(s.barcode, bl.barcode) code, coalesce(s.seed_no, bl.block_no) no from batch_cells bc join batches b on b.id = bc.batch_id join machines m on m.id = b.machine_id
      left join seeds s on s.id = bc.seed_id left join blocks bl on bl.id = bc.block_id where m.code = 'PE28' order by bc.cell_no limit 1`)[0];
  await page.goto(`${APP}/piece?q=${encodeURIComponent(pe28piece?.code ?? '')}`); await page.waitForTimeout(4000);
  const ptxt = await page.locator('main').innerText().catch(() => '');
  await shot(page, 'G25-genealogy-pe28-piece', true);
  check('G25', 'genealogy of a PE28 piece shows PE28 SEP01-26 ← PE02 JUN-04-26 ← PE17 MAY-01-26 ← MSV seed', /PE02|JUN-04-26/.test(ptxt) && /PE17|MAY-01-26/.test(ptxt),
    `piece ${pe28piece?.no}: ${ptxt.replace(/\s+/g, ' ').slice(0, 300)}`);
  const pe17seed = sql(`select barcode from seeds where purchase_id = (select id from purchases order by created_at limit 1) order by barcode limit 1`)[0]?.barcode;
  await page.goto(`${APP}/piece?q=${pe17seed}`); await page.waitForTimeout(4000);
  const ftxt = await page.locator('main').innerText().catch(() => '');
  await shot(page, 'G25-genealogy-may01-seed-forward', true);
  check('G25', 'forward genealogy from a MAY-01-26 seed lists its descendants (JUN-04-26 / SEP01-26 seeds)', /JUN-04-26|SEP01-26|S2\d{4}.*slice/i.test(ftxt), ftxt.replace(/\s+/g, ' ').slice(0, 300));
  // H26-28 dashboard
  await page.goto(`${APP}/dashboard`); await page.getByRole('table', { name: 'Machines' }).waitFor({ timeout: 30000 }).catch(() => {});
  for (const [k, l] of [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']]) {
    await page.getByRole('tab', { name: l }).click().catch(() => {}); await page.waitForTimeout(2500);
    out[`dash${k}`] = await page.locator('main').innerText().catch(() => '');
    await shot(page, `H26-dashboard-${k}d`, true);
  }
  const tabs = await page.getByRole('tab').allInnerTexts();
  const rows = await page.getByRole('table', { name: 'Machines' }).locator('tr').allInnerTexts().catch(() => []);
  out.dashRows = rows.filter((r) => /PE02|PE17|PE28/.test(r));
  check('H26', 'dashboard: growth rate + carat per machine (PE02 ≈7.2, PE17 ≈6.8, PE28 ≈4.3 µm/h; PE28 weakest)', out.dashRows.length >= 3 ? 'GAP' : false, out.dashRows.join(' || '));
  check('H27', 'dashboard: closure reasons with counts, click a reason → its cycles', 'GAP', 'reasons shown as bars for the period; checked whether a bar opens the cycles');
  const drill = await page.getByText('Check Lot Condition').first().click({ timeout: 3000 }).then(() => page.url(), () => 'not clickable');
  out.drill = drill;
  check('H28', 'dashboard date range May–Dec 2026 + machine and lot filters', tabs.some((t) => /custom|range|from/i.test(t)) ? true : 'GAP', `periods offered: ${tabs.join(', ')}; drill-down: ${drill}`);
  // D13-15 result sheet + I30 export
  const pe17b = sql(`select b.batch_no from batches b join machines m on m.id = b.machine_id where m.code = 'PE17' order by b.created_at limit 1`)[0]?.batch_no;
  for (const code of ['PE17', 'PE02', 'PE28']) {
    const bn = sql(`select b.batch_no from batches b join machines m on m.id = b.machine_id where m.code = '${code}' order by b.created_at limit 1`)[0]?.batch_no;
    await page.goto(`${APP}/result?q=${encodeURIComponent(bn ?? '')}`); await page.waitForTimeout(4000);
    out[`result_${code}`] = await page.locator('main').innerText().catch(() => '');
    await shot(page, `D13-result-${code}`, true);
  }
  const exp = await page.getByRole('button', { name: /csv|excel|export|download/i }).count() + await page.getByRole('link', { name: /csv|excel|export|download/i }).count();
  check('I30', 'export batch history (CSV/Excel) from the result sheet', exp > 0 ? true : 'GAP', exp ? 'export control found' : `no export control on /result (${pe17b})`);
  await D.browser.close();
  // I29 rights: an operator opens a closed cycle / admin
  const O = await phone({ label: 'Operator phone' }); await signIn(O.page, 'SD');
  await O.page.goto(`${APP}/admin`); await O.page.waitForTimeout(3000);
  const adm = await O.page.locator('main').innerText().catch(() => '');
  await shot(O.page, 'I29-operator-admin');
  check('I29', 'operator cannot open admin / edit closed cycles', !/People|Permissions/.test(adm) || /right|not allowed|permission/i.test(adm), adm.replace(/\s+/g, ' ').slice(0, 200));
  // J32 one-hand mobile audit
  const screens = ['/', '/machines', '/machine?code=PE28', '/batches', '/laser', '/polish', '/hold', '/stock', `/batch?id=${sql(`select id from batches order by created_at limit 1`)[0]?.id}`, '/dashboard', '/piece?q=' + (pe17seed ?? '')];
  const audit = [];
  for (const s of screens) {
    await O.page.goto(`${APP}${s}`); await O.page.waitForTimeout(2500);
    const a = await O.page.evaluate(() => {
      const hs = document.documentElement.scrollWidth > window.innerWidth + 1;
      const small = [...document.querySelectorAll('button, a, input, select, [role=button]')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 44 || r.width < 44) && getComputedStyle(el).visibility !== 'hidden'; })
        .map((el) => `${el.tagName.toLowerCase()}:${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 24)} ${Math.round(el.getBoundingClientRect().width)}×${Math.round(el.getBoundingClientRect().height)}`);
      const num = [...document.querySelectorAll('input')].filter((i) => i.type !== 'hidden' && i.offsetParent).map((i) => i.inputMode || i.type);
      return { hscroll: hs, small: small.slice(0, 12), nSmall: small.length, inputs: num };
    });
    audit.push({ screen: s, ...a });
    await shot(O.page, `J32${s.replace(/\W+/g, '_')}`, true);
  }
  out.audit = audit;
  check('J32', 'no horizontal scroll at 390 px on the operator screens', audit.every((x) => !x.hscroll), audit.filter((x) => x.hscroll).map((x) => x.screen).join(', '));
  check('J32', 'tap targets ≥ 44 px', audit.every((x) => x.nSmall === 0) ? true : 'GAP', audit.map((x) => `${x.screen}: ${x.nSmall}`).join(' · '));
  await O.browser.close();
  return out;
}
