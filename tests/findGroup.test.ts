import { describe, expect, it } from 'vitest';
import { groupView } from '../src/lib/findGroup';
import { findIn } from '../src/lib/search';

describe('Lab Stock Today: Find and the folding groups', () => {
  const lots = [{ no: 'CH_1125', pkt: null }, { no: 'CH_1062', pkt: null }, { no: 'P1014', pkt: 'PKT-58' }];
  const found = (q: string) => findIn(q, lots, (l) => ({ texts: [l.no, l.pkt] })).map((l) => l.no);
  it('a chocolate or packet number, with or without its letters', () => {
    expect(found('CH_1125')).toEqual(['CH_1125']); expect(found('1125')).toEqual(['CH_1125']);
    expect(found('PKT-58')).toEqual(['P1014']); expect(found('58')).toEqual(['P1014']);
  });
  const g = (over: Partial<Parameters<typeof groupView>[0]>) => groupView({ searching: true, total: 14, found: 1, chosen: false, folded: false, ...over });
  it('a match: "1 of 14", opens by itself, one tap folds it', () => {
    expect(g({})).toEqual({ badge: '1 of 14', open: true, none: false });
    expect(g({ folded: true }).open).toBe(false);
  });
  it('no match: "0", never open', () => expect(g({ found: 0, chosen: true })).toEqual({ badge: '0', open: false, none: true }));
  it('no search: the count, open as the person left it', () => {
    expect(g({ searching: false })).toEqual({ badge: '14', open: false, none: false });
    expect(g({ searching: false, chosen: true }).open).toBe(true);
  });
  it('still loading: "…", never "no match"', () => expect(g({ total: null, found: 0 })).toEqual({ badge: '…', open: false, none: false }));
});
