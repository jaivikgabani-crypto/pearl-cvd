// The naming standard is permanent (owner 23-12-2026, CLAUDE.md "Naming"): every batch, chocolate, packet, block and seed on a screen leads with
// its Pearl Exim code through <PeCode> / <PeCodes> / peShown() / usePeNames(); the DB number is only the small grey tag beside it.
// This reads every .tsx in src/ and fails when a raw number is the main text of a screen: as text that is not muted, or in title= / label= / name=.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { splitShortcut } from '../src/lib/peCode';
import { normalizeScan } from '../src/lib/shortcode';

/** fields that hold a DB number */
const RAW = /^(batch_no|batchNo|chocolate_no|piece_no|block_no|seed_no|box_no|packet_no|short_code)$/;
/** small grey text: the place for the DB number */
const MUTED = /\btext-(slate|gray|zinc)-(4|5|6)00\b/;
const TITLES = new Set(['title', 'label', 'name', 'fallback']);
/** Not a piece's name on a screen. A new line here needs a reason; do not add one to get past the check. */
const ALLOW: Record<string, string> = {
  'src/app/final-blocks/page.tsx p.packet_no': 'the owner\'s private master packet (0156): blocks of several batches, its own number is its only name',
};

/** the raw numbers an expression puts on the screen (conditions, call arguments and nested tags are not output) */
function out(e: ts.Node | undefined, src: ts.SourceFile): string[] {
  if (!e) return [];
  const all = (...n: (ts.Node | undefined)[]) => n.flatMap((x) => out(x, src));
  if (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e)) return all(e.expression);
  if (ts.isPropertyAccessExpression(e)) return RAW.test(e.name.text) ? [e.getText(src)] : [];
  if (ts.isIdentifier(e)) return RAW.test(e.text) ? [e.text] : [];
  if (ts.isConditionalExpression(e)) return all(e.whenTrue, e.whenFalse);
  if (ts.isBinaryExpression(e)) { const k = e.operatorToken.kind;
    return k === ts.SyntaxKind.AmpersandAmpersandToken ? all(e.right) : k === ts.SyntaxKind.BarBarToken || k === ts.SyntaxKind.QuestionQuestionToken || k === ts.SyntaxKind.PlusToken ? all(e.left, e.right) : []; }
  if (ts.isTemplateExpression(e)) return all(...e.templateSpans.map((s) => s.expression));
  if (ts.isArrayLiteralExpression(e)) return all(...e.elements);
  if (ts.isSpreadElement(e)) return all(e.expression);
  if (ts.isArrowFunction(e) && !ts.isBlock(e.body)) return all(e.body);
  // [a, b].filter(Boolean).join(' · '), rows.map((r) => r.piece_no).join(', '), x.piece_no.replace(…)
  if (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression)) return e.expression.name.text === 'map' ? all(e.arguments[0]) : all(e.expression.expression);
  return [];
}
const attr = (el: ts.JsxOpeningLikeElement, n: string) => el.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === n);
/** inside a tag with small grey text, inside sub= / meta= (the small line of a row), or inside another attribute's tag that is checked by itself */
function muted(n: ts.Node, src: ts.SourceFile): boolean {
  for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
    if (ts.isJsxElement(p)) { const c = attr(p.openingElement, 'className')?.initializer?.getText(src) ?? ''; if (MUTED.test(c)) return true; if (/\btext-(slate-[789]00|[a-z]+-[789]00|white|lg|xl|2xl)\b|\bfont-(semibold|bold|black)\b/.test(c) || /^(b|strong|h[1-6])$/.test(p.openingElement.tagName.getText(src))) return false; }
    if (ts.isJsxAttribute(p)) return /^(sub|meta)$/.test(p.name.getText(src));
  }
  return false;
}
/** "line: what" for every raw number shown as the main text */
export function rawNames(code: string, file = 'x.tsx'): string[] {
  const src = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX); const bad: string[] = [];
  const say = (n: ts.Node, xs: string[]) => { for (const x of xs) bad.push(`${src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1}: ${x}`); };
  const walk = (n: ts.Node) => {
    if (ts.isJsxExpression(n) && (ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent)) && n.expression && !muted(n, src)) say(n, out(n.expression, src));
    if (ts.isJsxAttribute(n) && TITLES.has(n.name.getText(src)) && n.initializer && ts.isJsxExpression(n.initializer) && !/^(input|textarea|img)$/.test((n.parent.parent as ts.JsxOpeningLikeElement).tagName.getText(src))) say(n, out(n.initializer.expression, src));
    ts.forEachChild(n, walk);
  };
  walk(src); return bad;
}
const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(path.join(d, f.name)) : f.name.endsWith('.tsx') ? [path.join(d, f.name)] : []));

