import { describe, expect, it } from 'vitest';
import { DB_REQ_HEADERS, DB_RES_HEADERS, dbUpstream, pickHeaders } from '../src/lib/dbProxy';

const BASE = 'https://ep-x.apirest.c-5.ap-southeast-1.aws.neon.tech/neondb';
describe('dbUpstream', () => {
  it('forwards rest/v1 paths with the query verbatim', () => {
    expect(dbUpstream(BASE, ['rest', 'v1', 'zones'], '?select=*&id=eq.1')).toBe(`${BASE}/rest/v1/zones?select=*&id=eq.1`);
    expect(dbUpstream(`${BASE}/`, ['rest', 'v1', 'rpc', 'floor_state'], '')).toBe(`${BASE}/rest/v1/rpc/floor_state`);
  });
  it('rejects other paths and path tricks', () => {
    for (const p of [[], ['rest'], ['auth', 'v1', 'token'], ['rest', 'v2', 'x'], ['rest', 'v1', '..', 'x'], ['rest', 'v1', 'a/b'], ['rest', 'v1', '.']])
      expect(dbUpstream(BASE, p, '')).toBeNull();
  });
  it('encodes segments', () => { expect(dbUpstream(BASE, ['rest', 'v1', 'a b'], '')).toBe(`${BASE}/rest/v1/a%20b`); });
});

describe('pickHeaders', () => {
  it('passes only the allowed request headers', () => {
    const h = pickHeaders(new Headers({ apikey: 'k', Authorization: 'Bearer t', Prefer: 'count=exact', 'X-Person-Session': 's', cookie: 'c', host: 'pearllgd.com' }), DB_REQ_HEADERS);
    expect([...h.keys()].sort()).toEqual(['apikey', 'authorization', 'prefer', 'x-person-session']);
  });
  it('passes the count / profile response headers and keeps no-store', () => {
    const out = pickHeaders(new Headers({ 'content-type': 'application/json', 'content-range': '0-9/42', 'set-cookie': 'x' }), DB_RES_HEADERS, new Headers({ 'Cache-Control': 'no-store' }));
    expect(out.get('content-range')).toBe('0-9/42'); expect(out.get('cache-control')).toBe('no-store'); expect(out.get('set-cookie')).toBeNull();
  });
});
