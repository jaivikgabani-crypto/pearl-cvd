// CLAUDE.md "Pearl UI v1" (docs/design-system.md): every screen and component stays on the system (phase 2, PR 159).
// Status colours (emerald / amber / red) and print are not restricted. Everything else that may differ is named below, line by line.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dismissDrag } from '@/components/ui/Sheet';

const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []));
const FILES = [...walk('src/components'), ...walk('src/app')];

/** file → what a line must contain to be let through. Keep it minimal: a new entry needs a reason. */
type Allow = Record<string, RegExp>;
const BLUE: Allow = {
  // the 4 KindPill tints and the seed lot's edge in the same colour
  'src/components/KindPill.tsx': /seed: /, 'src/components/LotCard.tsx': /seeds: \{ word:|aria-hidden className=\{`h-3 w-3/,
  // status badges and dots
  'src/components/ui/index.tsx': /red: 'bg-red-500\/10|const DOT:/, 'src/components/floor/MachineTile.tsx': /const DOT:|kind === 'shutdown'|countdown\(p\.plan|Handover not read yet/,
  'src/components/SavedAck.tsx': /const TONE =/, 'src/components/floor/HandoverCard.tsx': /const TONE =/, 'src/components/Icon.tsx': /const TONE = \{ red:/,
  'src/components/floor/PrepCard.tsx': /part: \{ c:/, 'src/components/floor/Sop.tsx': /aria-hidden className="h-2\.5 w-2\.5/,
  'src/components/RunHistory.tsx': /const DOT =/, 'src/app/batches/page.tsx': /const BG =/,
  // charts, meters and the holder map drawing
  'src/app/dashboard/page.tsx': /STATE_DOT|fill-sky|h-(1\.5|2) rounded-full bg-sky-600/, 'src/app/economics/page.tsx': /k: 'CVD grown'/,
  'src/components/floor/OwnerMachine.tsx': /rounded-full (\$\{shutAt|bg-sky-600)|shutdown: \{ t:|stage: \{ t:|result: \{ t:/, 'src/components/floor/RunningData.tsx': /rounded-full bg-sky-600/,
  'src/components/floor/LoadBatch.tsx': /h-full rounded-full/, 'src/components/floor/ParamChart.tsx': /stroke="currentColor"|<circle|cls: 'text-sky-600'/,
  'src/components/HolderGrid.tsx': /(fill|stroke)-sky/, 'src/components/floor/GrowingBatches.tsx': /fill-sky/, 'src/components/desk/Insights.tsx': /k: 'cleaning'/,
  // owner 31-12-2026: a recipe change is the blue marker on the Run Timeline's charts
  'src/components/floor/RunTimeline.tsx': /text-sky-600/,
};
/** full-screen black (camera, photo viewer, croppers) */
const FULL_BLEED: Allow = { 'src/components/Scanner.tsx': /./, 'src/components/PhotoView.tsx': /./, 'src/components/PhotoCrop.tsx': /./, 'src/components/BlockCropper.tsx': /role="dialog"/ };

const RULES: [string, RegExp, Allow][] = [
  ['blue (actions and chosen chips are monochrome: <Button>, <FilterBar>, ui-picked)', /(?<![\w-])(bg|text|ring|border|fill|stroke|from|to)-(sky|blue)-\d|\bbtn-sky\b|\bbg-\[#(0369a1|0284c7|38bdf8|2563eb|2f6aad)\]/i, BLUE],
  ['a navy or near-black fill (L3 is neutral; the one solid is <Button> / ui-solid)', /(?<![\w-])bg-(slate|gray)-(7|8|9)\d0(?![/\d[])|\bbg-\[#(0f172a|1e293b|334155)\]/i, { 'src/components/Scanner.tsx': /./ }],
  ['a hand-made sheet or dialog (<Sheet>)', /\bglass-sheet\b|\bfixed inset-0\b|\bfixed inset-x-0 (bottom-0|z-)/, { 'src/components/ui/Sheet.tsx': /kb-sheet/, 'src/components/AppShell.tsx': /<nav /, ...FULL_BLEED }],
];

describe('design system', () => {
  it.each(RULES)('no %s', (_, bad, allow) => {
    const ok = (f: string, l: string) => Object.entries(allow).some(([k, r]) => k === f && r.test(l));
    const hits = FILES.flatMap((f) => readFileSync(f, 'utf8').split('\n').flatMap((l, i) => (bad.test(l) && !ok(f, l) ? [`${f}:${i + 1}`] : [])));
    expect(hits).toEqual([]);
  });
  it('the overlays use the primitives', () => {
    for (const f of ['ShareTray', 'SignOff', 'PinPad', 'SavedAck', 'laser/MachineSheet', 'floor/StartCycle', 'floor/BatchPieces', 'floor/ParamChart', 'floor/LoadBatch', 'AppShell', 'BulkImages'])
      expect(readFileSync(`src/components/${f}.tsx`, 'utf8'), f).toContain("ui/Sheet'");
    for (const f of ['admin', 'machines', 'purchase']) expect(readFileSync(`src/app/${f}/page.tsx`, 'utf8'), f).toContain("ui/Sheet'");
  });
  it('number boxes come from NumField (comma, decimal keys, Enter to the next box)', () => expect(readFileSync('src/components/Num.tsx', 'utf8')).toContain('<NumField'));
  it('a grip drag closes only when it went far or was flicked', () => {
    expect(dismissDrag(130, 800, 700)).toBe(true); expect(dismissDrag(60, 60, 700)).toBe(true);
    expect(dismissDrag(60, 800, 700)).toBe(false); expect(dismissDrag(20, 10, 700)).toBe(false);
  });
  it('a sheet nothing may close cannot be dragged', () => expect(readFileSync('src/components/ui/Sheet.tsx', 'utf8')).toContain("const grip = place === 'bottom' && !!out;"));
  it('every motion stops for reduced motion', () => {
    const css = readFileSync('src/styles/tokens.css', 'utf8'), off = css.split('\n').filter((l) => l.startsWith('@media (prefers-reduced-motion: reduce)')).join(' ');
    for (const c of ['.ui-swap', '.ui-shake', '.ui-field.ui-bad', '.ui-reveal', 'details[open]', '.ui-settle']) expect(off).toContain(c);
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
