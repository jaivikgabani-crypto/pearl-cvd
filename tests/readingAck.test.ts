import { describe, expect, it } from 'vitest';
import { ackFor, defectLines, readingAck } from '../src/lib/saved';

describe('reading saved card', () => {
  it('restates defects, plan, observation and photos for the machine', () => {
    const a = readingAck({ code: 'PE01', changed: 2,
      reading: { taken_at: '2026-12-14T10:00:00Z', plan: 'shut_after', plan_hours: 2, observation: 'plasma steady', photos: [{}, {}, {}] },
      defect: { defects: { dots: 5, crack: 5 }, events: [], cells: [] } });
    expect(a.title).toBe('Reading saved · PE01');
    expect(a.head).toBe('Marked for PE01');
    expect(a.keep).toBe(true);
    const t = a.lines!.map((l) => l.text);
    expect(t).toContain('5 pcs dots');
    expect(t).toContain('5 pcs crack');
    expect(t.find((x) => x.startsWith('Plan: Shut after 2 h'))).toBeTruthy();
    expect(t).toContain('Observed: “plasma steady”');
    expect(t).toContain('3 photos');
    expect(a.lines!.find((l) => l.text === '5 pcs crack')!.tone).toBe('red');
  });
  it('a plain reading closes by itself and flags missing photos', () => {
    const a = readingAck({ code: 'PE02', changed: 0, reading: { taken_at: '2026-12-14T10:00:00Z', photos: [] } });
    expect(a.keep).toBe(false);
    expect(a.lines).toEqual([{ text: 'No photo', tone: 'amber' }]);
  });
  it('a defect report card lists the defects and stays', () => {
    expect(defectLines({ defects: { move: 1 }, events: ['plasma'], cells: [3, 7] }).map((l) => l.text)).toEqual(['1 pc moved', 'Plasma unstable', 'Pieces on the holder: 3, 7']);
    expect(ackFor('defect.report', { defects: { dots: 2 } })?.keep).toBe(true);
  });
  it('lists the pieces of each defect when they were tapped on the holder', () => {
    const t = defectLines({ defects: { dots: 3 }, defect_cells: { dots: [4, 7, 12] }, cells: [4, 7, 12], events: [] }).map((l) => l.text);
    expect(t).toContain('3 pcs dots · pieces 4, 7, 12');
    expect(t.some((x) => x.startsWith('Pieces on the holder'))).toBe(false);
  });
  it('shut down says the result is still due', () => {
    expect(ackFor('cycle.shutdown', {})!.title).toBe('Shut down');
  });
});
