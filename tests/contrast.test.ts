import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Light-mode text colours (PR 5B): the values in tokens.css read at 4.5:1 (WCAG AA) on every light surface they are written on.
const css = readFileSync('src/styles/tokens.css', 'utf8'), globals = readFileSync('src/app/globals.css', 'utf8');
const theme = readFileSync('node_modules/tailwindcss/theme.css', 'utf8');
const light = Object.fromEntries([...css.slice(css.indexOf(':root:not([data-theme="dark"])'), css.indexOf('@media screen')).matchAll(/--tx-([a-z]+-\d+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));

type RGB = number[];
const dec = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), enc = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
/** a Tailwind colour (oklch in its theme) as sRGB */
function tw(name: string): RGB {
  const m = theme.match(new RegExp(`--color-${name}: oklch\\(([\\d.]+)% ([\\d.]+) ([\\d.]+)\\)`))!; const [L, C, H] = [Number(m[1]) / 100, Number(m[2]), Number(m[3])];
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, s2 = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * s2 + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * s2 - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * s2 + 1.707614701 * s].map((v) => enc(Math.min(1, Math.max(0, v))));
}
const lum = (c: RGB) => 0.2126 * dec(c[0]) + 0.7152 * dec(c[1]) + 0.0722 * dec(c[2]);
const ratio = (a: RGB, b: RGB) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const tint = (c: RGB, alpha: number, on: RGB) => c.map((v, i) => v * alpha + on[i] * (1 - alpha));

describe('light-mode text colours', () => {
  const canvas = hex('#f3f5f8'), white = hex('#ffffff');
  it('has a value for each colour globals.css reads', () => {
    const read = [...globals.matchAll(/--text-color-([a-z]+-\d+): var\(--tx-\1, var\(--color-\1\)\)/g)].map((m) => m[1]);
    expect(read).toEqual(Object.keys(light)); expect(read.length).toBe(12);
  });
  for (const [name, value] of Object.entries(light)) it(`${name} reads on white, the canvas, grey and red cards and its own tints`, () => {
    const family = name.split('-')[0], on = { white, canvas, 'slate-100': tw('slate-100'), 'red-50': tw('red-50'), 'own-50': tw(`${family}-50`), 'own-100': tw(`${family}-100`),
      'own 15% tint': tint(tw(`${family}-500`), 0.15, canvas), 'own 15% tint on grey': tint(tw(`${family}-500`), 0.15, tw('slate-100')), 'grey 10% tint': tint(tw('slate-500'), 0.1, canvas) };
    for (const [surface, bg] of Object.entries(on)) expect(ratio(hex(value), bg), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
  });
});
