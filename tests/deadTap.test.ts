import { describe, expect, it } from 'vitest';
import { staleCode, storageDead, tapWasDead, watchTap } from '../src/components/SwRegister';

// Sentry PEARL-CVD-3 / PEARL-CVD-4: every "Print" tap was reported as a dead tap, because the print dialog holds the page
// (blocked 2–41 s) and nothing on the screen changes behind it.
describe('dead tap check', () => {
  const t0 = 1000;
  it('a tap that changed nothing is dead', () => { expect(tapWasDead({ changed: false, moved: false, printedAt: 0, t0 })).toBe(true); });
  it('a tap that changed the screen is not', () => { expect(tapWasDead({ changed: true, moved: false, printedAt: 0, t0 })).toBe(false); });
  it('a tap that opened another screen is not', () => { expect(tapWasDead({ changed: false, moved: true, printedAt: 0, t0 })).toBe(false); });
  // PEARL-CVD-4 (30-12-2026): the header's refresh button, still showing "Refreshing…" on a slow network, was reported dead
  it('a button still showing that it is working is not', () => { expect(tapWasDead({ changed: false, moved: false, printedAt: 0, busy: true, t0 })).toBe(false); });
  it('a tap that opened the print dialog is not', () => { expect(tapWasDead({ changed: false, moved: false, printedAt: t0 + 5, t0 })).toBe(false); });
  it('a print from before the tap does not hide a dead tap', () => { expect(tapWasDead({ changed: false, moved: false, printedAt: t0 - 5, t0 })).toBe(true); });
  // PEARL-CVD-4 (15-12-2026): every 📷 tap on /machine was reported: the camera / file picker takes the page away, like Print
  it('a tap that opened the camera (page left) is not', () => { expect(tapWasDead({ changed: false, moved: false, printedAt: 0, leftAt: t0 + 5, t0 })).toBe(false); });
  it('leaving the page before the tap does not hide a dead tap', () => { expect(tapWasDead({ changed: false, moved: false, printedAt: 0, leftAt: t0 - 5, t0 })).toBe(true); });
});

// PEARL-CVD-4 (21-12-2026): every ☀/☾ theme tap was reported as dead: the toggle changes only <html data-theme>, and the
// detector watched <body>. It watches <html> now; changes inside the header still don't count.
describe('dead tap watcher', () => {
  type Rec = { target: unknown };
  const el = (inHeader: boolean) => ({ nodeType: 1, closest: (s: string) => (s === 'header' && inHeader ? {} : null) });
  const run = (recs: Rec[]) => {
    let root: unknown; let cb: ((r: Rec[]) => void) | undefined;
    const g = globalThis as { MutationObserver?: unknown }; const old = g.MutationObserver;
    g.MutationObserver = class { constructor(c: (r: Rec[]) => void) { cb = c; } observe(t: unknown) { root = t; } disconnect() {} };
    const html = el(false); const doc = { documentElement: html, body: el(false) } as unknown as Document;
    try { const w = watchTap(doc); cb?.(recs.map((r) => ({ target: r.target === 'html' ? html : r.target }))); return { root, html, changed: w.changed() }; }
    finally { g.MutationObserver = old; }
  };
  it('watches the whole page (<html>), not only <body>', () => { const r = run([]); expect(r.root).toBe(r.html); });
  it('a theme change (<html data-theme>) counts as a change', () => { expect(run([{ target: 'html' }]).changed).toBe(true); });
  it('a change inside the header alone does not', () => { expect(run([{ target: el(true) }]).changed).toBe(false); });
});

// PEARL-CVD-G (19-12-2026): after a new version, Turbopack's "module factory is not available" (old screen code) was not reloaded
describe('stale screen code', () => {
  it.each(['ChunkLoadError: Loading chunk 12 failed', 'Failed to fetch dynamically imported module: x',
    'Module 98274 was instantiated because it was required from module 26270, but the module factory is not available.'])('%s → reload', (m) => { expect(staleCode(m)).toBe(true); });
  it('other errors do not reload', () => { expect(staleCode("Cannot read properties of null (reading 'length')")).toBe(false); });
});

// PEARL-CVD-4 (23-12-2026): a computer waking from sleep was slow once (3 s), then storage answered in 70 ms, but the page was reloaded anyway
describe('storage after resume', () => {
  const asks = (...answers: boolean[]) => { const waits: number[] = []; return { waits, ask: async (ms: number) => { waits.push(ms); return answers[waits.length - 1]; } }; };
  it('answers at once: not dead, asked once', async () => { const a = asks(true); expect(await storageDead(a.ask)).toBe(false); expect(a.waits).toHaveLength(1); });
  it('slow once, then answers: not dead', async () => { expect(await storageDead(asks(false, true).ask)).toBe(false); });
  it('no answer twice: dead', async () => { expect(await storageDead(asks(false, false).ask)).toBe(true); });
});
