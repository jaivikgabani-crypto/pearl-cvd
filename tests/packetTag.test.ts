import { describe, expect, it } from 'vitest';
import { packetTag } from '../src/lib/packets';

describe('REJECT / OK on packet labels', () => {
  it('comes from the start of the packet name', () => {
    expect(packetTag('REJECT · PE27/AUG02-26 (20 pcs)')).toBe('REJECT'); expect(packetTag('ok · PE27/AUG02-26')).toBe('OK');
  });
  it('is not guessed from other names', () => {
    for (const n of ['PK · PE08-NOV01 · 17 held', 'OKRA', 'OK2', 'not OK', '', null, undefined]) expect(packetTag(n)).toBeNull();
  });
});
