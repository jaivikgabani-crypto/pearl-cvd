import { describe, expect, it } from 'vitest';
import { tapWasDead } from '../src/components/SwRegister';

// Sentry PEARL-CVD-3 / PEARL-CVD-4: every "Print" tap was reported as a dead tap, because the print dialog holds the page
// (blocked 2–41 s) and nothing on the screen changes behind it.
describe('dead tap check', () => {
  const t0 = 1000;
  it('a tap that changed nothing is dead', () => { expect(tapWasDead({ changed: false, moved: false, printedAt: 0, t0 })).toBe(true); });
  it('a tap that changed the screen is not', () => { expect(tapWasDead({ changed: true, moved: false, printedAt: 0, t0 })).toBe(false); });
  it('a tap that opened another screen is not', () => { expect(tapWasDead({ changed: false, moved: true, printedAt: 0, t0 })).toBe(false); });
  it('a tap that opened the print dialog is not', () => { expect(tapWasDead({ changed: false, moved: false, printedAt: t0 + 5, t0 })).toBe(false); });
  it('a print from before the tap does not hide a dead tap', () => { expect(tapWasDead({ changed: false, moved: false, printedAt: t0 - 5, t0 })).toBe(true); });
  // PEARL-CVD-4 (15-12-2026): every 📷 tap on /machine was reported: the camera / file picker takes the page away, like Print
  it('a tap that opened the camera (page left) is not', () => { expect(tapWasDead({ changed: false, moved: false, printedAt: 0, leftAt: t0 + 5, t0 })).toBe(false); });
  it('leaving the page before the tap does not hide a dead tap', () => { expect(tapWasDead({ changed: false, moved: false, printedAt: 0, leftAt: t0 - 5, t0 })).toBe(true); });
});

import { staleChunk } from '../src/components/SwRegister';
describe('stale chunk errors reload the page', () => {
  it('Turbopack "module factory is not available" counts (PEARL-CVD-G)', () => {
    expect(staleChunk('Module 98274 was instantiated because it was required from module 26270, but the module factory is not available.')).toBe(true);
    expect(staleChunk('ChunkLoadError: Loading chunk 12 failed')).toBe(true);
    expect(staleChunk('TypeError: x is null')).toBe(false);
  });
});
