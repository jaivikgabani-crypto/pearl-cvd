// Phone speed with live-sized data (owner 10-12-2026: installed app "taps do nothing / slow", most of the time).
// Feeds the app a floor and stock list the size of the live ones, slows the CPU like a budget Android, then
// records long main-thread blocks while idle and how long taps on the bottom bar take. INFLATE=0 for the plain local data.
import * as E from './engine.mjs';
const INFLATE = process.env.INFLATE !== '0', RATE = Number(process.env.CPU || 6), IDLE = Number(process.env.IDLE || 130);
const P = await E.floorPhone('perf', new Date()); const { page } = P;
const pad = (arr, n, mk) => { const out = [...arr]; for (let i = 0; out.length < n && arr.length; i++) out.push(mk(arr[i % arr.length], i)); return out; };
if (INFLATE) {
  await page.route('**/rest/v1/rpc/floor_snapshot', async (r) => {
    const res = await r.fetch(); const j = await res.json();
    const cellsOf = (b) => b?.cells?.length ? b : b;
    const grow = (b) => b && b.cells?.length ? { ...b, cells: pad(b.cells, 30, (c, i) => ({ ...c, cell_no: 100 + i, piece_id: crypto.randomUUID() })) } : b;
    j.machines = j.machines.map((m) => ({ ...m, batch: grow(cellsOf(m.batch)) }));
    j.batches = pad(j.batches.map(grow), 83, (b, i) => ({ ...grow(b), id: crypto.randomUUID(), batch_no: `X${i}` }));
    await r.fulfill({ response: res, body: JSON.stringify(j) });
  });
  await page.route('**/rest/v1/rpc/floor_pieces', async (r) => {
    const res = await r.fetch(); const j = await res.json();
    const mk = (row, i) => [crypto.randomUUID(), `${row[1]}-${i}`, `9${String(i).padStart(9, '0')}`, ...row.slice(3)];
    j.seeds = pad(j.seeds, 933, mk); j.blocks = pad(j.blocks, 1901, mk);
    await r.fulfill({ response: res, body: JSON.stringify(j) });
  });
}
const sizes = []; page.on('response', async (r) => { if (/rpc\/(floor_snapshot|floor_pieces|laser_snapshot|utility_snapshot|polish_snapshot)/.test(r.url())) { const b = await r.body().catch(() => null); sizes.push(`${r.url().split('/').pop()} ${Math.round((b?.length ?? 0) / 1024)}KB`); } });
await E.onlineSession(P, 'Jaivik');
const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
// NET=slow: weak floor signal (2 s round trip, 40 KB/s). NET=stall: connected but nothing comes back (requests hang).
const NET = process.env.NET || '';
if (NET === 'slow') { await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 2000, downloadThroughput: 40 * 1024, uploadThroughput: 20 * 1024 }); }
await page.addInitScript(() => { window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); });
if (process.env.STALL_EARLY) await page.route(/_rsc=/, () => {});
await page.goto(`${E.APP ?? 'http://localhost:3000'}/`); await page.getByRole('link', { name: 'Machines' }).first().waitFor({ timeout: 60000 });
await page.waitForTimeout(8000);
if (NET === 'stall' && !process.env.WAIT) await page.route(/_rsc=|\/rest\/v1\//, () => {});   // never answered
const tap = async (name, until) => { const t = Date.now(); await page.getByRole('link', { name }).first().click(); return until().then(() => Date.now() - t, () => `no change after ${Date.now() - t} ms`); };
if (process.env.WAIT) await page.waitForTimeout(Number(process.env.WAIT) * 1000);
if (NET === 'stall' && process.env.WAIT) await page.route(/_rsc=|\/rest\/v1\//, () => {});
const taps = [];
taps.push(['Machines', await tap('Machines', () => page.waitForURL(/\/machines/, { timeout: 20000 }))]);
taps.push(['Batches', await tap('Batches', () => page.waitForURL(/\/batches/, { timeout: 20000 }))]);
taps.push(['Today', await tap('Today', () => page.waitForURL((u) => new URL(u).pathname === '/', { timeout: 20000 }))]);
// the screen can change URL before it answers: also time a plain tap → paint
const paint = await page.evaluate(() => new Promise((ok) => { const t = performance.now(); requestAnimationFrame(() => setTimeout(() => ok(Math.round(performance.now() - t)), 0)); }));
await page.evaluate(() => { window.__lt = []; });
await page.waitForTimeout(IDLE * 1000);
const lt = await page.evaluate(() => window.__lt);
console.log(JSON.stringify({ net: NET, inflate: INFLATE, cpu: RATE, sizes: [...new Set(sizes)], taps, frame: paint,
  idle_s: IDLE, long_tasks: lt.length, blocked_ms: lt.reduce((s, x) => s + x[1], 0), worst: lt.sort((a, b) => b[1] - a[1]).slice(0, 8) }));
await P.browser.close(); process.exit(0);
