// Replay engine: drives the real UI on a phone, on the sheet's clock, signed by the person on the sheet.
// Every floor action goes through the app's own offline outbox → sync, exactly as on the floor.
import { APP, PHOTO, check, exec, clockTo, ist, phone, pin, shot, sql, syncWait } from './lib.mjs';

export const STAFF_NAMES = ['Gopal', 'SD', 'SP', 'AY', 'DK', 'Roshan', 'Jayesh', 'Raj', 'JS', 'RJ', 'Sauvendra', 'Jaivik'];
export const stats = { unknownSigners: {}, blanks: [], syncErrors: [], readings: 0, notes: [] };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** sheet signer → staff name; unknown scribbles are signed by Gopal and counted */
export function signer(s, where = '') {
  if (s && STAFF_NAMES.includes(s)) return s;
  const k = s ?? '(blank)'; stats.unknownSigners[k] = (stats.unknownSigners[k] ?? 0) + 1;
  if (where) stats.notes.push(`unknown signer ${k} at ${where} → Gopal`);
  return 'Gopal';
}
/** "(?)" or null → blank (left empty, listed as a data question) */
export function val(v, where) { if (v == null) return ''; if (typeof v === 'string' && /\?/.test(v)) { stats.blanks.push(`${where}: ${v}`); return ''; } return String(v); }
export const at = (d, t) => {   // a time read as uncertain on the scan ("05:47 AM(?)") is used as written and logged
  if (typeof t === 'string' && t.includes('(?)')) { const k = `${d} ${t}`; if (!stats.blanks.includes(`time ${k}`)) stats.blanks.push(`time ${k}`); t = t.replace('(?)', '').trim(); }
  return ist(d, t);
};
const localInput = (d) => { const x = new Date(d.getTime() + 5.5 * 3600e3); return x.toISOString().slice(0, 16); };   // datetime-local in IST

/** a phone whose online PIN check is blocked, so sessions are opened offline at the phone's (sheet) time */
export async function floorPhone(label, when, opts = {}) {
  const P = await phone({ label, at: when, ...opts });
  await P.page.route('**/rest/v1/rpc/open_person_session', (r) => r.abort());
  await P.page.route('**/rest/v1/rpc/close_person_session', (r) => r.abort());
  P.who = null; P.since = 0; P.now = when;
  return P;
}

/** move the phone clock forward to `when` (never backwards) */
export async function tick(P, when) {
  if (when.getTime() < P.now.getTime()) { stats.notes.push(`${P.label}: clock asked to go back ${P.now.toISOString()} → ${when.toISOString()} (kept)`); return; }
  P.now = when; await clockTo(P, when);
}

const personBtn = (page, name) => page.locator('button').filter({ has: page.locator('span', { hasText: new RegExp(`^${esc(name)}( \\(me\\))?$`) }) });

/** make sure `who` is the signed-in person with a fresh (<11 h) session at the phone's time */
export async function as(P, who) {
  const { page } = P;
  if (P.who === who && P.now.getTime() - P.since < 11 * 3600e3) return;
  const picker = page.getByText('Who are you?'), sw = page.getByRole('button', { name: / · Switch person$/ });
  // whoever is signed in (known or not, e.g. a session left from an online sign-in): open the picker
  if (await Promise.race([picker.waitFor({ timeout: 10000 }).then(() => 'p'), sw.waitFor({ timeout: 10000 }).then(() => 's')]).catch(() => '') === 's' && !(await picker.isVisible().catch(() => false))) await sw.click({ timeout: 5000 }).catch(() => {});   // the picker may already be opening
  await picker.waitFor({ timeout: 20000 });
  const search = page.getByPlaceholder('Search name'); if (await search.isVisible().catch(() => false)) await search.fill(who);
  await personBtn(page, who).first().click(); await pin(page, who);
  await page.getByRole('button', { name: / · Switch person$/ }).waitFor({ timeout: 20000 });
  P.who = who; P.since = P.now.getTime();
}

/** the PIN pad is open for the signed-in person (or a "who signs?" list first) */
// isVisible() does not wait: wait for whichever comes first (name list or PIN box), then act
async function firstOf(page, list) {
  const box = page.getByRole('textbox', { name: 'PIN', exact: true }).last();
  return Promise.race([list.waitFor({ timeout: 15000 }).then(() => 'list'), box.waitFor({ timeout: 15000 }).then(() => 'pin')]).catch(() => 'none');
}
export async function signAs(page, who) {
  if (await firstOf(page, page.getByText(/: who signs\?$/)) === 'list') await personBtn(page, who).first().click();
  try { await pin(page, who); }
  catch (e) { await shot(page, `fail-pin-${who}-${Date.now()}`, true); stats.notes.push(`PIN box missing for ${who}: ${(await page.locator('main').innerText().catch(() => '')).slice(-300).replace(/\s+/g, ' ')}`); throw e; }
}

