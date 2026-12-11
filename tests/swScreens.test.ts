import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// SwRegister fetches every screen's file ahead after a new version (PEARL-CVD-2); its list must match the pages in sw.js SHELL
const list = (src: string, name: string) => {
  const m = src.match(new RegExp(`${name} = \\[([^\\]]*)\\]`)); if (!m) throw new Error(`${name} not found`);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
};
describe('screens fetched ahead', () => {
  it('are the pages the service worker keeps', () => {
    const shell = list(readFileSync('public/sw.js', 'utf8'), 'SHELL').filter((p) => !/\.\w+$/.test(p));
    const screens = list(readFileSync('src/components/SwRegister.tsx', 'utf8'), 'SCREENS');
    expect(screens.sort()).toEqual(shell.sort());
  });
});
