import { describe, expect, it } from 'vitest';
import { projectPolish, type PolishBoard } from '@/lib/polish';
import { mayTakeOff, pieceKey, staleWeigh, type Wave, waveTotals } from '@/lib/polishWaves';

const w = (no: number, pcs: number, ct?: number, here = pcs, off?: boolean): Wave => ({ no, pcs, ct, here, off, at: '2026-12-30T10:00:00Z' });
describe('polish waves (0203)', () => {
  it('19 + 11: pieces and ct are the exact sum of the waves', () => expect(waveTotals([w(1, 19, 57), w(2, 11, 33)])).toMatchObject({ pcs: 30, ct: 90, gone: 0 }));
  it('a part that went back before wave 2 does not shrink what wave 1 brought', () => expect(waveTotals([w(1, 19, 57, 14), w(2, 11, 33)])).toMatchObject({ pcs: 30, ct: 90, gone: 5 }));
  it('a wave not weighed makes the total unknown, never a smaller number', () => expect(waveTotals([w(1, 19, 57), w(2, 11)]).ct).toBeNull());
  it('a wave taken off is not counted', () => expect(waveTotals([w(1, 19, 57), w(2, 11, 33, 0, true)])).toMatchObject({ pcs: 19, ct: 57, gone: 0 }));
  it('only a later wave that is whole can be taken off', () => expect([w(1, 19), w(2, 11), w(3, 4, 1, 3), w(4, 2, 1, 0, true)].map(mayTakeOff)).toEqual([false, true, false, false]));
  it('a total typed for 19 pieces is void on 30, and good again on the same 19', () => {
    const typed = { for: pieceKey([{ cell_no: 2 }, { cell_no: 1 }]), total: '55', photos: [] };
    expect(typed.for).toBe('1,2'); expect(staleWeigh(typed, '1,2,3')).toBe(true); expect(staleWeigh(typed, '1,2')).toBe(false);
    expect(staleWeigh({ for: '1,2', total: '', photos: [] }, '1,2,3')).toBe(false);
  });
  it('taking one wave off keeps the card on the phone', () => {
    const base = { server_time: '', recent: [], open: [{ id: 'j', pieces: [] }] } as unknown as PolishBoard;
    const item = (payload: object) => ({ kind: 'polish.cancel', payload, device_time: '' }) as never;
    expect(projectPolish(base, [item({ job_id: 'j', wave: 2 })]).open).toHaveLength(1);
    expect(projectPolish(base, [item({ job_id: 'j' })]).open).toHaveLength(0);
  });
});