/** after a page load the cached person session may have expired (clock moved on) → sign in again */
export async function ensure(P) {
  const { page } = P;
  const who = page.getByText('Who are you?'), me = page.getByRole('button', { name: / · Switch person$/ });
  await Promise.race([who.waitFor({ timeout: 20000 }), me.waitFor({ timeout: 20000 })]).catch(() => {});
  if (await who.isVisible().catch(() => false)) { const w = P.who ?? 'Gopal'; P.who = null; await as(P, w); }
}
export async function go(P, path) { await P.page.goto(`${APP}${path}`); await ensure(P); }
export async function openMachine(P, code) {
  const { page } = P;
  if (!page.url().includes(`/machine?code=${code}`)) await go(P, `/machine?code=${code}`);
  await page.getByRole('heading').first().waitFor({ timeout: 20000 });
}
const action = (page, re) => page.getByRole('button', { name: re }).first();

/** 8-step cleaning checklist; `who` = { window, chamber, moly, layout_made, put_layout, condition, pre_leak, final } */
export async function checklist(P, code, who, { leak, where } = {}) {
  const { page } = P; await go(P, `/machine?code=${code}`);   // always reload: the floor view after a cycle end can be stale
  const btn = action(page, /^(Cleaning checklist|Continue checklist)/);
  if (!(await btn.waitFor({ timeout: 20000 }).then(() => true, () => false))) { await settle(P, `${where} before checklist`); await go(P, `/machine?code=${code}`); }
  await btn.click({ timeout: 30000 });
  const keys = ['window', 'chamber', 'moly', 'layout_made', 'put_layout', 'condition', 'pre_leak', 'final'];
  for (let i = 0; i < 8; i++) {
    const s = signer(who?.[keys[i]], `${where} checklist step ${i + 1}`);
    await page.locator('ol li button').nth(i).click();
    if (i === 6 && leak != null && val(leak, `${where} pre leak`)) await page.getByRole('textbox', { name: /^Leak rate/ }).fill(String(leak)).catch(() => {});
    await page.getByRole('button', { name: 'Done · sign with PIN' }).click();
    await signAs(page, s);
    await page.locator('ol li').nth(i).getByText('✓').waitFor({ timeout: 15000 });
  }
  await page.getByText('All steps done').waitFor();
  await page.getByRole('button', { name: 'Continue' }).click();
}

/** 3-4-3 staggered → square grid of a 17 mm seed in an 80 mm holder (4×4, all 16 cells usable) */
export const LAYOUT = {   // rows 2-4 (row 1 of the 4×4 grid loses its corner cell to the round holder)
  '3-4-3': [[2, 1], [2, 2], [2, 3], [3, 1], [3, 2], [3, 3], [3, 4], [4, 1], [4, 2], [4, 3]],
  '3x3': [[2, 1], [2, 2], [2, 3], [3, 1], [3, 2], [3, 3], [4, 1], [4, 2], [4, 3]],
  '2-4-2': [[2, 2], [2, 3], [3, 1], [3, 2], [3, 3], [3, 4], [4, 2], [4, 3]],
};

/** Make a batch on the machine: pieces in cell order (piece numbers), recipe, seed make, treatment, moly text */
export async function loadBatch(P, code, { pieces, layout, recipe, seedMake, treatment, moly, notes, where, seedSize = '17', spots: given, photo = PHOTO }) {
  const { page } = P; await go(P, `/machine?code=${code}`);   // fresh piece list
  await action(page, /^Make a new batch here/).click({ timeout: 20000 });
  await page.getByRole('combobox', { name: 'Recipe' }).selectOption({ label: recipe }).catch(async () => { stats.notes.push(`${where}: recipe ${recipe} not in the list`); });
  await page.getByRole('textbox', { name: /^Seed size/ }).fill(String(seedSize)); await page.getByRole('textbox', { name: /^Holder size/ }).fill('80');
  const spots = given ?? LAYOUT[layout];
  for (let i = 0; i < pieces.length; i++) {
    const [r, c] = spots[i];
    await page.getByRole('gridcell', { name: `Empty r${r} c${c}`, exact: true }).click();
    const box = page.getByRole('textbox', { name: 'Search pieces' }); await box.fill(pieces[i]); await page.waitForTimeout(150); await box.press('Enter');   // barcode, as a scan
    await page.getByRole('gridcell', { name: new RegExp(`^Cell ${i + 1} `) }).waitFor({ timeout: 10000 });
  }
  await page.getByText('More details (optional)').click();
  if (seedMake) await page.getByRole('textbox', { name: /^Seed make/ }).fill(seedMake);
  if (treatment) await page.getByRole('textbox', { name: /^Treatment time/ }).fill(treatment);
  if (moly) await page.getByRole('textbox', { name: /^Moly stacking/ }).fill(moly).catch(() => stats.notes.push(`${where}: no moly text box`));
  if (notes) await page.getByRole('textbox', { name: /^Notes/ }).fill(notes).catch(() => {});
  if (!moly) stats.notes.push(`${where}: no moly stacking on the sheet`);
  await page.locator('input[type=file]').first().setInputFiles(photo);   // plotting photo, needed when making a batch (owner 07-12-2026)
  await page.getByAltText('Plotting photo').waitFor();
  await shot(page, `${where}-load`.replace(/\W+/g, '_'));
  await page.getByRole('button', { name: new RegExp(`Save batch \\(${pieces.length} pcs\\)`) }).click();
  await signAs(page, P.who);
  await page.waitForTimeout(800); await shot(page, `${where}-load-saved`.replace(/\W+/g, '_'));
  const err = await page.getByRole('alert').first().innerText({ timeout: 1000 }).catch(() => '');
  if (err) throw new Error(`${where}: make batch refused: ${err}`);
  await page.getByText(/number on sync|Start cycle 1/).first().waitFor({ timeout: 20000 });
}

