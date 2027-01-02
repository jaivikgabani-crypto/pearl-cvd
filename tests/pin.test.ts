import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { PearlDB, _setDbForTests } from '../src/lib/db';
import { checkPinOffline } from '../src/lib/pin';

// Real hash produced by Supabase Postgres: extensions.crypt('4321', gen_salt('bf', 6))
const PG_HASH = '$2a$06$z8GQitH7wsL7PguIaBOz4OnHKdmTy4SKG/rWeb0FdVJ5RX8t9VP..';
let n = 0;
beforeEach(() => { _setDbForTests(new PearlDB(`pin-${n++}`)); });

describe('offline PIN check', () => {
  it('accepts the right PIN against a Postgres bcrypt hash', async () => {
    expect(await checkPinOffline('p1', '4321', PG_HASH)).toEqual({ ok: true });
  });
  it('locks after 5 wrong tries, then unlocks after 5 minutes', async () => {
    const t = 1_000_000;
    for (let i = 1; i <= 4; i++) expect((await checkPinOffline('p1', '0000', PG_HASH, t)).ok).toBe(false);
    const fifth = await checkPinOffline('p1', '0000', PG_HASH, t);
    expect(fifth).toMatchObject({ ok: false, error: 'LOCKED' });
    expect(await checkPinOffline('p1', '4321', PG_HASH, t + 1000)).toMatchObject({ error: 'LOCKED' });
    expect(await checkPinOffline('p1', '4321', PG_HASH, t + 5 * 60_000 + 1)).toEqual({ ok: true });
  });
  it('person without a PIN must set one first', async () => {
    expect(await checkPinOffline('p2', '1234', null)).toMatchObject({ error: 'NO_PIN' });
  });
  it('honours the server lock heard at the last bootstrap, even with the right PIN', async () => {
    const until = new Date(1_000_000 + 60_000).toISOString();
    expect(await checkPinOffline('p3', '4321', PG_HASH, 1_000_000, until)).toMatchObject({ ok: false, error: 'LOCKED' });
    expect(await checkPinOffline('p3', '4321', PG_HASH, 1_000_000 + 61_000, until)).toEqual({ ok: true });
  });
});
