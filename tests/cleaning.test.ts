import { describe, expect, it } from 'vitest';
import { sameName } from '../src/lib/floor';
import { cleaningSteps, sopDuplicate } from '../src/lib/sop';

const steps = ['Window cleaning', 'Chamber & Stage cleaning', 'Moly centering', 'Layout made & approved', 'Put layout & approved by',
  'Condition checked & approved', 'Pre leak rate', 'Final approved & recipe start'].map((title, i) => ({ step_no: i + 1, title }));

describe('cleaning checklist batch-sign (owner 20-12-2026)', () => {
  it('hides only the pre-growth SOP duplicates', () => {
    expect(steps.filter((s) => sopDuplicate(s.title)).map((s) => s.step_no)).toEqual([6, 7, 8]);
    expect(sopDuplicate('O₂ check')).toBe(true); expect(sopDuplicate('Methane start')).toBe(true);
  });
  it('operator A signs 3, operator B signs the rest; SOP duplicates recorded only with the last physical task', () => {
    expect(cleaningSteps(steps, [], [1, 2, 3])).toEqual({ mine: [1, 2, 3], auto: [] });
    expect(cleaningSteps(steps, [1, 2, 3], [3, 4, 5])).toEqual({ mine: [4, 5], auto: [6, 7, 8] });   // 3 already signed: never overwritten
    expect(cleaningSteps(steps, [1, 2, 3, 4, 5, 7], [])).toEqual({ mine: [], auto: [6, 8] });
  });
  it('matches own jobs by name, case and spaces ignored', () => {
    expect(sameName(' Ravi  Kumar', 'ravi kumar ')).toBe(true);
    expect(sameName('Ravi', 'Ravi Kumar')).toBe(false); expect(sameName(null, 'Ravi')).toBe(false);
  });
});