/** Start the next cycle at the sheet start time */
export async function startCycle(P, code, { when, runNo, microscope, remark, heights, hold, where, batchNo }) {
  const { page } = P; await openMachine(P, code);
  await action(page, /^Start cycle/).click({ timeout: 20000 });
  // more than one batch can go in: pick the one on the sheet (the machine's own older batch is pre-picked otherwise)
  if (batchNo) { const r = page.getByRole('radio', { name: `Batch ${batchNo}` }); if (await r.waitFor({ timeout: 3000 }).then(() => true, () => false)) await r.check(); }
  await page.locator('input[type=datetime-local]').fill(localInput(when));
  // cycle 1: the plotting photo taken when the batch was made is used (owner 07-12-2026), no new photo
  const reuse = await page.getByLabel('Batch plotting photo').waitFor({ timeout: 4000 }).then(() => true, () => false);
  if (reuse) stats.notes.push(`${where}: cycle 1 uses the batch plotting photo`);
  else { await page.locator('input[type=file]').first().setInputFiles(PHOTO); await page.getByAltText('Plotting / layout photo').first().waitFor(); }
  for (const [no, reason] of Object.entries(hold ?? {})) {
    await page.getByRole('button', { name: `Cell ${no}`, exact: true }).click();
    const dlg = page.getByRole('dialog', { name: 'Hold piece' }); const b = dlg.getByRole('button', { name: new RegExp(reason, 'i') });
    if (await b.count()) await b.first().click(); else await dlg.getByRole('button').first().click();
  }
  if (heights) {
    await page.getByRole('button', { name: /^Start heights per cell/ }).click();
    for (const [no, h] of Object.entries(heights)) { const v = val(h, `${where} start cell ${no}`); if (v) await page.getByRole('textbox', { name: new RegExp(`^Cell ${no}\\b`) }).fill(v); }
  }
  if (runNo) await page.getByRole('textbox', { name: 'Run name' }).fill(runNo);   // at the top of the form (owner 10-12-2026)
  await page.getByText(/^More details \(/).click();
  if (microscope) await page.getByLabel('Microscope checked by').selectOption({ label: signer(microscope, `${where} microscope`) });
  if (remark) await page.getByRole('textbox', { name: /^Remark/ }).fill(remark);
  const summary = await page.getByLabel('Pieces summary').textContent();
  await shot(page, `${where}-start`.replace(/\W+/g, '_'));
  await page.getByRole('button', { name: 'Start cycle · sign with PIN' }).click();
  await signAs(page, P.who);
  await action(page, /^Add reading/).waitFor({ timeout: 20000 });
  return summary;
}

/** one running-sheet row */
export async function reading(P, code, row, { first = false, where } = {}) {
  const { page } = P; await openMachine(P, code);
  const [d, t, , temp, power, rp, chSet, chAct, plSet, plAct, sign] = row;
  await tick(P, at(d, t)); await as(P, signer(sign, `${where} ${d} ${t}`));
  await openMachine(P, code);
  await action(page, /^Add reading/).click({ timeout: 20000 });
  const w = `${where} ${d} ${t}`;
  const fill = async (name, v) => { const box = page.getByRole('textbox', { name, exact: true }); await box.fill(val(v, `${w} ${name}`)); };
  await fill('Temp', temp); await fill('Power', power); await fill('RP', rp);
  await fill('Chamber Set', chSet); await fill('Chamber Act.', chAct); await fill('Plenum Set', plSet); await fill('Plenum Act.', plAct);
  if (first) await fill('H2', 500);
  const only = page.getByRole('button', { name: 'Save only', exact: true });
  if (await only.isVisible().catch(() => false)) await only.click(); else await page.getByRole('button', { name: /^Save reading/ }).click();
  const same = page.getByRole('button', { name: 'Save anyway' });
  const pad = page.getByRole('textbox', { name: 'PIN', exact: true });
  await Promise.race([same.waitFor({ timeout: 8000 }), pad.waitFor({ timeout: 8000 })]).catch(() => {});
  if (await same.isVisible().catch(() => false)) await same.click();
  await signAs(page, P.who);
  await action(page, /^Add reading/).waitFor({ timeout: 20000 });
  stats.readings++;
}

/** End the cycle: reason, end time, chocolate weight, final grid, photo */
export async function endCycle(P, code, { when, reason, finals, weight, remark, leak, where, final = false }) {
  const { page } = P; await openMachine(P, code);
  await tick(P, when);
  await action(page, /^End cycle/).click({ timeout: 20000 });
  await page.getByLabel('End reason').selectOption({ label: reason });
  await page.locator('input[type=datetime-local]').fill(localInput(when));
  await page.getByRole('button', { name: /^Chocolate/ }).click();
  for (let i = 0; i < finals.length; i++) {
    const box = page.getByLabel(/^Final height cell \d+$/); await box.waitFor();
    await box.fill(val(finals[i], `${where} final cell ${i + 1}`)); await box.press('Enter'); await page.waitForTimeout(80);
  }
  await page.getByRole('textbox', { name: /^Weight/ }).fill(String(weight));
  if (final) await page.getByLabel(/^Final (cycle|chocolate)/).check();
  if (leak) { await page.getByText(/More details \(post leak rate\)/).click().catch(() => {}); await page.getByRole('textbox', { name: /^Post leak rate/ }).fill(String(leak)).catch(() => {}); }
  if (remark) await page.getByRole('textbox', { name: /^Remark/ }).fill(remark).catch(() => {});
  await page.locator('input[type=file]').last().setInputFiles(PHOTO);
  await page.getByAltText('Result photo').waitFor();
  const live = await page.getByLabel('Live results').innerText();
  await shot(page, `${where}-end`.replace(/\W+/g, '_'));
  await page.getByRole('button', { name: 'End cycle · sign with PIN' }).click();
  await signAs(page, P.who);
  const card = page.getByRole('alertdialog', { name: /Cycle ended/ });
  if (await card.waitFor({ timeout: 8000 }).then(() => true, () => false)) { const later = card.getByRole('button', { name: 'Later' }); if (await later.isVisible().catch(() => false)) await later.click(); else await card.click().catch(() => {}); }
  return live.replace(/\n/g, ' ');
}

export async function settle(P, where) {
  const bad = await syncWait(P, 180000);
  if (bad.length) { stats.syncErrors.push({ where, bad }); console.log('SYNC NOT APPLIED', where, JSON.stringify(bad).slice(0, 600)); }
  return bad;
}

export const REASON = { CLC: 'Check Lot Condition', IOP: 'Inclusion On Pcs', DOP: 'Dots on Pcs', LP: 'Low Power', POH: 'PCS OVER HEAT', POHT: 'Pcs Over Height',
  ARC: 'Auto Recipe Closed', VENT: 'Auto Shut - Ventilation Error', ASD: 'Auto Shut Down', PC: 'Pcs Crack', SHSC: 'UNEVEN HIT' };

export { check, sql, shot, pin, ist };
export { APP, PHOTO, exec, results } from './lib.mjs';

/** Purchase seeds at /purchase (needs internet: numbers come from the server). Uses an online session; the purchase DATE is the sheet date. */
export async function purchaseSeeds(P, { date, rows, notes, who = 'Gopal', where, photo = PHOTO, size = '20/20', supplier }) {
  const { page } = P;
  await onlineSession(P, who);
  await page.goto(`${APP}/purchase`);
  await page.getByRole('button', { name: 'Seeds', exact: true }).click({ timeout: 20000 });
  const [dd, mm, yy] = date.split('-'); await page.locator('input[type=date]').fill(`20${yy}-${mm}-${dd}`);
  if (notes) await page.getByRole('textbox', { name: 'Notes' }).fill(notes);
  if (supplier) await page.getByLabel('Supplier').selectOption({ label: supplier });
  await page.getByLabel('Size family').selectOption(size);
  await page.getByText(/^Paste from Excel/).click();
  await page.locator('textarea').fill(rows.map((r) => [r.ct, r.l ?? '', r.w ?? '', r.h ?? ''].join('\t')).join('\n'));
  await page.getByRole('button', { name: 'Add pasted rows' }).click();
  await page.locator('input[type=file]').last().setInputFiles(photo);   // a photo of the pieces is needed (owner 08-12-2026)
  await page.getByAltText('Photo of the purchased seeds').waitFor();
  await shot(page, `${where}-purchase`.replace(/\W+/g, '_'), true);
  await page.getByRole('button', { name: 'Save purchase' }).click(); await pin(page, who);
  await page.getByRole('heading', { name: /^Saved / }).waitFor({ timeout: 30000 });
  const items = await page.locator('main ul li').allInnerTexts();
  await shot(page, `${where}-purchase-saved`.replace(/\W+/g, '_'), true);
  await offlineAgain(P);
  return items;
}
/** screens that read the server as the person (purchase, polish board) need a real server-side person session */
export async function onlineSession(P, who) {
  const { page } = P;
  await page.unroute('**/rest/v1/rpc/open_person_session').catch(() => {});
  P.who = null; await page.goto(`${APP}/`); await page.waitForTimeout(500);
  if (await page.getByRole('button', { name: / · Switch person$/ }).isVisible().catch(() => false)) await page.getByRole('button', { name: / · Switch person$/ }).click();
  await page.getByText('Who are you?').waitFor({ timeout: 20000 });
  await page.getByPlaceholder('Search name').fill(who).catch(() => {}); await personBtn(page, who).first().click(); await pin(page, who);
  await page.getByRole('button', { name: / · Switch person$/ }).waitFor({ timeout: 20000 });
  P.who = who; P.since = P.now?.getTime?.() ?? Date.now();
}
/** back to offline-session mode for the floor */
export async function offlineAgain(P) {
  const { page } = P;
  await page.route('**/rest/v1/rpc/open_person_session', (r) => r.abort());
  await page.getByRole('button', { name: / · Switch person$/ }).click().catch(() => {}); P.who = null;
}

const card = async (page, re) => { const c = page.getByRole('alertdialog', { name: re }); const ok = await c.waitFor({ timeout: 8000 }).then(() => true, () => false); if (ok) await c.click().catch(() => {}); return ok; };

/** Laser issue: pieces (search text each), processes, operator */
export async function laserIssue(P, { pieces, processes, to, remarks, where, batchId }) {
  const { page } = P;
  if (batchId) { await go(P, `/laser?pieces=${batchId}`); await page.getByRole('group', { name: 'Process' }).waitFor({ timeout: 20000 }); }
  else { await go(P, '/laser'); await page.getByRole('button', { name: 'Issue', exact: true }).click({ timeout: 20000 }); }
  for (const q of batchId ? [] : pieces) {
    await page.getByRole('textbox', { name: 'Search pieces' }).fill(q);
    await page.locator('ul li button').filter({ hasText: q }).first().click({ timeout: 10000 });
  }
  for (const pr of processes) await page.getByRole('group', { name: 'Process' }).getByRole('button', { name: pr, exact: true }).click();
  await page.getByLabel('Issue to').selectOption({ label: to });
  if (remarks) await page.getByRole('textbox', { name: 'Remarks' }).fill(remarks);
  await shot(page, `${where}-laser-issue`.replace(/\W+/g, '_'));
  await page.getByRole('button', { name: new RegExp(`^Issue ${pieces.length} pcs`) }).click();
  await signAs(page, P.who); await card(page, /Issued to laser/);
}
/** hand-over confirmation (owner 11-12-2026): the paper sheets have no such step, so the replay has the receiver confirm
 *  every open hand-over before anything comes back (the confirm itself is tested on two phones in handover.mjs) */
export function confirmHandovers() {
  // a data-changing WITH cannot sit inside sql()'s wrapper (Postgres refuses it): run it as a plain statement
  exec(`update handovers set status = 'accepted', done_at = now(), done_by = to_person where status = 'pending_receipt'`);
}
async function openJob(P, to, piece) {   // piece: a piece number in the job (picks it when several jobs are open with the same person)
  confirmHandovers();
  const { page } = P; await go(P, '/laser');
  const row = piece ? page.getByRole('button').filter({ has: page.getByText(new RegExp(`^${esc(to)} · \\d+ pcs? · (.*, )?${esc(piece)}(,|$)`)) }).first()
    : page.getByRole('button').filter({ hasText: new RegExp(`${esc(to)} · \\d+ pcs? · `) }).first();
  await row.waitFor({ timeout: 30000 }); await row.click();
}
export async function returnedBy(page, to, me) {
  if (await firstOf(page, page.getByText('Tap the name. Only you enter your PIN next.')) === 'list') await personBtn(page, to).first().click();
  await signAs(page, me);
}
/** Facing receive (same piece back, new size) */
export async function laserReceiveFacing(P, { to, rows, where }) {
  const { page } = P; await openJob(P, to);
  for (let i = 0; i < rows.length; i++) {
    const sec = page.locator('section').filter({ has: page.getByRole('textbox', { name: /^Ct/ }) }).nth(i);
    for (const [k, lab] of [['ct', /^Ct/], ['l', /^L\b/], ['w', /^W\b/], ['h', /^H\b/]]) if (rows[i][k] != null) await sec.getByRole('textbox', { name: lab }).fill(String(rows[i][k]));
  }
  await shot(page, `${where}-laser-receive`.replace(/\W+/g, '_'));
  await page.getByRole('button', { name: /^Receive \d+ pcs · sign with PIN/ }).click();
  await returnedBy(page, to, P.who); await card(page, /Received/);
}
/** Separate receive: a chocolate comes back as separate pieces; heights per piece ('hold:<why>' holds it), total weight */
export async function laserReceiveSeparate(P, { to, heights, total, where, fromList = false, pieces = null }) {
  const { page } = P; await openJob(P, to);
  if (fromList) await page.getByRole('region', { name: 'Separated chocolates' }).getByRole('button').first().click({ timeout: 10000 }).catch(() => {});
  await page.getByText('Height after laser').first().waitFor({ timeout: 20000 });
  // (no extra wait: the app now shows the height entry only once the batch's pieces are loaded, bug 14)
  const seen = {};   // piece label → the sheet height meant for it (to re-type any entry the app did not take)
  for (const v of heights) {
    if (String(v).startsWith('hold:')) { await page.getByRole('button', { name: /^Hold this piece/ }).click({ timeout: 15000 }).catch(async (e) => { await shot(page, `${where}-hold-missing`.replace(/\W+/g, '_'), true); throw e; }); await page.getByLabel('Hold reason').fill(v.slice(5)); await page.getByRole('button', { name: 'Hold', exact: true }).click(); }
    else {
      const box = page.getByLabel(/^Height after laser piece \d+$/); await box.waitFor({ timeout: 10000 }); const label = await box.getAttribute('aria-label');
      if (!(label in seen)) seen[label] = v;
      await box.fill(val(v, `${where} laser height`)); await box.press('Enter');
      // wait until the app moved on (next piece, or the last one saved) before typing the next height
      await page.waitForFunction((l) => !document.querySelector(`[aria-label="${l}"]`) || document.querySelector(`[aria-label="${l}"]`).value === '', label, { timeout: 5000 }).catch(() => {});
      if (process.env.TRACE14) { const now = await page.locator('input[aria-label^="Height after laser"]').getAttribute('aria-label').catch(() => null);
        const tiles = await page.locator('[aria-label="Holder map"] button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label').replace('Go to piece ', ''))).catch(() => []);
        console.log('TRACE', where, `typed ${v} into ${label} → now ${now} | ${tiles.join(' ; ')}`); }
    }
    await page.waitForTimeout(150);
  }
  const missing = page.getByText(/^Enter the height of piece \d+, or hold it\.$/);   // last height not taken yet: type it again
  if (await missing.isVisible().catch(() => false)) { const last = heights.at(-1); const box = page.getByLabel(/^Height after laser piece \d+$/); await box.fill(val(last, `${where} laser height`)); await box.press('Enter'); await page.waitForTimeout(300); }
  for (const [label, v] of Object.entries(seen)) {   // any piece still empty (entry lost while the page was busy): go to it and type its height again
    const no = label.match(/(\d+)$/)[1], tile = page.getByRole('button', { name: `Go to piece ${no}`, exact: true });
    if (await tile.count()) { await tile.click(); const box = page.getByLabel(label, { exact: true }); await box.fill(val(v, `${where} laser height`)); await box.press('Enter'); await page.waitForTimeout(300); }
  }
  if (pieces) {   // Separate + Slice in one step: per going piece the continuing block (ct / L / W) + the seed(s) sliced off (ct / L / W / H)
    const nos = (await page.locator('input[aria-label^="Block piece "][aria-label$=" ct"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label'))))
      .map((l) => Number(l.match(/^Block piece (\d+) ct$/)[1]));
    for (let k = 0; k < nos.length; k++) {
      const no = nos[k], pc = pieces[k] ?? { block: {}, seeds: [] }, f = (lab, v) => page.getByLabel(lab, { exact: true }).fill(val(v, `${where} piece ${no} ${lab}`));
      await f(`Block piece ${no} ct`, pc.block.ct); await f(`Block piece ${no} length`, pc.block.l); await f(`Block piece ${no} width`, pc.block.w);
      const seeds = pc.seeds ?? [];
      if (!seeds.length) await page.getByRole('button', { name: `Remove Seed 1 piece ${no}`, exact: true }).click();
      for (let j = 0; j < seeds.length; j++) {
        if (j > 0) await page.locator(`[aria-label="Piece ${no}"]`).getByRole('button', { name: '+ Add seed' }).click();
        const q = seeds[j], nm = `Seed ${j + 1} piece ${no}`;
        await f(`${nm} ct`, q.ct); await f(`${nm} length`, q.l); await f(`${nm} width`, q.w); await f(`${nm} height`, q.h);
      }
    }
  } else if (total != null) { await page.getByLabel('Total weight of all pieces').fill(String(total)); }
  await shot(page, `${where}-laser-separate`.replace(/\W+/g, '_'));
  await page.getByRole('button', { name: /^Receive \d+ pcs/ }).click();
  await returnedBy(page, to, P.who);
  await card(page, /separate pieces|Received/);
}
/** Slice every block of the job into 2 parts: the block keeps its number (continuing piece), the slice becomes a NEW seed */
export async function laserSlice(P, { to, parts, where, pick }) {
  const { page } = P; await openJob(P, to, pick?.[0]);
  const cut = page.getByRole('region', { name: 'Blocks to cut' });
  for (let k = 0; k < parts.length; k++) {
    await cut.waitFor({ timeout: 20000 });
    // pick = block numbers in the order of parts (else the first block in the list)
    if (pick) await cut.getByRole('button').filter({ hasText: new RegExp(`\\b${esc(pick[k])}\\b`) }).first().click({ timeout: 10000 });
    else await cut.getByRole('button').first().click();
    const n = parts[k].length;   // 2 or more parts; a part with kind: 'block' is a sub-block (owner 08-12-2026), else a new seed
    await page.getByRole('group', { name: 'Number of parts' }).getByRole('button', { name: `${n} parts`, exact: true }).click(); await page.getByRole('button', { name: `Enter ${n} pieces →` }).click();
    for (const [j, d] of parts[k].entries()) {
      if (j > 0 && d.kind === 'block') await page.getByRole('group', { name: `Piece ${j + 1} becomes` }).getByRole('button', { name: 'Sub-block' }).click();
      await page.getByLabel(/^Cts/).fill(String(d.ct));
      for (const [key, lab] of [['l', /^Length mm/], ['w', /^Width mm/], ['h', /^Height mm/]]) { const v = val(d[key], `${where} slice ${k + 1}`); if (v) await page.getByLabel(lab).fill(v); }
      await page.getByRole('button', { name: /^Next: |^Review →/ }).click(); await page.waitForTimeout(150);
    }
    if (k === 0) await shot(page, `${where}-slice-review`.replace(/\W+/g, '_'));
    await page.getByRole('button', { name: 'Save · sign with PIN' }).click();
    await returnedBy(page, to, P.who);
    await card(page, /new seed number|Saved|Received/);
    if (k < parts.length - 1) await openJob(P, to, pick?.[k + 1]);   // the job closes after its last block
  }
}

