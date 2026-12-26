import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkDbUrl, checkSupabaseUrl, config } from '../scripts/sandbox/guard.mjs';

// The reset drops a whole database: these are the addresses it must never accept (docs/sandbox.md)
const url = (host: string, extra = '') => `postgresql://u:p@${host}/neondb?sslmode=require${extra}`;

describe('sandbox reset guard', () => {
  it('accepts only the sandbox database', () => {
    expect(checkDbUrl(url(config.dbHost)).hostname).toBe(config.dbHost);
  });
  it.each([
    ...config.liveDbEndpoints.map((e: string) => url(`${e}.c-7.ap-southeast-1.aws.neon.tech`)),
    url(config.dbHost.replace('.c-7', '-pooler.c-7')),
    url('ep-other-thing-123.c-7.ap-southeast-1.aws.neon.tech'),
    url(`${config.dbHost}.evil.example`),
    url(config.dbHost, `&host=${config.liveDbEndpoints[0]}.c-7.ap-southeast-1.aws.neon.tech`),
    url(config.dbHost, '&hostaddr=10.0.0.1'),
    url('localhost'),
    'not a url',
    '',
  ])('refuses %s', (bad) => expect(() => checkDbUrl(bad)).toThrow(/STOP/));
  it('allows localhost only when asked for a local test, never a live one', () => {
    expect(() => checkDbUrl(url('localhost'), { localTest: true })).not.toThrow();
    expect(() => checkDbUrl(url(`${config.liveDbEndpoints[0]}.aws.neon.tech`), { localTest: true })).toThrow(/LIVE/);
  });
  it('refuses the live sign-in project', () => {
    expect(() => checkSupabaseUrl(`https://${config.liveSupabaseRef}.supabase.co`)).toThrow(/STOP/);
    expect(() => checkSupabaseUrl(config.supabaseUrl)).not.toThrow();
  });
  it('the sandbox Worker claims no domain and only the sandbox bucket', () => {
    const w = fs.readFileSync('wrangler.sandbox.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, '');
    const c = JSON.parse(w) as { name: string; routes?: unknown; route?: unknown; env?: unknown; vars: Record<string, string> };
    expect(c.name).toBe('pearl-cvd-sandbox');
    expect([c.routes, c.route, c.env]).toEqual([undefined, undefined, undefined]);
    expect(c.vars.PHOTOS_S3_BUCKET).toBe(config.photosBucket);
    expect(w).not.toContain('pearllgd.com');
  });
});