describe('Pearl Exim codes lead on every screen', () => {
  it('no screen shows a raw batch / chocolate / packet / block / seed number as its main text', () => {
    const bad = files('src').flatMap((f) => rawNames(fs.readFileSync(f, 'utf8'), f).map((x) => `${f}:${x}`)).filter((x) => !Object.keys(ALLOW).some((a) => x.replace(/:\d+: /, ' ') === a));
    expect(bad, 'Show it with <PeCode no={…} /> (src/components/PeCode.tsx), or peShown() for plain text. See "Naming" in CLAUDE.md.').toEqual([]);
  });
  it('the check itself sees the usual ways around it', () => {
    for (const x of ['<b>{p.piece_no}</b>', '<Row title={c.code ?? c.chocolate_no} />', '<p>Batch {b.batch_no ?? "new"}</p>', '<Row title={`${b.batch_no} · 3 pcs`} />', '<p>{rows.map((r) => r.block_no).join(", ")}</p>', '<h1>{on && box.box_no}</h1>',
      '<Row title={[s.seed_no, s.ct].filter(Boolean).join(" · ")} />', '<Row title={<b>{p.piece_no}</b>} />', '<p className="text-slate-500"><b className="text-slate-900">{p.piece_no}</b></p>']) expect(rawNames(`const a = ${x};`), x).toHaveLength(1);
    for (const x of ['<PeCode no={p.piece_no} />', '<PeCodes nos={rows.map((r) => r.block_no)} />', '<Row title={<PeCode no={p.piece_no} />} sub={p.piece_no} />', '<span className="text-xs text-slate-500">{p.piece_no}</span>', '<p>{b.batch_no ? "yes" : "no"}</p>',
      '<p>{peShown(p.piece_no).code}</p>', '<Link href={`/piece?q=${p.piece_no}`}>Open</Link>']) expect(rawNames(`const a = ${x};`), x).toEqual([]);
  });
});

describe('scan and search take the new codes and the old numbers', () => {
  it('nothing is changed or cut on the way to the server', () => {
    for (const x of ['PE04 · DEC 01 · C2', 'CH · PE04-DEC01 · C2', 'PK · PE04-DEC01 · C2-A', 'B · PE04-DEC01 · 07/2', 'FIN · PE04-DEC01', 'S10-0123', 'SR10 · PE04-DEC01 · 03', 'P1080', 'CH_1062', 'B22095', 'PKT-12', 'S20140', '1080']) expect(normalizeScan(x)).toBe(x);
    expect(splitShortcut('B · PE04-DEC01 · 07').tag).toBe('b'); expect(splitShortcut('B22095').tag).toBeNull();
  });
  it('a later migration that replaces scan_lookup or stock_search_f keeps pe_lookup (0158)', () => {
    const dir = 'supabase/migrations'; const all = fs.readdirSync(dir).filter((f) => f.endsWith('.sql') && f > '0158_pe_codes.sql').sort();
    expect(fs.readFileSync(path.join(dir, '0158_pe_codes.sql'), 'utf8')).toMatch(/scan_lookup[\s\S]*pe_lookup/);
    for (const fn of ['scan_lookup', 'stock_search_f']) { const last = all.map((f) => ({ f, s: fs.readFileSync(path.join(dir, f), 'utf8') })).filter((x) => new RegExp(`function\\s+(public\\.)?${fn}\\s*\\(`, 'i').test(x.s)).pop();
      if (last) expect(last.s, `${last.f}: ${fn} must still call pe_lookup`).toMatch(/pe_lookup/); }
  });
});
