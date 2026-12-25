-- 0170: earlier cycles in other batches (Kodllin), one timeline, the next cycle number, search. Aborts at the end (nothing kept).
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language plpgsql as $$
declare r jsonb; begin set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0;
  reset role; return r; end $$;
create or replace function pg_temp.ses(sess uuid) returns void language sql as $$ select set_config('request.headers', json_build_object('x-person-session', sess)::text, true) $$;
do $$
declare masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; own uuid; s_op uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); t timestamptz := now(); ok int := 0; failed text[] := '{}'; r jsonb; j jsonb; n int; x text;
  m uuid := (select id from machines where code = 'PE04'); k1 uuid; k2 uuid; k3 uuid; late uuid; b1 uuid := gen_random_uuid(); b2 uuid := gen_random_uuid(); c1 uuid := gen_random_uuid(); sd uuid[] := '{}'; bk uuid; ch uuid; mo uuid; rid uuid := gen_random_uuid(); id uuid;
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST history phone') returning devices.id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning people.id into op; insert into people(name, role, home_site_id, is_owner) values ('TEST Own', 'admin', masma, true) returning people.id into own;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, op, dev, t - interval '400 hours', t + interval '1 hour'), (s_own, own, dev, t - interval '400 hours', t + interval '1 hour');
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform pg_temp.ses(s_op);
  for i in 1..3 loop insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('TEST/KH/' || i, '1999975' || lpad(i::text, 3, '0'), masma, 1, 10, 10, 0.30, 'available') returning seeds.id into id; sd := sd || id; end loop;
  -- the run PE04 / AUG07-25 in three Kodllin batches, and one that came later
  insert into batches(id, batch_no, machine_id, site_id, start_type, seed_size, holder_size, total_pieces, status, kodllin_id, kodllin_batch_code, loaded_at) values (gen_random_uuid(), 'PE04/T00901', m, masma, 'batch', 10, 80, 3, 'completed', 990901, 'GBI/T901', t - interval '90 days') returning batches.id into k1;
  insert into batches(id, batch_no, machine_id, site_id, start_type, seed_size, holder_size, total_pieces, status, kodllin_id, loaded_at) values (gen_random_uuid(), 'PE04/T00902', m, masma, 'chocolate', 10, 80, 3, 'completed', 990902, t - interval '60 days') returning batches.id into k2;
  insert into batches(id, batch_no, machine_id, site_id, start_type, seed_size, holder_size, total_pieces, status, kodllin_id, loaded_at) values (gen_random_uuid(), 'PE05/T00903', (select machines.id from machines where code = 'PE05'), masma, 'batch', 10, 80, 30, 'completed', 990903, t - interval '60 days') returning batches.id into k3;
  insert into batches(id, batch_no, machine_id, site_id, start_type, seed_size, holder_size, total_pieces, status, kodllin_id, loaded_at) values (gen_random_uuid(), 'PE04/T00904', m, masma, 'batch', 10, 80, 3, 'growing', 990904, t) returning batches.id into late;
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, end_at, run_hours, avg_batch_height, avg_growth, weight_entering, net_weight, status, kodllin_id) values
    (gen_random_uuid(), k1, m, masma, 1, 'AUG-07-25', 'batch', t - interval '90 days', t, t - interval '83 days', 160, 0.40, 1.50, 70, -5, 'completed', 990911), (gen_random_uuid(), k1, m, masma, 2, 'PE04/AUG07-25', 'chocolate', t - interval '80 days', t, t - interval '73 days', 150, 1.50, 2.40, 110, 40, 'completed', 990912),
    (gen_random_uuid(), k2, m, masma, 3, 'AUG07-25', 'chocolate', t - interval '60 days', t, t - interval '52 days', 170, 2.40, 3.30, 150, 40, 'completed', 990913), (gen_random_uuid(), k3, (select machines.id from machines where code = 'PE05'), masma, 1, 'SEP09-25', 'batch', t - interval '60 days', t, t - interval '55 days', 100, 0.4, 1.0, 50, 0, 'completed', 990914),
    (gen_random_uuid(), late, m, masma, 1, 'AUG07-25', 'batch', t + interval '1 day', t, null, null, null, null, null, null, 'running', 990915);

  -- A1 a new batch takes its history along; its first cycle is cycle 4, although the run name is the old batch's
  update batches set ident_machine_id = m, ident_run = 'AUG07-25' where batches.id = k2;
  r := pg_temp.push('batch.load', s_op, jsonb_build_object('batch_id', b1, 'seed_size', 10, 'holder_size', 80, 'history', jsonb_build_array(k1, k2), 'cells',
    (select jsonb_agg(jsonb_build_object('cell_no', k, 'row', 1, 'col', k, 'piece_type', 'seed', 'piece_id', sd[k])) from generate_series(1, 3) k)), t - interval '30 days');
  insert into molies(moly_no, moly_type_id, site_id, status) values ('TKH-1', (select x.id from moly_types x where x.diameter = 80 and x.deleted_at is null order by x.code limit 1), masma, 'available') returning molies.id into mo;
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status) values (rid, m, masma, (select checklist_templates.id from checklist_templates where name = 'Machine Cleaning' limit 1), t - interval '31 days', t - interval '30 days', 'completed');
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = m;
  j := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', c1, 'batch_id', b1, 'machine_id', m, 'run_no', 'AUG07-25', 'start_at', t - interval '10 hours', 'moly_ids', jsonb_build_array(mo), 'photos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/1.jpg', 'kind', 'plotting'))), t - interval '10 hours');
  if r->>'status' = 'applied' and j->>'status' = 'applied' and (select cycle_no from cycles where cycles.id = c1) = 4 and (floor_batch_json(b1)->>'history_last')::int = 3 then ok := ok + 1; else failed := failed || ('A1 ' || r::text || j::text); end if;
  -- A2 one timeline: 1-3 from Kodllin, 4 live; Kodllin's "weight entering" is the weight after the cycle
  j := batch_timeline(b1); select string_agg(concat_ws(':', z->>'no', z->>'era', z->>'machine', z->>'hours', z->>'h_out', z->>'w_out'), ' ') into x from jsonb_array_elements(j->'cycles') z where z->>'no' <> '4';
  if x = '1:kodllin:PE04:160.00:1.50:70.000 2:kodllin:PE04:150.00:2.40:110.000 3:kodllin:PE04:170.00:3.30:150.000' and jsonb_array_length(j->'links') = 2 and j->'cycles'->3->>'era' = 'live' and (j->'cycles'->3->>'running')::boolean and (j->'cycles'->3->>'hours')::numeric between 9.9 and 10.1 then ok := ok + 1; else failed := failed || ('A2 ' || coalesce(x, 'none') || (j->'cycles'->3)::text); end if;
  -- A3 the old batch says where it went on; a piece carries the whole story
  j := piece_timeline('seed', sd[1]);
  if batch_timeline(k2)->'next'->0->>'batch_id' = b1::text and jsonb_array_length(j->'cycles') = 4 and (select count(*) from jsonb_array_elements(j->'cycles') z where (z->>'avg')::boolean) = 3 and (select (z->>'cell')::int = 1 from jsonb_array_elements(j->'cycles') z where z->>'no' = '4') then ok := ok + 1; else failed := failed || ('A3 ' || coalesce(j::text, 'null')); end if;

  -- B1 suggestions for a batch that starts at cycle 4 with nothing linked: the same run first, never itself
  delete from batch_history_links where batch_id = b1; j := history_search(b1);
  if j->0->>'batch_no' in ('PE04/T00901', 'PE04/T00902') and j->1->>'batch_no' in ('PE04/T00901', 'PE04/T00902') and (j->0->>'same_run')::boolean and (j->0->>'same_machine')::boolean and not exists (select 1 from jsonb_array_elements(j) z where z->>'batch_id' in (b1::text, late::text)) then ok := ok + 1; else failed := failed || ('B1 ' || j::text); end if;
  -- B2 search by any of its names: DB number, Kodllin code, machine + run as written, the Pearl Exim code; nonsense finds nothing
  select count(*) into n from unnest(array['t00901', 'GBI/T901', 'pe04 aug07', 'AUG-07-25']) q where exists (select 1 from jsonb_array_elements(history_search(b1, q)) z where z->>'batch_id' = k1::text);
  if n = 4 and history_search(b1, 'zzz 999') = '[]'::jsonb and history_search(null) = '[]'::jsonb and exists (select 1 from jsonb_array_elements(history_search(null, 'T00902')) z where z->>'batch_id' = k2::text) then ok := ok + 1; else failed := failed || ('B2 ' || n); end if;
  -- C1 link and take off on a running batch; no loop, nothing later, not itself
  r := pg_temp.push('history.link', s_op, jsonb_build_object('batch_id', b1, 'add', jsonb_build_array(k1, k2))); j := pg_temp.push('history.link', s_op, jsonb_build_object('batch_id', b1, 'remove', jsonb_build_array(k1), 'add', jsonb_build_array(k2)));
  if r->'result'->>'added' = '2' and j->'result'->>'removed' = '1' and j->'result'->>'added' = '0' and jsonb_array_length(batch_timeline(b1)->'cycles') = 2
     and pg_temp.push('history.link', s_op, jsonb_build_object('batch_id', k2, 'add', jsonb_build_array(b1)))::text ~ 'HISTORY_LOOP' and pg_temp.push('history.link', s_op, jsonb_build_object('batch_id', b1, 'add', jsonb_build_array(late)))::text ~ 'HISTORY_LATER'
     and pg_temp.push('history.link', s_op, jsonb_build_object('batch_id', b1, 'add', jsonb_build_array(b1)))::text ~ 'HISTORY_LOOP' then ok := ok + 1; else failed := failed || ('C1 ' || r::text || j::text); end if;
  -- C2 a block separated after cycle 1 does not carry cycle 2 of its old batch; its chocolate neither
  insert into chocolates(chocolate_no, barcode, site_id, batch_id, origin_cycle_id, weight, current_weight, status) select 'CH_T901', '1999979001', masma, k1, cycles.id, 70, 70, 'consumed' from cycles where batch_id = k1 and cycle_no = 1 returning chocolates.id into ch;
  insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('TEST/KH/9', '1999975009', masma, 1, 10, 10, 0.4, 'consumed') returning seeds.id into id; insert into batch_cells(batch_id, cell_no, "row", col, piece_type, seed_id) values (k1, 1, 1, 1, 'seed', id);
  insert into blocks(block_no, barcode, site_id, chocolate_id, seed_id, weight, status) values ('TEST/B9', '1999978009', masma, ch, id, 3, 'available') returning blocks.id into bk;
  if jsonb_array_length(piece_timeline('block', bk)->'cycles') = 1 and jsonb_array_length(piece_timeline('chocolate', ch)->'cycles') = 1 and jsonb_array_length(piece_timeline('seed', id)->'cycles') = 2 then ok := ok + 1; else failed := failed || ('C2 ' || coalesce(piece_timeline('block', bk)::text, 'null')); end if;
  -- C4 a cycle from the paper sheet: in the story of the batch and its pieces, it moves the next number, and the live floor does not see it
  insert into sheet_cycles(site_id, batch_id, cycle_no, machine_id, start_at, end_at, run_hours, h_in, h_out, w_out, person_id) values (masma, late, 7, m, t - interval '9 days', t - interval '4 days', 111, 5, 6, 200, op);
  j := batch_timeline(late)->'cycles'; r := floor_batch_json(late);
  if (select count(*) from jsonb_array_elements(j) z where z->>'era' = 'sheet' and z->>'no' = '7' and z->>'hours' = '111.00' and z->>'by' = 'TEST Op') = 1 and r->>'history_last' = '7' and r->>'cycles_done' = '0' and r->'last_cycle' = 'null'::jsonb then ok := ok + 1; else failed := failed || ('C4 ' || j::text || r::text); end if;
  -- C3 the owner only looks at the floor, but the record of the past is theirs too (0171)
  perform pg_temp.ses(s_own); r := pg_temp.push('history.link', s_own, jsonb_build_object('batch_id', b1, 'add', jsonb_build_array(k1)));
  if r->>'status' = 'applied' and batch_timeline(b1) ? 'cycles' then ok := ok + 1; else failed := failed || ('C3 ' || r::text); end if;
  raise exception 'TESTS % passed, % failed: %', ok, cardinality(failed), array_to_string(failed, ' | ');
end $$;