/** Try to cut the first block of the slice job; returns the error shown if the app refuses, else null (and saves it) */
export async function laserSliceFirst(P, { to, part, where }) {
  const { page } = P; await openJob(P, to);
  const cut = page.getByRole('region', { name: 'Blocks to cut' }); await cut.waitFor({ timeout: 20000 });
  await cut.getByRole('button').first().click();
  await page.getByRole('button', { name: '2 parts' }).click(); await page.getByRole('button', { name: 'Enter 2 pieces →' }).click();
  const d = part[0];
  await page.getByLabel(/^Cts/).fill(String(d.ct));
  for (const [key, lab] of [['l', /^Length mm/], ['w', /^Width mm/], ['h', /^Height mm/]]) { const v = val(d[key], where); if (v) await page.getByLabel(lab).fill(v); }
  await page.getByRole('button', { name: /^Next: / }).click(); await page.waitForTimeout(400);
  const err = page.locator('p.text-red-600, [role=alert]').filter({ hasText: /more than|cannot/ });
  if (await err.count()) { const t = await err.first().innerText(); await shot(page, `${where}-slice-refused`.replace(/\W+/g, '_'), true); return t; }
  return null;
}
/** supervisor cancels the pending pieces of the laser job */
export async function laserCancel(P, { to, reason }) {
  const { page } = P; await openJob(P, to);
  await page.getByRole('button', { name: /^Cancel pending pieces/ }).click();
  await page.getByPlaceholder('Why cancel?').fill(reason);
  await page.getByRole('button', { name: 'Cancel job' }).click(); await signAs(page, P.who);
}

