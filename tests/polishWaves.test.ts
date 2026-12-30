import { describe, expect, it } from 'vitest';
import { projectPolish, type PolishBoard } from '@/lib/polish';
import { mayTakeOff, pieceKey, progressText, staleWeigh, stillComing, type Wave, waveOf, waveTotals } from '@/lib/polishWaves';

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
  it('the progress line, wave by wave', () => {
    expect(progressText({ total: 30, received: 9, at_laser: 21 }, [w(1, 9)])).toBe('9 of 30 received · 21 at Laser');
    expect(progressText({ total: 30, received: 20, at_laser: 10 }, [w(1, 9), w(2, 11)])).toBe('20 of 30 received (9 + 11) · 10 at Laser');
    expect(progressText({ total: 30, received: 28, held: 2 }, [w(1, 9), w(2, 19)])).toBe('28 of 30 received (9 + 19) · 2 held at Laser');
    expect(progressText({ total: 30, received: 30, earlier: 19 }, [w(1, 11)])).toBe('30 of 30 received (19 earlier + 11)');
    expect(progressText({ total: 30, received: 30 }, [w(1, 30)])).toBeNull();
    expect(progressText(undefined, [w(1, 9)])).toBeNull();
  });
  it('the note before sending says what is still to come, and only then', () => {
    expect(stillComing({ total: 30, received: 9, at_laser: 21 }, false)).toContain('21 pcs still at Laser: this sends a partial packet.');
    expect(stillComing({ total: 30, received: 9, at_laser: 21 }, true)).toContain('this card stays open');
    expect(stillComing({ total: 30, received: 9, waiting: 11 }, false)).toContain('Accept the waiting pieces first');
    expect(stillComing({ total: 30, received: 28, held: 2 }, false)).toBeNull();
  });
  it('a piece says its wave only when the server sent the ids', () => {
    expect([...waveOf([{ ...w(1, 1), ids: ['a'] }, { ...w(2, 1), ids: ['b'] }])]).toEqual([['a', 1], ['b', 2]]);
    expect(waveOf([w(1, 1)]).size).toBe(0);
  });
  it('taking one wave off keeps the card on the phone', () => {
    const base = { server_time: '', recent: [], open: [{ id: 'j', pieces: [] }] } as unknown as PolishBoard;
    const item = (payload: object) => ({ kind: 'polish.cancel', payload, device_time: '' }) as never;
    expect(projectPolish(base, [item({ job_id: 'j', wave: 2 })]).open).toHaveLength(1);
    expect(projectPolish(base, [item({ job_id: 'j' })]).open).toHaveLength(0);
  });
});
