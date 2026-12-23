import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lotOf, lotRef, type LotPiece } from '../src/lib/lot';
import { type PeInfo, peName } from '../src/lib/peCode';

const ORIGIN = { machine: 'PE04', run: 'DEC01' };
const db: Record<string, PeInfo> = {
  CH_1062: { kind: 'chocolate', no: 'CH_1062', cycle: 2, ...ORIGIN }, 'PKT-5': { kind: 'packet', no: 'PKT-5', cycle: 2, ...ORIGIN }, P1080: { kind: 'batch', no: 'P1080', cycle: 6, ...ORIGIN },
  S20140: { kind: 'seed', no: 'S20140', serial: 'S20140', size: 10 }, B999997: { kind: 'block', no: 'B999997', serial: 'B999997' } };
for (let k = 1; k <= 4; k++) {
  db[`IN${k}`] = { kind: 'block', no: `IN${k}`, cell: k, ...ORIGIN, pk: { no: 'PKT-5', in: true, n: 4 } };        // in the packet
  db[`OUT${k}`] = { kind: 'block', no: `OUT${k}`, cell: k, ...ORIGIN, pk: { no: 'PKT-5', n: 4 } };                // left it (at polish)
  db[`BC${k}`] = { kind: 'block', no: `BC${k}`, cell: k, status: 'in_batch', batch_no: 'P1080', ...ORIGIN };      // piece of a batch
  db[`L${k}`] = { kind: 'block', no: `L${k}`, cell: k, status: 'at_polish', batch_no: 'P1080', ...ORIGIN };       // loose, grown in that batch
}
const b = (...nos: string[]): LotPiece[] => nos.map((no) => ({ type: 'block', no })); const s = (...nos: string[]): LotPiece[] => nos.map((no) => ({ type: 'seed', no }));
const title = (ps: LotPiece[], batch?: Parameters<typeof lotOf>[2]) => { const l = lotOf(ps, (n) => db[n] ?? null, batch)!; const i = db[l.no];
  return [peName(i ? { ...i, cycle: l.hint.cycle ?? i.cycle } : null) ?? l.no, l.more, l.holds && `(${l.holds})`].filter(Boolean).join(' '); };

describe('the heading of a job or hand-over is what it holds', () => {
  it('chocolate, batch, packet', () => {
    expect(title([{ type: 'chocolate', no: 'CH_1062' }])).toBe('CH · PE04-DEC01 · C2');
    expect(title(b('L1', 'L2'), { no: 'P1080', cycle: 3 })).toBe('PE04 · DEC 01 · C3');       // a polish job of that batch, after cycle 3
    expect(title(b('BC1', 'BC2', 'BC3'))).toBe('PE04 · DEC 01 · C6');                          // a hand-over card: the pieces say it
    expect(title(b('IN1', 'IN2', 'IN3', 'IN4'))).toBe('PK · PE04-DEC01 · C2 (4 blocks)');
    expect(title(b('IN1', 'IN2'))).toBe('PK · PE04-DEC01 · C2 (2 of 4 blocks)');
    expect(lotOf(s('A', 'B'), () => ({ kind: 'seed', no: 'x', pk: { no: 'PKT-5', in: true, n: 2 } }))).toMatchObject({ no: 'PKT-5', holds: '2 seeds' });
  });
  it('a packet sent whole keeps its name; a block taken out of one before is a loose block', () => {
    expect(title(b('OUT1', 'OUT2', 'OUT3', 'OUT4'))).toBe('PK · PE04-DEC01 · C2 (4 blocks)');
    expect(title(b('OUT1'))).toBe('B · PE04-DEC01 · 01');
  });
  it('loose pieces: the first piece and how many more', () => {
    expect(title(b('L1'))).toBe('B · PE04-DEC01 · 01'); expect(title(b('B999997', 'L1'))).toBe('B999997 +1 block');
    expect(title(s('S20140', 'S1', 'S2', 'S3'))).toBe('S10-20140 +3 seeds'); expect(title([...b('L1', 'L2'), ...s('S1')])).toBe('B · PE04-DEC01 · 01 +1 block +1 seed');
  });
  it('mixed: what is packed leads', () => {
    expect(title([...b('L1'), { type: 'chocolate', no: 'CH_1062' }, { type: 'chocolate', no: 'CH_7' }])).toBe('CH · PE04-DEC01 · C2 +1 chocolate +1 block');
  });
  it('offline, or nothing known: still the pieces, never a job number', () => {
    expect(lotOf(b('B1', 'B2'), () => null)).toMatchObject({ no: 'B1', more: '+1 block' }); expect(lotOf([], () => null)).toBeNull(); expect(lotOf([], () => null, { no: 'P1080' })?.no).toBe('P1080');
  });
  it('the challan number is only the small line', () => { expect(lotRef('Polish issue', 'PJ/0002')).toBe('Polish issue · PJ/0002'); expect(lotRef('Laser issue', null)).toBe('Laser issue'); });
});

it('no screen leads with PJ/#### or LJ/####', () => {
  const dirs = ['src/components', 'src/components/laser', 'src/components/polish', 'src/components/desk', 'src/app/laser', 'src/app/polish'];
  const bad = dirs.flatMap((d) => fs.readdirSync(d).filter((f) => f.endsWith('.tsx')).flatMap((f) => fs.readFileSync(`${d}/${f}`, 'utf8').split('\n')
    .map((l, k) => ({ l, at: `${d}/${f}:${k + 1}` })).filter(({ l }) => /(title|fallback|label)=\{(?:`[^`]*\$\{)?[^}]*\b(job_no|ref_no)\b|(<b>|<h[1-3][^>]*>|font-semibold">)[^<]*\{[^}<]*\b(job_no|ref_no)\b|\bgate\(`[^`]*\b(job_no|ref_no)\b/.test(l)).map((x) => x.at)));
  expect(bad, 'Show <LotTitle> (src/components/LotTitle.tsx); PJ / LJ goes in the small line').toEqual([]);
});
