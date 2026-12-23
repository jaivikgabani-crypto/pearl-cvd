import { describe, expect, it } from 'vitest';
import type { Batch } from '../src/lib/floor';
import { contFind, contMatches, contSort, endedAgo } from '../src/lib/continuePick';

const mk = (id: string, no: string, mc: string, run: string, end: string, ch: string) => ({ id, batch_no: no, ident_machine: mc, ident_run: run, cells: [], cycles_done: 5,
  last_cycle: { cycle_no: 5, run_no: `${mc}/${run}`, is_final: false, end_at: end, chocolate: { chocolate_no: ch, weight: 1, length: 1, width: 1, height: 1 } } }) as unknown as Batch;
const a = mk('id-a', 'P1084', 'PE23', 'MAY02-26', '2026-11-29T06:00:00Z', 'CH_1066');
const b = mk('id-b', 'P1019', 'PE19', 'MAY02-26', '2026-10-22T06:00:00Z', 'CH_1020');

describe('continuation picker', () => {
  it('finds by machine, run, batch no, chocolate and packet code', () => {
    for (const q of ['PE23', 'pe23', 'MAY02', 'MAY-02-26', 'P1084', 'CH_1066', 'PK PE23-MAY02', 'CH · PE23-MAY02', 'CH · PE23-MAY02-26 · C2', 'pe23 may02']) expect(contMatches(a, q), q).toBe(true);
    expect(contMatches(b, 'PE23')).toBe(false); expect(contMatches(b, 'CH_1066')).toBe(false);
  });
  it('sorts newest-ended first', () => { expect(contSort([b, a]).map((x) => x.batch_no)).toEqual(['P1084', 'P1019']); });
  it('finds a linked batch by id, batch no, or a single match', () => {
    expect(contFind([a, b], 'P1084')?.id).toBe('id-a'); expect(contFind([a, b], 'id-b')?.id).toBe('id-b');
    expect(contFind([a, b], 'PE23')?.id).toBe('id-a'); expect(contFind([a, b], 'MAY02')).toBeNull(); expect(contFind([a, b], '')).toBeNull();
  });
  it('says how long ago', () => { const now = Date.parse('2026-11-30T06:00:00Z'); expect(endedAgo('2026-11-29T06:00:00Z', now)).toBe('24 h ago'); expect(endedAgo('2026-11-20T06:00:00Z', now)).toBe('10 days ago'); });
});
