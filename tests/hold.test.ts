import { describe, expect, it } from 'vitest';
import { holdParts, holdPlace, holdText, packetHoldTag } from '../src/lib/hold';

describe('OK / REJECT of a held piece', () => {
  it('goes in front of the reason and comes back out', () => {
    expect(holdText('REJECT', ' crack ')).toBe('REJECT · crack'); expect(holdText('OK')).toBe('OK');
    expect(holdParts('REJECT · crack')).toEqual({ tag: 'REJECT', why: 'crack' }); expect(holdParts('OK · ')).toEqual({ tag: 'OK', why: '' });
  });
  it('is never guessed for a piece held before', () => {
    expect(holdParts('crack')).toEqual({ tag: null, why: 'crack' }); expect(holdParts(null)).toEqual({ tag: null, why: '' });
  });
  it('a packet shows it only when all its pieces agree', () => {
    expect(packetHoldTag('PK · PE08-NOV01 · 17 held', ['REJECT', 'REJECT'])).toBe('REJECT');
    expect(packetHoldTag('REJECT · x', ['OK', 'REJECT'])).toBeNull(); expect(packetHoldTag('x', ['OK', null])).toBeNull();
  });
  it('without held pieces the packet name counts, as before', () => {
    expect(packetHoldTag('OK · PE27/AUG02-26', [undefined, null])).toBe('OK'); expect(packetHoldTag('x', [])).toBeNull();
  });
  it('where it belongs: machine / batch, the machine never twice (0165)', () => {
    expect(holdPlace({ who: 'PE08', job: 'P1080' })).toBe('PE08/P1080'); expect(holdPlace({ who: 'PE08', job: 'PE08/P00344' })).toBe('PE08/P00344');
    expect(holdPlace({ job: 'P1080' })).toBe('P1080'); expect(holdPlace({})).toBe('batch');
  });
});
