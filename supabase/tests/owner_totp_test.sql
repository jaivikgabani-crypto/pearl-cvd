-- 0193: owner Authenticator unlock. RFC 6238 math, setup, replay, rate limit, 6 h expiry, telemetry stripping, refusals, reset.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid(); shared uuid; mine uuid; mine2 uuid; u3 uuid := gen_random_uuid();
  boss uuid; adm uuid; op uuid; mid uuid; s_boss uuid := gen_random_uuid(); s_boss2 uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_op uuid := gen_random_uuid();
  r jsonb; secret text; key_ bytea; step bigint := floor(extract(epoch from now()) / 30); passed int := 0; failed text[] := '{}'; f text; i int; wrong text;
  rfc bytea := convert_to('12345678901234567890', 'UTF8');
begin
  create or replace function pg_temp.err(q text) returns text language plpgsql as $f$
  begin execute q; return 'no error'; exception when others then return sqlerrm; end $f$;
  create or replace function pg_temp.act(u uuid, s uuid) returns void language sql as $f$
    select set_config('request.jwt.claims', json_build_object('sub', u)::text, true), set_config('request.headers', json_build_object('x-person-session', s)::text, true); $f$;
  create or replace function pg_temp.ok(c boolean, what text, inout p int, inout bad text[]) language plpgsql as $f$
  begin if c then p := p + 1; else bad := bad || what; end if; end $f$;

  -- RFC 6238 appendix B (SHA-1, 8 digits) and its 6-digit tail; base32 both ways
  for i, f in select * from (values (59, '94287082'), (1111111109, '07081804'), (1111111111, '14050471'), (1234567890, '89005924'), (2000000000, '69279037')) v(t, c) loop
    select * into passed, failed from pg_temp.ok(totp_code(rfc, i / 30, 8) = f, 'rfc ' || i, passed, failed);
  end loop;
  select * into passed, failed from pg_temp.ok(totp_code(rfc, 20000000000 / 30, 8) = '65353130', 'rfc 2e10', passed, failed);
  select * into passed, failed from pg_temp.ok(totp_code(rfc, 1) = '287082', 'six digits', passed, failed);
  select * into passed, failed from pg_temp.ok(totp_base32_encode(rfc) = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 'base32 encode', passed, failed);
  select * into passed, failed from pg_temp.ok(totp_base32_decode('gezd gnbv gy3t qojq gezd gnbv gy3t qojq') = rfc, 'base32 decode', passed, failed);

  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner Ü', 'admin', masma, true) returning id into boss;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into adm;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into devices(auth_user_id, site_id, label, mode, area, roles) values (u1, masma, 'TEST shared', 'shared', 'lab', '{operator,admin}') returning id into shared;
  insert into devices(auth_user_id, site_id, label, mode, area, person_id) values (u2, masma, 'TEST owner phone', 'personal', 'lab', boss) returning id into mine;
  insert into devices(auth_user_id, site_id, label, mode, area, person_id) values (u3, masma, 'TEST owner PC', 'personal', 'lab', boss) returning id into mine2;
  insert into person_sessions(id, person_id, device_id, expires_at) values (s_boss, boss, mine, now() + interval '12 hours'), (s_boss2, boss, mine2, now() + interval '12 hours'),
    (s_adm, adm, shared, now() + interval '12 hours'), (s_op, op, shared, now() + interval '12 hours');
  insert into machines(code, site_id) values ('ZZ93', masma) returning id into mid;
  insert into machine_live_state(machine_id, sample_at, h2, ch4, n2, co2, ar) values (mid, now(), 500, 25, 2, 1, 3);
  insert into machine_telemetry_hot(machine_id, bucket_at, source_file, first_serial, last_serial, samples, stats)
    values (mid, date_trunc('minute', now()), 'f', 1, 2, 2, '{"h2":[500,500,500,2],"ch4":[25,25,25,2],"ar":[3,3,3,2]}');

  -- everyone who is not an Owner is refused every call
  foreach f in array array['owner_totp_status()', 'owner_totp_begin_setup()', 'owner_totp_confirm_setup(''123456'')', 'owner_totp_unlock(''123456'')', 'owner_totp_lock()'] loop
    perform pg_temp.act(u1, s_adm);
    select * into passed, failed from pg_temp.ok(pg_temp.err('select ' || f) = 'NOT_ALLOWED', 'admin ' || f, passed, failed);
    perform pg_temp.act(u1, s_op);
    select * into passed, failed from pg_temp.ok(pg_temp.err('select ' || f) = 'NOT_ALLOWED', 'operator ' || f, passed, failed);
  end loop;
  perform pg_temp.act(u1, gen_random_uuid());
  select * into passed, failed from pg_temp.ok(pg_temp.err('select owner_totp_status()') = 'NOT_ALLOWED', 'nobody signed in', passed, failed);

  -- locked: the Owner gets no gases either
  perform pg_temp.act(u2, s_boss);
  r := owner_totp_status();
  select * into passed, failed from pg_temp.ok(r = '{"enrolled":false,"unlocked":false,"unlocked_until":null,"seconds_left":0}'::jsonb, 'status before ' || r::text, passed, failed);
  select * into passed, failed from pg_temp.ok((select e->'ch4' = 'null'::jsonb and e->'n2' = 'null' and e->'co2' = 'null' and e->'ar' = 'null' and e->'recipe' = 'null' and (e->>'h2')::numeric = 500
    from jsonb_array_elements(telemetry_live()) e where e->>'code' = 'ZZ93'), 'live locked', passed, failed);
  select * into passed, failed from pg_temp.ok((select not (s ? 'ch4') and not (s ? 'ar') and s ? 'h2' from (select telemetry_trend(mid, 24)->'points'->0->'stats' s) x), 'trend locked', passed, failed);
  select * into passed, failed from pg_temp.ok((select not (s ? 'ch4') and s ? 'h2' from (select telemetry_trend(mid, 200)->'points'->0->'stats' s) x), 'hourly trend locked', passed, failed);
  select * into passed, failed from pg_temp.ok(owner_totp_unlock('123456')->>'error' = 'NOT_ENROLLED', 'unlock before setup', passed, failed);

  -- setup
  r := owner_totp_begin_setup(); secret := r->>'secret';
  select * into passed, failed from pg_temp.ok(secret ~ '^[A-Z2-7]{32}$' and r->>'otpauth_uri' = 'otpauth://totp/Pearl%20CVD:TEST%20Owner%20%C3%9C?secret=' || secret || '&issuer=Pearl%20CVD', 'setup ' || r::text, passed, failed);
  secret := owner_totp_begin_setup()->>'secret'; key_ := totp_base32_decode(secret);
  select * into passed, failed from pg_temp.ok(secret <> r->>'secret', 'fresh secret each time', passed, failed);
  wrong := (select c from (select lpad(g::text, 6, '0') c from generate_series(0, 9) g) x where c not in (totp_code(key_, step - 1), totp_code(key_, step), totp_code(key_, step + 1)) limit 1);
  select * into passed, failed from pg_temp.ok(owner_totp_confirm_setup(wrong)->>'error' = 'BAD_CODE' and not owner_recipe_unlocked(), 'wrong first code', passed, failed);
  r := owner_totp_confirm_setup(totp_code(key_, step - 1));
  select * into passed, failed from pg_temp.ok((r->>'ok')::boolean and owner_recipe_unlocked(), 'confirm (one step behind) ' || r::text, passed, failed);
  r := owner_totp_status();
  select * into passed, failed from pg_temp.ok((r->>'enrolled')::boolean and (r->>'unlocked')::boolean and (r->>'seconds_left')::int = 21600 and not r ? 'secret', 'status after ' || r::text, passed, failed);
  select * into passed, failed from pg_temp.ok(pg_temp.err('select owner_totp_begin_setup()') = 'ALREADY_ENROLLED' and pg_temp.err('select owner_totp_confirm_setup(''000000'')') = 'ALREADY_ENROLLED', 'no second setup', passed, failed);
  select * into passed, failed from pg_temp.ok((select (e->>'ch4')::numeric = 25 and (e->>'n2')::numeric = 2 and (e->>'co2')::numeric = 1 and (e->>'ar')::numeric = 3
    from jsonb_array_elements(telemetry_live()) e where e->>'code' = 'ZZ93'), 'live unlocked', passed, failed);
  select * into passed, failed from pg_temp.ok(telemetry_trend(mid, 24)->'points'->0->'stats' ? 'ch4', 'trend unlocked', passed, failed);

  -- another device of the same Owner is still locked; an Admin never sees it
  perform pg_temp.act(u3, s_boss2);
  select * into passed, failed from pg_temp.ok(not owner_recipe_unlocked() and cardinality(telemetry_hidden()) = 4, 'other device locked', passed, failed);
  perform pg_temp.act(u1, s_adm);
  select * into passed, failed from pg_temp.ok(cardinality(telemetry_hidden()) = 4, 'admin locked', passed, failed);

  -- replay: a used step (or an older one) never works again, on any device, and does not count as a guess
  perform pg_temp.act(u3, s_boss2);
  select * into passed, failed from pg_temp.ok(owner_totp_unlock(totp_code(key_, step - 1))->>'error' = 'CODE_USED' and (select fail_count from owner_totp where person_id = boss) = 0, 'replay', passed, failed);
  select * into passed, failed from pg_temp.ok((owner_totp_unlock(totp_code(key_, step))->>'ok')::boolean, 'next code', passed, failed);
  select * into passed, failed from pg_temp.ok((owner_totp_unlock(totp_code(key_, step + 1))->>'ok')::boolean, 'one step ahead', passed, failed);
  select * into passed, failed from pg_temp.ok(owner_totp_unlock(totp_code(key_, step))->>'error' = 'CODE_USED', 'older step refused', passed, failed);
  select * into passed, failed from pg_temp.ok(owner_totp_unlock(totp_code(key_, step + 2))->>'error' = 'BAD_CODE', 'two steps ahead', passed, failed);

  -- lock now: this device only
  perform owner_totp_lock();
  select * into passed, failed from pg_temp.ok(not owner_recipe_unlocked(), 'lock now', passed, failed);
  perform pg_temp.act(u2, s_boss);
  select * into passed, failed from pg_temp.ok(owner_recipe_unlocked(), 'the other device stays', passed, failed);

  -- 6 hours
  update owner_recipe_unlocks set unlocked_until = now() + interval '1 second' where device_id = mine;
  select * into passed, failed from pg_temp.ok(owner_recipe_unlocked(), 'just inside', passed, failed);
  update owner_recipe_unlocks set unlocked_until = now() where device_id = mine;
  select * into passed, failed from pg_temp.ok(not owner_recipe_unlocked() and cardinality(telemetry_hidden()) = 4 and not (owner_totp_status()->>'unlocked')::boolean, 'expired', passed, failed);

  -- rate limit: one wrong above; four more make five -> 15 minutes, and then a right code is refused too
  update owner_totp set fail_count = 0, locked_until = null, last_step = 0 where person_id = boss;
  for i in 1 .. 4 loop r := owner_totp_unlock(wrong); end loop;
  select * into passed, failed from pg_temp.ok(r->>'error' = 'BAD_CODE' and (r->>'attempts_left')::int = 1, 'fourth wrong ' || r::text, passed, failed);
  r := owner_totp_unlock('abc');
  select * into passed, failed from pg_temp.ok(r->>'error' = 'LOCKED' and (r->>'retry_seconds')::int = 900, 'fifth wrong ' || r::text, passed, failed);
  select * into passed, failed from pg_temp.ok(owner_totp_unlock(totp_code(key_, step))->>'error' = 'LOCKED' and not owner_recipe_unlocked(), 'right code while locked', passed, failed);
  update owner_totp set locked_until = now() - interval '1 second' where person_id = boss;
  select * into passed, failed from pg_temp.ok((owner_totp_unlock(totp_code(key_, step))->>'ok')::boolean, 'after the wait', passed, failed);

  -- no longer an Owner: the unlock is worth nothing
  update people set is_owner = false where id = boss;
  select * into passed, failed from pg_temp.ok(not owner_recipe_unlocked() and pg_temp.err('select owner_totp_status()') = 'NOT_ALLOWED', 'owner flag removed', passed, failed);
  update people set is_owner = true where id = boss;

  -- audit, then the recovery helper
  select * into passed, failed from pg_temp.ok((select array_agg(distinct event order by event) from owner_totp_audit where person_id = boss) = '{fail,lock,setup,unlock}', 'audit', passed, failed);
  select * into passed, failed from pg_temp.ok(pg_temp.err('select owner_totp_reset(''TEST Admin'')') like 'OWNER_NOT_FOUND%', 'reset a non-owner', passed, failed);
  perform owner_totp_reset(' test owner ü ');
  select * into passed, failed from pg_temp.ok(not exists (select 1 from owner_totp where person_id = boss) and not owner_recipe_unlocked()
    and (select event from owner_totp_audit where person_id = boss order by id desc limit 1) = 'reset' and not (owner_totp_status()->>'enrolled')::boolean, 'reset', passed, failed);

  -- grants: the tables are closed, the helpers are not callable, the app's five are
  foreach f in array array['owner_totp', 'owner_recipe_unlocks', 'owner_totp_audit'] loop
    select * into passed, failed from pg_temp.ok(not has_table_privilege('authenticated', f, 'select,insert,update,delete') and not has_table_privilege('anon', f, 'select,insert,update,delete')
      and (select relrowsecurity from pg_class where oid = f::regclass), 'closed ' || f, passed, failed);
  end loop;
  foreach f in array array['owner_totp_reset(text)', 'owner_totp_check(uuid,text)', 'owner_totp_open(uuid)', 'totp_code(bytea,bigint,integer)', 'owner_recipe_unlocked()', 'telemetry_hidden()'] loop
    select * into passed, failed from pg_temp.ok(not has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute'), 'revoked ' || f, passed, failed);
  end loop;
  foreach f in array array['owner_totp_status()', 'owner_totp_begin_setup()', 'owner_totp_confirm_setup(text)', 'owner_totp_unlock(text)', 'owner_totp_lock()'] loop
    select * into passed, failed from pg_temp.ok(has_function_privilege('authenticated', f, 'execute') and not has_function_privilege('anon', f, 'execute'), 'granted ' || f, passed, failed);
  end loop;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ', ');
end $$;
