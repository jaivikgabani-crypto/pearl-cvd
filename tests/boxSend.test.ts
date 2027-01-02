import { describe, expect, it } from 'vitest';
import { type BoxSend, sendGroups, skippedText } from '@/lib/boxSend';

const job = (id: string, more: Partial<BoxSend> = {}): BoxSend => ({ id, group_id: 'g1', dest: 'laser', job_no: `LJ/${id}`, sent_at: '2027-01-02T10:00:00Z', pcs: 2, ct: 10, box_no: 'BOX-5', by: 'A', to: 'B', status: 'issued', pieces: [], skipped: 3, ...more });

describe('one whole-box send, one entry (0215)', () => {
  it('adds up the jobs of one send and keeps the skipped count once', () => {
    const [g, ...rest] = sendGroups([job('1'), job('2', { status: 'received' })]);
    expect(rest).toHaveLength(0);
    expect(g).toMatchObject({ pcs: 4, ct: 20, skipped: 3, job_nos: 'LJ/1, LJ/2', open: true });
  });
  it('a send from before (no group) stands alone; all back is not open', () => {
    const list = sendGroups([job('1', { group_id: undefined, status: 'received' }), job('2', { group_id: undefined, status: 'cancelled' })]);
    expect(list.map((g) => g.open)).toEqual([false, false]);
  });
  it('says why pieces stay', () => {
    expect(skippedText([{ why: 'on no open batch' }, { why: 'on no open batch' }, { why: 'its run is growing now' }])).toEqual(['2 on no open batch', '1 its run is growing now']);
  });
});
