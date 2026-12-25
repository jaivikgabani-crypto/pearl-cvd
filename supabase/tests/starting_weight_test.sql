-- 0160: the operator's Total Starting Weight: batch.load with every piece weighed, cycle.start stores weight_entering, cycle.end keeps it,
-- batch_weight_now before cycle 1, and older phones that send neither. Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language sql as $$
  select sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0 $$;
create or replace function pg_temp.ph() returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/1.jpg')) $$;
-- make a batch of these seeds (x = extra payload)
create or replace function pg_temp.load(sess uuid, bat uuid, sd uuid[], x jsonb default '{}') returns jsonb language sql as $$
  select pg_temp.push('batch.load', sess, jsonb_build_object('batch_id', bat, 'seed_size', 10, 'holder_size', 80, 'cells',
    (select jsonb_agg(jsonb_build_object('cell_no', n, 'row', 4, 'col', 2 + n, 'piece_type', 'seed', 'piece_id', s, 'start_weight', 9)) from unnest(sd) with ordinality q(s, n))) || x, now() - interval '101 hours') $$;
create or replace function pg_temp.start(sess uuid, m uuid, bat uuid, cyc uuid, h int, x jsonb default '{}') returns jsonb language sql as $$
  select pg_temp.push('cycle.start', sess, jsonb_build_object('cycle_id', cyc, 'machine_id', m, 'batch_id', bat, 'start_at', now() - h * interval '1 hour', 'photos', pg_temp.ph()) || x, now() - h * interval '1 hour') $$;
-- out = the weight that came out; pieces or one chocolate
create or replace function pg_temp.fin(sess uuid, cyc uuid, h int, res text, w numeric, n int) returns jsonb language sql as $$
  select pg_temp.push('cycle.end', sess, jsonb_build_object('cycle_id', cyc, 'end_at', now() - h * interval '1 hour', 'reason_id', (select id from closure_reasons where active order by name limit 1),
    'result', res, 'free_machine', true, 'photos', pg_temp.ph(), 'heights', (select jsonb_agg(jsonb_build_object('cell_no', g, 'final', 0.9)) from generate_series(1, n) g))
    || case when res = 'pieces' then jsonb_build_object('pieces_weight', w) else jsonb_build_object('chocolate', jsonb_build_object('weight', w, 'height', 0.9)) end, now() - h * interval '1 hour') $$;
