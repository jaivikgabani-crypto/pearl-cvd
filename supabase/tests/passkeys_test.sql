-- 0185: passkeys only on personal phones, only through the server key, one-use challenges, counter, and what a phone may touch.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); u3 uuid := gen_random_uuid();
  mine uuid; other uuid; floor_ uuid; me uuid; you uuid; s_me uuid := gen_random_uuid(); s_new uuid := gen_random_uuid();
  key text := repeat('k', 40); c text; r jsonb; passed int := 0; failed text[] := '{}';
  cred text := repeat('A', 43); spki text := repeat('B', 122);
  t record;
begin
  insert into people(name, role, home_site_id) values ('TEST Me', 'operator', masma) returning id into me;
  insert into people(name, role, home_site_id) values ('TEST You', 'operator', masma) returning id into you;
  insert into devices(auth_user_id, site_id, label, mode, area, person_id) values (u1, masma, 'TEST my phone', 'personal', 'lab', me) returning id into mine;
  insert into devices(auth_user_id, site_id, label, mode, area, person_id) values (u2, masma, 'TEST your phone', 'personal', 'lab', you) returning id into other;
  insert into devices(auth_user_id, site_id, label, mode, area, roles) values (u3, masma, 'TEST floor phone', 'shared', 'lab', '{operator}') returning id into floor_;
  insert into person_sessions(id, person_id, device_id, expires_at) values (s_me, me, mine, now() + interval '1 hour');
  delete from passkey_server_key;

  create or replace function pg_temp.on_phone(u uuid, s uuid default null) returns void language plpgsql as $f$
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true); perform set_config('request.jwt.claim.sub', u::text, true);
    perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
  end $f$;
  -- the error a statement gives, or 'no error'
  create or replace function pg_temp.err(q text) returns text language plpgsql as $f$
  begin execute q; return 'no error'; exception when others then return sqlerrm; end $f$;

  -- ── a shared floor phone
  perform pg_temp.on_phone(u3);
  r := passkey_status();
  if r->>'eligible' = 'false' and r->'credentials' = '[]'::jsonb then passed := passed + 1; else failed := failed || ('shared status ' || r::text); end if;
  for t in select * from (values ('select passkey_challenge(''auth'')'), ('select passkey_challenge(''register'')'), ('select passkey_material(''x'')'),
      (format('select passkey_register(%L, ''c'', %L, %L, 0)', key, cred, spki)), (format('select passkey_auth(%L, ''c'', %L, 0, gen_random_uuid())', key, cred))) v(q) loop
    perform passkey_set_server_key(key);
    if pg_temp.err(t.q) like 'NOT_PERSONAL_DEVICE%' then passed := passed + 1; else failed := failed || ('shared: ' || t.q || ' → ' || pg_temp.err(t.q)); end if;
  end loop;
  delete from passkey_server_key;

  -- ── my phone, before the server key is set
  perform pg_temp.on_phone(u1, s_me);
  if passkey_status()->>'armed' = 'false' then passed := passed + 1; else failed := failed || 'armed without a key'; end if;
  c := passkey_challenge('register')->>'challenge';
  if c ~ '^[A-Za-z0-9_-]{43}$' then passed := passed + 1; else failed := failed || ('challenge ' || c); end if;
  if pg_temp.err(format('select passkey_register(%L, %L, %L, %L, 0)', key, c, cred, spki)) like 'PASSKEY_NOT_CONFIGURED%' then passed := passed + 1; else failed := failed || 'not configured'; end if;
  if pg_temp.err('select passkey_set_server_key(''short'')') like 'KEY_TOO_SHORT%' then passed := passed + 1; else failed := failed || 'short key'; end if;
  perform passkey_set_server_key(key);
  if pg_temp.err(format('select passkey_register(%L, %L, %L, %L, 0)', repeat('x', 40), c, cred, spki)) like 'PASSKEY_SERVER_ONLY%' then passed := passed + 1; else failed := failed || 'wrong key'; end if;

  -- registering needs my PIN sign-in
  perform pg_temp.on_phone(u1);
  if pg_temp.err('select passkey_challenge(''register'')') like 'SIGN_IN_FIRST%' then passed := passed + 1; else failed := failed || 'register without sign-in'; end if;
  if pg_temp.err(format('select passkey_register(%L, %L, %L, %L, 0)', key, c, cred, spki)) like 'SIGN_IN_FIRST%' then passed := passed + 1; else failed := failed || 'finish without sign-in'; end if;
  perform pg_temp.on_phone(u1, s_me);
  r := passkey_register(key, c, cred, spki, 0, 'TEST my phone');
  if r->>'person_id' = me::text and r->>'device_id' = mine::text and jsonb_array_length(passkey_status()->'credentials') = 1 then passed := passed + 1; else failed := failed || ('register ' || r::text); end if;
  if pg_temp.err(format('select passkey_register(%L, %L, %L, %L, 0)', key, c, repeat('C', 43), spki)) like 'BAD_CHALLENGE%' then passed := passed + 1; else failed := failed || 'challenge used twice'; end if;

  -- ── sign in (no person signed in on the phone)
  perform pg_temp.on_phone(u1);
  c := passkey_challenge('auth')->>'challenge';
  r := passkey_auth(key, c, cred, 0, s_new);
  if r->>'ok' = 'true' and exists (select 1 from person_sessions where id = s_new and person_id = me and device_id = mine
      and expires_at between now() + interval '11 hours' and now() + interval '13 hours' and not coalesce(offline_verified, false)) then passed := passed + 1; else failed := failed || ('auth ' || r::text); end if;
  perform pg_temp.on_phone(u1, s_new);
  if current_person_id() = me then passed := passed + 1; else failed := failed || 'the session does not work'; end if;
  if pg_temp.err(format('select passkey_auth(%L, %L, %L, 0, gen_random_uuid())', key, c, cred)) like 'BAD_CHALLENGE%' then passed := passed + 1; else failed := failed || 'replayed challenge'; end if;
  c := passkey_challenge('auth')->>'challenge'; update webauthn_challenges set expires_at = now() - interval '1 second' where challenge = c;
  if pg_temp.err(format('select passkey_auth(%L, %L, %L, 0, gen_random_uuid())', key, c, cred)) like 'BAD_CHALLENGE%' then passed := passed + 1; else failed := failed || 'expired challenge'; end if;
  c := passkey_challenge('register')->>'challenge';
  if pg_temp.err(format('select passkey_auth(%L, %L, %L, 0, gen_random_uuid())', key, c, cred)) like 'BAD_CHALLENGE%' then passed := passed + 1; else failed := failed || 'register challenge used to sign in'; end if;
  -- counter
  c := passkey_challenge('auth')->>'challenge'; perform passkey_auth(key, c, cred, 7, gen_random_uuid());
  c := passkey_challenge('auth')->>'challenge';
  if pg_temp.err(format('select passkey_auth(%L, %L, %L, 7, gen_random_uuid())', key, c, cred)) like 'SIGN_COUNT_REPLAY%'
     and pg_temp.err(format('select passkey_auth(%L, %L, %L, 0, gen_random_uuid())', key, c, cred)) like 'SIGN_COUNT_REPLAY%' then passed := passed + 1; else failed := failed || 'counter'; end if;

  -- ── someone else's phone cannot use it, and cannot switch it off
  perform pg_temp.on_phone(u2);
  c := passkey_challenge('auth')->>'challenge';
  if pg_temp.err(format('select passkey_auth(%L, %L, %L, 9, gen_random_uuid())', key, c, cred)) like 'PASSKEY_UNKNOWN%'
     and pg_temp.err(format('select passkey_material(%L)', cred)) like 'PASSKEY_UNKNOWN%' then passed := passed + 1; else failed := failed || 'used from another phone'; end if;
  insert into person_sessions(id, person_id, device_id, expires_at) values ('00000000-0000-4000-8000-000000000185', you, other, now() + interval '1 hour');
  perform pg_temp.on_phone(u2, '00000000-0000-4000-8000-000000000185');
  if pg_temp.err(format('select passkey_revoke(%L)', (select id from person_passkeys where credential_id = cred))) like 'PASSKEY_UNKNOWN%' then passed := passed + 1; else failed := failed || 'revoked by another person'; end if;

  -- ── what a signed-in phone can touch directly
  perform pg_temp.on_phone(u1, s_me);
  set local role authenticated;
  for t in select * from (values ('insert into person_passkeys(person_id, device_id, credential_id, public_key_spki) select person_id, device_id, repeat(''D'', 43), public_key_spki from person_passkeys'),
      ('update person_passkeys set revoked_at = null'), ('delete from person_passkeys'), ('select * from webauthn_challenges'), ('select * from passkey_server_key'),
      ('select passkey_set_server_key(repeat(''z'', 40))'), ('select passkey_check_server(''z'')'), ('select passkey_device()'),
      ('select passkey_use_challenge(''c'', gen_random_uuid(), gen_random_uuid(), ''auth'')')) v(q) loop
    if pg_temp.err(t.q) like 'permission denied%' then passed := passed + 1; else failed := failed || ('open to the phone: ' || t.q || ' → ' || pg_temp.err(t.q)); end if;
  end loop;
  if (select count(*) from person_passkeys) = 1 then passed := passed + 1; else failed := failed || 'own passkey not readable'; end if;
  reset role;

  -- ── switching off
  perform passkey_revoke((select id from person_passkeys where credential_id = cred));
  if jsonb_array_length(passkey_status()->'credentials') = 0 and pg_temp.err(format('select passkey_material(%L)', cred)) like 'PASSKEY_UNKNOWN%' then passed := passed + 1; else failed := failed || 'revoke'; end if;
  c := passkey_challenge('register')->>'challenge'; perform passkey_register(key, c, repeat('E', 43), spki, 0);
  update devices set mode = 'shared', person_id = null where id = mine;
  update devices set mode = 'personal', person_id = me where id = mine;
  if not exists (select 1 from person_passkeys where device_id = mine and revoked_at is null) then passed := passed + 1; else failed := failed || 'kept after the phone was made shared'; end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
