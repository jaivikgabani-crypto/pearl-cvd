// CLAUDE.md "Green tick": every new number is on the card. Static guard over the migrations and the app.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { madeGroups, madeTitle } from '../src/lib/newNumbers';

const read = (f: string) => readFileSync(f, 'utf8');
const sql = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).map((f) => read(join('supabase/migrations', f))).join('\n');
const watched = [...sql.matchAll(/\['([a-z_]+)', '((?:[a-z_]+_)?no)'\]/g)].map((m) => [m[1], m[2]]);

describe('green tick', () => {
  it('every table whose numbers are noted has a line on the card', () => {
    expect(watched.length).toBeGreaterThan(10);
    expect(watched.filter(([t, col]) => !madeGroups({ created: [{ t, col, no: 'X1' }] }).length)).toEqual([]);
  });
  it('says what is new, grouped', () => {
    const g = madeGroups({ created: [{ t: 'seeds', no: 'S1' }, { t: 'seeds', no: 'S2' }, { t: 'storage_boxes', col: 'box_no', no: 'PKT-4', purpose: 'packet' }] });
    expect(g.map(madeTitle)).toEqual(['New packet', '2 new seeds']);
    expect(madeGroups({})).toEqual([]);
  });
  it('the save path and the card show them', () => {
    expect(read('src/lib/floor.ts')).toContain('madeGroups(r!.result)');
    expect(read('src/components/SavedAck.tsx')).toContain('big.made');
    expect(sql).toContain("jsonb_build_object('created'");
  });
});
