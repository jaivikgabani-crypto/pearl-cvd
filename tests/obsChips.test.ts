import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { activeChips, DEFAULT_CHIPS, setChips, type ObsChip } from '../src/lib/obsChips';
import { isOkay } from '../src/lib/runFeed';
import { obsText, okTags, tagChips, tagWords, toggleTag } from '../src/lib/shiftHandover';

describe('observation chips (0202)', () => {
  it('the app starts with exactly the rows the migration seeds', () => {
    const sql = readFileSync('supabase/migrations/0202_observation_chips.sql', 'utf8');
    const rows = [...sql.matchAll(/^ {2}\('(\w+)',\s+'(\w+)',\s+'([^']+)',\s+'(\w+)',\s+(null|'\w+'),\s+(\d+)\)/gm)]
      .map(([, key, grp, label, tone, defect, sort]) => ({ key, grp, label, tone, defect: defect === 'null' ? null : defect.slice(1, -1), sort_order: Number(sort), active: true, replaced_by: null }));
    expect(rows).toEqual(DEFAULT_CHIPS);
    expect(okTags()).toEqual(['pieces_ok', 'plasma_ok', 'gas_ok']);
    expect(['pieces_ok', 'plasma_ok', 'gas_ok', 'plasma_edge', 'plasma_rp'].map(tagWords)).toEqual(['Pieces clean', 'Plasma stable', 'Gas stable', 'Plasma edge hot', 'High RP / arcing']);
  });

  it('a renamed or switched-off chip keeps its words on old readings; an empty answer changes nothing', () => {
    expect(setChips([])).toBe(false);
    const grit = DEFAULT_CHIPS.find((c) => c.key === 'grit')!;
    const now: ObsChip[] = DEFAULT_CHIPS.map((c) => (c.key === 'grit' ? { ...c, active: false, replaced_by: 'c_new' } : c.key === 'uneven' ? { ...c, active: false } : c));
    now.push({ ...grit, key: 'c_new', label: 'Graphite grit', tone: 'red' }, { ...grit, key: 'c_fine', grp: 'machine', label: 'Water flow fine', tone: 'ok', sort_order: 50 });
    expect(setChips(now)).toBe(true);
    expect(tagChips(['grit', 'uneven'])).toEqual([{ label: 'Grit', n: null, serious: false }, { label: 'Uneven growth', n: null, serious: false }]);
    expect(tagChips(['c_new'])).toEqual([{ label: 'Graphite grit', n: null, serious: true }]);
    expect(activeChips().map((c) => c.key)).not.toContain('grit');
    expect(okTags()).toEqual(['pieces_ok', 'plasma_ok', 'gas_ok', 'c_fine']); expect(obsText(okTags())).toBe('Okay');
    // two fine ticks of one group stand together; a wrong one takes both off
    expect(toggleTag(['gas_ok'], 'c_fine')).toEqual(['gas_ok', 'c_fine']); expect(toggleTag(['gas_ok', 'c_fine'], 'temp_up')).toEqual(['temp_up']);
    expect(isOkay('Water flow fine')).toBe(true); expect(isOkay('Graphite grit')).toBe(false);
    setChips(DEFAULT_CHIPS);
  });

  it('no fine chip on: nothing counts as Okay', () => {
    setChips(DEFAULT_CHIPS.map((c) => (c.tone === 'ok' ? { ...c, active: false } : c)));
    expect(okTags()).toEqual([]); expect(obsText([])).toBeNull();
    setChips(DEFAULT_CHIPS);
  });
});
