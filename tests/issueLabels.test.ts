import { describe, expect, it } from 'vitest';
import { splitWarning, weighedLabels } from '@/lib/packets';

const label = (part: string, nos: string[]) => ({ part, nos, ct: 87.9, about: true }) as unknown as Parameters<typeof weighedLabels>[0][number];

describe('the weighed ct on the labels printed after an issue', () => {
  it('goes on a label that holds exactly the pieces of the job', () => {
    expect(weighedLabels([label('whole', ['a', 'b'])], ['b', 'a'], 300.32)[0]).toMatchObject({ ct: 300.32, about: false });
    expect(weighedLabels([label('issued', ['a'])], ['a'], 5)[0].ct).toBe(5);
  });
  it('never goes on a part of the job, on what stays, or without a reading', () => {
    expect(weighedLabels([label('whole', ['a'])], ['a', 'b'], 300.32)[0]).toMatchObject({ ct: 87.9, about: true });
    expect(weighedLabels([label('kept', ['a'])], ['a'], 5)[0].ct).toBe(87.9);
    expect(weighedLabels([label('whole', ['a'])], ['a'], null)[0].ct).toBe(87.9);
  });
  it('names the packets whose split was refused', () => {
    expect(splitWarning([])).toBeNull();
    expect(splitWarning(['PKT-59'])).toContain('split of PKT-59 was not saved');
  });
});