/** Polish a waiting batch (growth side) and receive the heights after polish */
export async function polish(P, { batchId, to = 'RJ', heights, where, sendAt, backAt, receiveOnly = false }) {
  const { page } = P;
  if (!receiveOnly) {
  if (sendAt) await tick(P, sendAt);
  await go(P, `/polish?batch=${batchId}`);
  await page.getByRole('group', { name: 'Side for the whole job' }).waitFor({ timeout: 20000 });
  { const sel = page.getByLabel('Given to', { exact: true }); await sel.waitFor();   // polish people show as "Name · polish"
    const lab = (await sel.locator('option').allTextContents()).find((t) => t === to || t.startsWith(`${to} ·`)); await sel.selectOption({ label: lab ?? to }); }
  await shot(page, `${where}-polish-issue`.replace(/\W+/g, '_'));
  await page.getByRole('button', { name: /Send \d+ pcs to polish · PIN/ }).click(); await signAs(page, P.who);
  await card(page, /Sent to polish/);
  await settle(P, `${where} polish issue`);
  }
  if (backAt) await tick(P, backAt);
  // the polish board is read from the server as the person (NOT_ALLOWED without a server-side session). Load it once online (the app
  // keeps a copy on the phone), then sign the receive with a session at the sheet time (an online session starts at server time,
  // so a receive dated on the sheet would be refused: NO_VALID_PERSON_SESSION)
  confirmHandovers();
  await onlineSession(P, 'Gopal'); await page.goto(`${APP}/polish`); await page.getByText(/[1-9]\d* jobs? at polish/).waitFor({ timeout: 20000 });
  // the receive is signed under this ONLINE session (opened at server time), dated on the sheet — accepted since migration 0067,
  // but only up to 90 days back: older sheets are signed with an offline session at the sheet time (the board copy stays on the phone)
  const old = Date.now() - P.now.getTime() > 85 * 86_400_000;
  if (old) { await offlineAgain(P); await page.goto(`${APP}/`); await as(P, 'Gopal'); }
  await go(P, `/batch?id=${batchId}`);
  await page.getByRole('link', { name: 'Receive from polish' }).click({ timeout: 20000 });
  await page.getByText(/Entering piece/).waitFor({ timeout: 20000 });
  for (const v of heights) { const box = page.getByLabel(/^Height after polish piece \d+$/); await box.fill(val(v, `${where} polish height`)); await box.press('Enter'); await page.waitForTimeout(100); }
  await page.getByRole('button', { name: /Receive \d+ pcs from polish · PIN/ }).click(); await returnedBy(page, to, P.who);
  const c = page.getByRole('alertdialog', { name: /Received from polish/ }); if (await c.waitFor({ timeout: 8000 }).then(() => true, () => false)) {
    const later = c.getByRole('button', { name: 'Later' }); if (await later.isVisible().catch(() => false)) await later.click(); else await c.click({ position: { x: 5, y: 5 } }).catch(() => {}); }
  const bad = await settle(P, `${where} polish receive`);
  check('PIN', `${where}: work dated on the sheet, signed with a PIN ${old ? 'at the sheet time (offline session)' : 'opened online (server time later)'} is accepted`, bad.length === 0, bad.map((b) => b.error).join(', '));
  if (!old) await offlineAgain(P); await page.goto(`${APP}/`); await as(P, 'Gopal');
}

