import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Every kind of save must name the right it needs (0149: an unmapped kind is refused with UNKNOWN_KIND). Static: reads the migrations and the app.
const DIR = 'supabase/migrations';
const sql = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort().map((f) => ({ f, t: readFileSync(join(DIR, f), 'utf8') }));
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) ? [p] : []; });
const newest = [...sql].reverse().find((x) => /function public\.sync_required_permission\(/i.test(x.t))!;
const body = newest.t.slice(newest.t.search(/function public\.sync_required_permission\(/i)); const map = body.slice(0, body.indexOf('$function$;') + 1);
// a later migration may add kinds with patch('public.sync_required_permission(text)', …) (0180)
const added = sql.filter((x) => x.f > newest.f).flatMap((x) => x.t.split('\n').filter((l) => l.includes("patch('public.sync_required_permission(text)'"))).join('\n');
const mapped = new Map([...`${map}\n${added}`.matchAll(/when '([a-z_]+\.[a-z_]+)' then '([^']+)'/g)].map((m) => [m[1], m[2]]));

describe('sync_required_permission', () => {
  it('has no silent default: an unknown kind gives null', () => { expect(map).not.toMatch(/\belse\b/i); expect(mapped.size).toBeGreaterThan(50); });
  it('maps every kind the database handles', () => {
    const kinds = new Set<string>();
    for (const { t } of sql) for (const m of t.matchAll(/p_kind (?:=|in|<>|not in) ?(\([^)]*\)|'[^']+')/g)) for (const k of m[1].matchAll(/'([a-z_]+\.[a-z_]+)'/g)) kinds.add(k[1]);
    expect(kinds.size).toBeGreaterThan(30);
    expect([...kinds].filter((k) => !mapped.has(k))).toEqual([]);
  });
  it('maps every kind the app sends', () => {
    const kinds = new Set<string>();
    for (const f of walk('src')) for (const m of readFileSync(f, 'utf8').matchAll(/(?:\bact\(\s*|kind: )'([a-z_]+\.[a-z_]+)'/g)) kinds.add(m[1]);
    expect(kinds.size).toBeGreaterThan(40);
    expect([...kinds].filter((k) => !mapped.has(k))).toEqual([]);
  });
  it('boxes and packet splits need their own right', () => { for (const k of ['box.create', 'box.put', 'box.take', 'box.edit', 'packet.split']) expect(mapped.get(k), k).toBe('stock.boxes'); });
  it('sync_apply refuses an unknown kind and keeps the owner read-only, before anything else runs', () => {
    const full = [...sql].reverse().find((x) => /function public\.sync_apply\(/i.test(x.t))!;   // the newest one written out in full (0159 only adds lines to it)
    const s = full.t.slice(full.t.search(/function public\.sync_apply\(/i));
    expect(s.indexOf('UNKNOWN_KIND')).toBeGreaterThan(0); expect(s.indexOf('OWNER_READ_ONLY')).toBeGreaterThan(0);
    expect(s.indexOf('OWNER_READ_ONLY')).toBeLessThan(s.indexOf('station_guard(')); expect(s.indexOf('UNKNOWN_KIND')).toBeLessThan(s.indexOf('station_guard('));
  });
});
