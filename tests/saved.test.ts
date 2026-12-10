import { describe, expect, it } from 'vitest';
import { ackFor } from '../src/lib/saved';

// polish.issue has two outcomes; the second used to sit under a duplicate `case` label (reached only by fall-through)
describe('ackFor polish.issue', () => {
  it('straight from the laser', () => {
    expect(ackFor('polish.issue', { notes: 'Straight from the laser', count: 2, summary: 'S1', view: { to: 'Ravi' } })?.title).toBe('Received from laser · sent to polish');
  });
  it('normal issue to polish', () => {
    expect(ackFor('polish.issue', { count: 2, summary: 'S1' })?.title).toBe('Sent to polish');
  });
});