/** one whole cycle as on the sheet */
export async function runCycle(P, code, c, { lot, load, heights, hold, where = `${code} ${c.cycle}`, closer, offlineTail = 0, batchNo } = {}) {
  const t0 = at(...c.start);
  const prep = new Date(t0.getTime() - 2 * 3600e3);
  const ck = typeof c.checklist === 'object' ? c.checklist : null;
  // resume a cycle that is already running in the DB (after a script stop): skip checklist, start and the readings already saved
  const done = process.env.RESUME_CYCLE === c.cycle ? Number(sql(`select count(*) n from readings r join cycles y on y.id = r.cycle_id join batches b on b.id = y.batch_id join machines m on m.id = b.machine_id where m.code = '${code}' and y.status = 'running'`)[0].n) : -1;
  let summary;
  if (done < 0) {
  await tick(P, prep);
  await as(P, signer(ck?.window ?? null));
  await checklist(P, code, ck, { leak: c.pre_leak, where });
  if (load) { await as(P, signer(ck?.layout_made ?? null)); await loadBatch(P, code, { ...load, where }); }
  await tick(P, t0); await as(P, signer(ck?.final ?? c.microscope ?? null, `${where} start`));
  summary = await startCycle(P, code, { when: t0, batchNo, runNo: lot, microscope: c.microscope, heights, hold, where, remark: (c.remarks ?? []).find((r) => /H2|H-2/.test(r)) ? undefined : undefined });
  }
  const rows = c.readings ?? [];
  for (let i = Math.max(done, 0); i < rows.length; i++) {
    if (offlineTail && i === rows.length - offlineTail) { await settle(P, `${where} before offline`); await P.ctx.setOffline(true); await shot(P.page, `B6-${where}-offline`.replace(/\W+/g, '_')); }
    if (at(rows[i][0], rows[i][1]) < t0) { stats.notes.push(`${where}: reading ${rows[i][0]} ${rows[i][1]} is before the start → skipped`); continue; }
    try { await reading(P, code, rows[i], { first: i === 0, where }); }
    catch (e) { stats.notes.push(`${where}: reading ${rows[i][0]} ${rows[i][1]} failed: ${e.message.split('\n')[0]}`); await shot(P.page, `fail-${where}-r${i}`.replace(/\W+/g, '_'), true); await go(P, `/machine?code=${code}`); }
  }
  const close = at(...c.close);
  await tick(P, close); await as(P, signer(closer ?? c.closed_by ?? rows.at(-1)?.[10] ?? null, `${where} close`));
  const live = await endCycle(P, code, { when: close, reason: REASON[c.reason] ?? 'Check Lot Condition', finals: c.final_grid, weight: c.fw, where, final: !!c.final, remark: c.remark });
  if (offlineTail) {
    const waiting = await P.page.getByLabel('Sync status').textContent().catch(() => '');
    await shot(P.page, `B6-${where}-waiting`.replace(/\W+/g, '_'));
    await P.ctx.setOffline(false); await P.page.evaluate(() => window.dispatchEvent(new Event('online')));
    const bad = await settle(P, where);
    check('B6', `${where}: ${offlineTail} readings + closure entered offline, then synced`, bad.length === 0, `while offline: "${waiting}"; not applied after reconnect: ${bad.length}`);
  } else await settle(P, where);
  return { summary, live };
}
export const chocNo = () => sql(`select chocolate_no from chocolates order by created_at desc limit 1`)[0].chocolate_no;