create or replace function pg_temp.snap_in(m uuid) returns numeric language sql as $$
  select (x #>> '{cycle,weight_entering}')::numeric from jsonb_array_elements(floor_snapshot()->'machines') x where x->>'id' = m::text $$;
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; s uuid := gen_random_uuid(); m uuid := (select id from machines where code = 'PE07'); rid uuid := gen_random_uuid();
  sd uuid[] := '{}'; x uuid; i int; r jsonb; r2 jsonb; b uuid[]; cy uuid[]; c cycles; passed int := 0; failed text[] := '{}';
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  select array_agg(gen_random_uuid()), array_agg(gen_random_uuid()) into b, cy from generate_series(1, 9);
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST weight phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s, op, dev, now() - interval '400 hours', now() + interval '1 hour');
  for i in 1..20 loop   -- 1.0 ct each; 19 and 20 were weighed together at the laser: no ct of their own
    insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status)
    values ('TEST/W/' || i, '1999977' || lpad(i::text, 3, '0'), masma, case when i < 19 then 1.0 end, 10, 10, 0.4, 'available') returning id into x; sd := sd || x; end loop;
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status)
  values (rid, m, masma, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed');
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = m;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- T1 every piece weighed (3 × 1.0): the typed total is kept, the pieces keep their own ct
  r := pg_temp.load(s, b[1], sd[1:3], '{"total_weight": 3.2}');
  if r->>'status' = 'applied' and (select total_weight from batches where id = b[1]) = 3.2
     and (select array_agg(start_weight) from batch_cells where batch_id = b[1]) = array[1.0, 1.0, 1.0]::numeric[] and (select sum(weight) from seeds where id = any(sd[1:3])) = 3.0
    then passed := passed + 1; else failed := failed || ('T1 ' || r::text); end if;
  -- T2 before cycle 1 the batch weighs the typed total, in the function and on the floor
  reset role; if batch_weight_now(b[1]) = 3.2 then passed := passed + 1; else failed := failed || ('T2a ' || coalesce(batch_weight_now(b[1])::text, 'null')); end if; set local role authenticated;
  if exists (select 1 from jsonb_array_elements(floor_snapshot()->'batches') q where q->>'id' = b[1]::text and (q->>'weight_now')::numeric = 3.2) then passed := passed + 1; else failed := failed || 'T2b floor weight_now'::text; end if;
  -- T3 an older phone sends no total: the sum of the pieces as before; 0 and less are not a weight
  r := pg_temp.load(s, b[2], sd[4:6]); r2 := pg_temp.load(s, b[3], sd[7:8], '{"total_weight": 0}');
  if (select total_weight from batches where id = b[2]) = 3.0 and (select total_weight from batches where id = b[3]) = 2.0 then passed := passed + 1; else failed := failed || ('T3 ' || r::text || r2::text); end if;
  reset role; if batch_weight_now(b[2]) = 3.0 then passed := passed + 1; else failed := failed || 'T3b'::text; end if; set local role authenticated;
  -- T4 pieces without a ct of their own: the typed total as since 0157; nothing known and nothing typed = no weight, not 0
  r := pg_temp.load(s, b[4], sd[18:19], '{"total_weight": 2.6}'); r2 := pg_temp.load(s, b[5], sd[20:20]);
  reset role; if batch_weight_now(b[4]) = 2.6 and batch_weight_now(b[5]) is null then passed := passed + 1; else failed := failed || ('T4 ' || r::text || r2::text); end if;
  -- T5 a piece held before cycle 1 (polish) leaves with its own ct
  update batch_cells set held_at_cycle = 1 where batch_id = b[3] and cell_no = 2;
  if batch_weight_now(b[3]) = 1.0 then passed := passed + 1; else failed := failed || ('T5 ' || coalesce(batch_weight_now(b[3])::text, 'null')); end if; set local role authenticated;

  -- T6 cycle 1 from an older phone (no start_weight): nothing stored at the start, the floor shows the typed batch total, the end works out from it
  r := pg_temp.start(s, m, b[1], cy[1], 100); select * into c from cycles where id = cy[1];
  if r->>'status' = 'applied' and c.weight_entering is null and pg_temp.snap_in(m) = 3.2 then passed := passed + 1; else failed := failed || ('T6a ' || r::text || coalesce(pg_temp.snap_in(m)::text, 'null')); end if;
  r := pg_temp.fin(s, cy[1], 90, 'chocolate', 5.0, 3); select * into c from cycles where id = cy[1];
  if r->>'status' = 'applied' and c.weight_entering = 3.2 and c.net_weight = 1.8 then passed := passed + 1; else failed := failed || ('T6b ' || r::text || coalesce(c.weight_entering::text, 'null')); end if;

  -- T7 cycle 2 (chocolate 5.0 ct) with start_weight: stored at the start, shown on the floor, a retry of the same start changes nothing
  reset role; update machine_state set state = 'available', checklist_run_id = rid where machine_id = m; set local role authenticated;
  r := pg_temp.start(s, m, b[1], cy[2], 80, '{"start_weight": 4.85}'); r2 := pg_temp.start(s, m, b[1], cy[2], 80, '{"start_weight": 9.99}');
  if r->>'status' = 'applied' and (select weight_entering from cycles where id = cy[2]) = 4.85 and pg_temp.snap_in(m) = 4.85 then passed := passed + 1; else failed := failed || ('T7 ' || r::text || r2::text); end if;
  -- T8 the end keeps it (the chocolate's own 5.0 ct is not written over it); net weight and the result sheet use it; the growth rate is from heights only
  r := pg_temp.fin(s, cy[2], 70, 'pieces', 6.0, 3); select * into c from cycles where id = cy[2];
  if r->>'status' = 'applied' and c.weight_entering = 4.85 and c.net_weight = 1.15 and c.avg_growth_rate = 0 then passed := passed + 1; else failed := failed || ('T8a ' || r::text || to_jsonb(c)::text); end if;
  reset role; update people set role = 'admin' where id = op; set local role authenticated;
  perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
  r := batch_result((select batch_no from batches where id = b[1]));
  if (r #>> '{cycles,0,initial_wt}')::numeric = 3.2 and (r #>> '{cycles,1,initial_wt}')::numeric = 4.85 then passed := passed + 1; else failed := failed || ('T8b ' || coalesce(r #>> '{cycles,0,initial_wt}', 'null') || ' / ' || coalesce(r #>> '{cycles,1,initial_wt}', 'null')); end if;
  reset role; update people set role = 'operator' where id = op;
  -- T9 cycle 3 of separate pieces, older phone: last cycle's weight as before
  update machine_state set state = 'available', checklist_run_id = rid where machine_id = m; set local role authenticated;
  r := pg_temp.start(s, m, b[1], cy[3], 60, '{"start_weight": null}'); r2 := pg_temp.fin(s, cy[3], 50, 'chocolate', 8.0, 3); select * into c from cycles where id = cy[3];
  if r2->>'status' = 'applied' and c.weight_entering = 6.0 and c.net_weight = 2.0 then passed := passed + 1; else failed := failed || ('T9 ' || r::text || r2::text || coalesce(c.weight_entering::text, 'null')); end if;

  -- T10 cycle 1 of an older phone's batch, start_weight typed: kept to the end; the pieces' own ct untouched
  reset role; update machine_state set state = 'available', checklist_run_id = rid where machine_id = m; set local role authenticated;
  r := pg_temp.start(s, m, b[2], cy[4], 40, '{"start_weight": 3.4567}'); r2 := pg_temp.fin(s, cy[4], 30, 'chocolate', 5.0, 3); select * into c from cycles where id = cy[4];
  if r2->>'status' = 'applied' and c.weight_entering = 3.457 and c.net_weight = 1.543 and (select sum(start_weight) from batch_cells where batch_id = b[2]) = 3.0 then passed := passed + 1; else failed := failed || ('T10 ' || r::text || r2::text); end if;
  -- T11 older phone for both, cycle 1 and a chocolate cycle; 0 at the start is not a weight
  reset role; update machine_state set state = 'available', checklist_run_id = rid where machine_id = m; set local role authenticated;
  r := pg_temp.start(s, m, b[2], cy[5], 20, '{"start_weight": 0}'); r2 := pg_temp.fin(s, cy[5], 10, 'chocolate', 7.0, 3); select * into c from cycles where id = cy[5];
  if r2->>'status' = 'applied' and c.weight_entering = 5.0 and c.net_weight = 2.0 then passed := passed + 1; else failed := failed || ('T11 ' || r::text || r2::text || coalesce(c.weight_entering::text, 'null')); end if;

  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;
