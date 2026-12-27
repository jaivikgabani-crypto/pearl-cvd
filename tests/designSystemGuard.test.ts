// CLAUDE.md "Pearl UI v1" (docs/design-system.md): the shared primitives and the overlays moved onto them stay on the system.
// Phase 1 scope (PR 158); the next pass adds the other screens. Status colours (emerald / amber / red), KindPill, charts and print are not restricted.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ui = readdirSync('src/components/ui').map((f) => join('src/components/ui', f));
const FILES = [...ui, ...['ShareTray', 'SharePhoto', 'SignOff', 'PinPad', 'SavedAck', 'HoldPick'].map((f) => `src/components/${f}.tsx`)];
const RULES: [string, RegExp, string[]?][] = [
  // the Spinner's and a Tone's sky are text / tints, not a filled button
  ['a sky or blue fill (actions are monochrome: <Button>)', /\bbg-(sky|blue)-(?:[4-9]00)(?![/\d])|\bbtn-sky\b|\bbg-\[#(0369a1|0284c7|38bdf8|2563eb|2f6aad)\]/i],
  ['a navy sheet or button (L3 is neutral: <Sheet>)', /\bbg-(slate|gray)-9\d0(?![/\d[])|\bbg-\[#(0f172a|1e293b|334155)\]/i, ['src/components/ui/index.tsx']],   // Tabs' faint track
  ['a hand-made sheet or dialog (<Sheet>)', /\bglass-sheet\b|fixed inset-0\b|fixed inset-x-0 bottom-0\b/, ['src/components/ui/Sheet.tsx']],
];

describe('design system', () => {
  it.each(RULES)('no %s', (_, bad, allow = []) => {
    const hits = FILES.filter((f) => !allow.includes(f)).flatMap((f) => readFileSync(f, 'utf8').split('\n').flatMap((l, i) => (bad.test(l) && !l.startsWith('const DOT') /* status dots */ ? [`${f}:${i + 1}`] : [])));
    expect(hits).toEqual([]);
  });
  it('the overlays use the primitives', () => {
    for (const f of ['ShareTray', 'SignOff', 'PinPad', 'SavedAck']) expect(readFileSync(`src/components/${f}.tsx`, 'utf8'), f).toContain("ui/Sheet'");
    for (const f of ['ShareTray', 'SignOff', 'SavedAck', 'HoldPick']) expect(readFileSync(`src/components/${f}.tsx`, 'utf8'), f).toContain("ui/Button'");
  });
  it('dark is neutral and screen only, so paper stays black on white', () => {
    const css = readFileSync('src/styles/tokens.css', 'utf8');
    expect(css.indexOf('@media screen')).toBeLessThan(css.indexOf('html[data-theme="dark"]'));
    for (const v of ['--l0: #0b0d10', '--l1: #14171c', '--l3: #1c2026']) expect(css).toContain(v);
    expect(readFileSync('src/app/globals.css', 'utf8')).toContain('@import "../styles/tokens.css"');
  });
  it('photos get no share button of their own', () => {
    for (const f of ['src/components/PieceThumb.tsx', 'src/components/Thumb.tsx', 'src/components/ResultThumb.tsx']) expect(readFileSync(f, 'utf8'), f).not.toMatch(/SharePhoto|ShareIcon/);
  });
});
