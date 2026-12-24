-- 0171: cycles from the paper sheet and the migration workbench. Aborts at the end (nothing kept).
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language plpgsql as $$
declare r jsonb; begin set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0;
  reset role; return r; end $$;
create or replace function pg_temp.ses(sess uuid) returns void language sql as $$ select set_config('request.headers', json_build_object('x-person-session', sess)::text, true) $$;
do $$
declare masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; own uuid; ad uuid; s_op uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_ad uuid := gen_random_uuid(); t timestamptz := date_trunc('minute', now()); ok int := 0; failed text[] := '{}'; r jsonb; j jsonb; x text; n int;
  m uuid := (select id from machines where code = 'PE04'); k1 uuid := gen_random_uuid(); k2 uuid := gen_random_uuid(); a uuid := gen_random_uuid(); live uuid := gen_random_uuid();
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST bench phone') returning devices.id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning people.id into op; insert into people(name, role, home_site_id, is_owner) values ('TEST Own', 'admin', masma, true) returning people.id into own; insert into people(name, role, home_site_id) values ('TEST Adm', 'admin', masma) returning people.id into ad;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, op, dev, t, t + interval '1 hour'), (s_own, own, dev, t, t + interval '1 hour'), (s_ad, ad, dev, t, t + interval '1 hour');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform pg_temp.ses(s_ad);
  -- a live batch that begins at cycle 5; cycles 1-2 are in Kodllin, 3 and 4 only on the sheet; an old finished batch nobody needs
  insert into batches(id, batch_no, machine_id, site_id, start_type, seed_size, holder_size, total_pieces, status, kodllin_id, loaded_at) values (k1, 'PE04/T00911', m, masma, 'batch', 10, 80, 3, 'completed', 990911, t - interval '90 days'), (k2, 'PE04/T00912', m, masma, 'batch', 10, 80, 9, 'completed', 990912, t - interval '300 days');
  insert into batches(id, batch_no, machine_id, site_id, start_type, seed_size, holder_size, total_pieces, status, loaded_at, ident_machine_id, ident_run) values (live, 'P9911', m, masma, 'batch', 10, 80, 3, 'growing', t - interval '6 days', m, 'AUG07-25');
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, end_at, run_hours, avg_growth, status, kodllin_id) values (gen_random_uuid(), k1, m, masma, 1, 'AUG-07-25', 'batch', t - interval '90 days', t, t - interval '83 days', 160, 1.5, 'completed', 990921), (gen_random_uuid(), k1, m, masma, 2, 'AUG07-25', 'chocolate', t - interval '80 days', t, t - interval '73 days', 150, 2.4, 'completed', 990922),
    (gen_random_uuid(), k2, m, masma, 1, 'JAN03-25', 'batch', t - interval '300 days', t, t - interval '290 days', 100, 1, 'completed', 990923);
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, status) values (gen_random_uuid(), live, m, masma, 5, 'PE04/AUG07-25', 'chocolate', t - interval '6 days', t, 'running');
  create or replace function pg_temp.row(b uuid) returns jsonb language sql as 'select z from jsonb_array_elements(history_workbench()) z where z->>''batch_id'' = $1::text';

  -- A1 the workbench: needs 1-4, offers the Kodllin batch of the same machine and run; the old one is archived
  r := pg_temp.row(live);
  if r->>'tab' = 'todo' and r->>'missing' = '[1, 2, 3, 4]' and (r->>'late')::boolean and jsonb_array_length(r->'match') = 1 and r->'match'->0->>'batch_no' = 'PE04/T00911' and pg_temp.row(k2)->>'tab' = 'archived' and pg_temp.row(k1)->>'tab' = 'archived' then ok := ok + 1; else failed := failed || ('A1 ' || coalesce(r::text, 'none')); end if;
  -- A2 the owner links it: 3 and 4 are left
  perform pg_temp.ses(s_own); j := pg_temp.push('history.link', s_own, jsonb_build_object('batch_id', live, 'add', jsonb_build_array(k1), 'signed_by', own)); r := pg_temp.row(live);
  if j->>'status' = 'applied' and r->>'missing' = '[3, 4]' and r->'match' = 'null'::jsonb and r->'links'->0->>'hi' = '2' and pg_temp.row(k1)->>'tab' = 'linked' and pg_temp.row(k1)->'next'->0->>'batch_no' = 'P9911' then ok := ok + 1; else failed := failed || ('A2 ' || j::text || r::text); end if;
  -- B1 what does not fit is refused in words: taken number, wrong order, hours that cannot be, the future; nothing of a refused save stays
  select string_agg(coalesce(substring(pg_temp.push('history.sheet', s_own, jsonb_build_object('batch_id', live, 'signed_by', own, 'cycles', c))->>'error' from '^[A-Z_]+'), 'APPLIED'), ' ' order by o) into x from (values
    (1, jsonb_build_array(jsonb_build_object('no', 2, 'start_at', t - interval '60 days'))), (2, jsonb_build_array(jsonb_build_object('no', 3, 'start_at', t - interval '60 days', 'end_at', t - interval '52 days'), jsonb_build_object('no', 4, 'start_at', t - interval '70 days'))),
    (3, jsonb_build_array(jsonb_build_object('no', 3, 'start_at', t - interval '60 days', 'end_at', t - interval '59 days', 'hours', 30))), (4, jsonb_build_array(jsonb_build_object('no', 3, 'start_at', t + interval '2 days'))), (5, jsonb_build_array(jsonb_build_object('no', 3)))) v(o, c);
  select count(*) into n from sheet_cycles where batch_id = live;
  if x = 'SHEET_NO_TAKEN SHEET_ORDER SHEET_HOURS SHEET_FUTURE SHEET_START' and n = 0 then ok := ok + 1; else failed := failed || ('B1 ' || x || ' ' || n); end if;
  -- B2 two cycles in one save, no SOP asked: the batch is complete; its next cycle is still 6
  j := pg_temp.push('history.sheet', s_own, jsonb_build_object('batch_id', live, 'signed_by', own, 'cycles', jsonb_build_array(jsonb_build_object('no', 3, 'machine_id', m, 'run_no', 'AUG07-25', 'start_at', t - interval '60 days', 'end_at', t - interval '52 days', 'hours', 180, 'h_in', 2.4, 'h_out', 3.3, 'w_out', 150, 'photos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/sheet.jpg'))), jsonb_build_object('no', 4, 'start_at', t - interval '40 days'))));
  r := pg_temp.row(live); select string_agg(concat_ws(':', c->>'no', c->>'era'), ' ' order by (c->>'no')::int) into x from jsonb_array_elements(batch_timeline(live)->'cycles') c;
  if j->'result'->>'saved' = '2' and r->>'tab' = 'linked' and r->>'missing' = '[]' and r->>'sheet' = '[3, 4]' and x = '1:kodllin 2:kodllin 3:sheet 4:sheet 5:live' and (select c->'photos'->>0 from jsonb_array_elements(batch_timeline(live)->'cycles') c where c->>'no' = '3') = 'x/sheet.jpg'
     and (select count(*) from cycles where batch_id = live) = 1 and floor_batch_json(live)->>'cycles_done' = '0' then ok := ok + 1; else failed := failed || ('B2 ' || j::text || coalesce(x, '') || r::text); end if;
  -- B3 correct one, take one off (an Admin)
  perform pg_temp.ses(s_ad); j := pg_temp.push('history.sheet', s_ad, jsonb_build_object('batch_id', live, 'signed_by', ad, 'cycles', jsonb_build_array(jsonb_build_object('no', 3, 'start_at', t - interval '61 days', 'hours', 175)), 'remove', jsonb_build_array(4))); r := pg_temp.row(live);
  if j->'result'->>'removed' = '1' and r->>'missing' = '[4]' and r->>'tab' = 'todo' and (select run_hours from sheet_cycles where batch_id = live and deleted_at is null) = 175 then ok := ok + 1; else failed := failed || ('B3 ' || j::text || r::text); end if;
  -- C1 the floor cannot type history in, not even with an operator's PIN on an Admin's phone
  j := pg_temp.push('history.sheet', s_ad, jsonb_build_object('batch_id', live, 'signed_by', op, 'cycles', jsonb_build_array(jsonb_build_object('no', 4, 'start_at', t - interval '40 days')))); perform pg_temp.ses(s_op); r := pg_temp.push('history.sheet', s_op, jsonb_build_object('batch_id', live, 'signed_by', op, 'cycles', '[]'::jsonb));
  if j::text ~ 'ADMIN_ONLY' and r::text ~ 'NOT_ALLOWED' then ok := ok + 1; else failed := failed || ('C1 ' || j::text || r::text); end if;
  -- C2 the owner still does no floor work
  perform pg_temp.ses(s_own); j := pg_temp.push('batch.pieces', s_own, jsonb_build_object('batch_id', live, 'op', 'hold')); if j::text ~ 'OWNER_READ_ONLY' then ok := ok + 1; else failed := failed || ('C2 ' || j::text); end if;
  raise exception 'TESTS % passed, % failed: %', ok, cardinality(failed), array_to_string(failed, ' | ');
end $$;
