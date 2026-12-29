-- 0194: the "No box" list, gas flows off the readings table, a signed-out session.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; p_op uuid; p_own uuid; s_op uuid := gen_random_uuid(); s_own uuid := gen_random_uuid();
  old_c uuid; new_c uuid; cyc uuid; m uuid := (select id from machines where code = 'PE01'); r jsonb; n int; bat uuid := gen_random_uuid(); passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST 0194') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into p_op;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Own', 'admin', masma, true) returning id into p_own;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, p_op, dev, now() - interval '10 hours', now() + interval '1 hour'), (s_own, p_own, dev, now() - interval '10 hours', now() + interval '1 hour');
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true); perform set_config('request.jwt.claim.sub', u::text, true);
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);

  insert into storage_boxes(box_no, name, site_id, purpose) values ('BOX-TEST', 'Test', masma, 'any');
  -- H1 a chocolate from before the vault, never in a box, is no gap; one made since is; one taken out of a box is
  n := (box_outside()->>'chocolates')::int;
  insert into chocolates(chocolate_no, barcode, site_id, weight, total_pieces, status, created_at) values ('TEST-OLD', '1899999001', masma, 10, 4, 'available', (select started_at from box_placement_start) - interval '1 day') returning id into old_c;
  if (box_outside()->>'chocolates')::int = n then
    insert into chocolates(chocolate_no, barcode, site_id, weight, total_pieces, status) values ('TEST-NEW', '1899999002', masma, 10, 4, 'available') returning id into new_c;
    update chocolates set last_box_id = (select id from storage_boxes where box_no = 'BOX-TEST') where id = old_c;
    if (box_outside()->>'chocolates')::int = n + 2 then passed := passed + 1; else failed := failed || ('H1b ' || box_outside()::text); end if;
  else failed := failed || ('H1 ' || box_outside()::text); end if;

  -- H2 gas flows: not readable from the table; readings_seen gives them to an unlocked Owner only
  insert into batches(id, batch_no, site_id, status, loaded_at) values (bat, 'TEST-0194', masma, 'completed', now());
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, status, start_at, input_type, start_entered_at) values (gen_random_uuid(), bat, m, masma, 1, 'running', now() - interval '2 hours', 'batch', now()) returning id into cyc;
  perform set_config('request.headers', json_build_object('x-person-session', s_own)::text, true);   -- only the Owner's writes keep the gases
  insert into readings(id, machine_id, site_id, cycle_id, record_type, taken_at, h2, ch4, n2, ar) values (gen_random_uuid(), m, masma, cyc, 'pre_process', now(), 500, 25, 1, 2);
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  if not has_column_privilege('authenticated', 'public.readings', 'ch4', 'select') and not has_column_privilege('authenticated', 'public.readings', 'n2', 'select') and not has_column_privilege('authenticated', 'public.readings', 'ar', 'select')
     and has_column_privilege('authenticated', 'public.readings', 'h2', 'select')
     and (select x.ch4 is null and x.n2 is null and x.ar is null and x.h2 = 500 from readings_seen(array[cyc]) x) then passed := passed + 1; else failed := failed || 'H2'::text; end if;
  perform set_config('request.headers', json_build_object('x-person-session', s_own)::text, true);
  if (select x.ch4 is null and x.n2 is null from readings_seen(array[cyc]) x) then   -- locked Owner (0193): no gases either
    insert into owner_recipe_unlocks(person_id, device_id, unlocked_at, unlocked_until) values (p_own, dev, now(), now() + interval '1 hour');
    if (select x.ch4 = 25 and x.n2 = 1 from readings_seen(array[cyc]) x) then passed := passed + 1; else failed := failed || 'H3 unlocked'::text; end if;
  else failed := failed || 'H3 locked'::text; end if;

  -- H4 a signed-out session: work done before the sign-out still syncs, work dated after it does not
  update person_sessions set ended_at = now() - interval '5 hours' where id = s_op;
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'test.nothing', 'payload', '{}'::jsonb, 'device_time', now() - interval '6 hours', 'person_session_id', s_op),
                                   jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'test.nothing', 'payload', '{}'::jsonb, 'device_time', now(), 'person_session_id', s_op)));
  if r->0->>'error' not like 'NO_VALID_PERSON_SESSION%' and r->1->>'error' like 'NO_VALID_PERSON_SESSION%' then passed := passed + 1; else failed := failed || ('H4 ' || r::text); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
