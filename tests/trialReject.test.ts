import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Pieces } from '@/lib/floor';
import { trialRejectNote, trialRejects, withoutTrialRejects } from '@/lib/trialReject';

const row = (id: string) => [id, id.toUpperCase()] as unknown as Pieces['blocks'][number];
const pieces: Pieces = { seeds: [row('s1'), row('s2')], blocks: [row('b1')], finished: [row('f1')], trial_reject: ['s1', 'f1', 'elsewhere'] };

describe('trial-run pieces are REJECT (0209)', () => {
  it('keeps them out of the Laser and Polish stock and counts them', () => {
    const r = withoutTrialRejects(pieces);
    expect(r.n).toBe(2);
    expect([...r.pieces!.seeds, ...r.pieces!.blocks, ...r.pieces!.finished!].map((x) => x[0])).toEqual(['s2', 'b1']);
  });
  it('changes nothing before the server sends the list', () => {
    const old = { seeds: pieces.seeds, blocks: pieces.blocks };
    expect(withoutTrialRejects(old)).toEqual({ pieces: old, n: 0 });
    expect(withoutTrialRejects(null)).toEqual({ pieces: null, n: 0 });
    expect(trialRejects(old).size).toBe(0);
  });
  it('says who releases them', () => {
    expect(trialRejectNote(1)).toContain('1 trial-run piece is REJECT');
    expect(trialRejectNote(3)).toContain('Admin or the Owner');
  });
  it('the migration has the lock timeout and changes no existing row', () => {
    const sql = readFileSync('supabase/migrations/0209_trial_run_stays_reject.sql', 'utf8');
    expect(sql).toContain("set local lock_timeout = '10s'");
    expect(sql).not.toMatch(/^\s*(update|delete from|drop table|truncate)\b/im);
  });
});
