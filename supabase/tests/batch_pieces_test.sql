-- 0166: hold / put back / add / swap a piece belongs to the batch and works only while it waits for its next cycle. Aborts at the end (nothing kept).
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language plpgsql as $$
declare r jsonb; begin set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0;
  reset role; return r; end $$;
create or replace function pg_temp.ses(sess uuid) returns void language sql as $$ select set_config('request.headers', json_build_object('x-person-session', sess)::text, true) $$;
do $$
declare masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; own uuid; adm uuid; s_op uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid();
  m1 uuid := (select id from machines where code = 'PE04'); rid uuid := gen_random_uuid(); b1 uuid := gen_random_uuid(); c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); c3 uuid := gen_random_uuid(); mo uuid; sd uuid[] := '{}'; bk uuid[]; x uuid; cl uuid; i int; v int; w numeric;
  r jsonb; r2 jsonb; h jsonb; j jsonb; no1 text; rs uuid := (select id from closure_reasons where active order by name limit 1); ph jsonb := jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/1.jpg')); passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST pieces phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into people(name, role, home_site_id) values ('TEST Adm', 'admin', masma) returning id into adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Own', 'admin', masma, true) returning id into own;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, op, dev, now() - interval '400 hours', now() + interval '1 hour'), (s_own, own, dev, now() - interval '400 hours', now() + interval '1 hour'), (s_adm, adm, dev, now() - interval '400 hours', now() + interval '1 hour');
  for i in 1..9 loop insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('TEST/BP/' || i, '1999965' || lpad(i::text, 3, '0'), masma, 1.0, 10, 10, 0.30, 'available') returning id into x; sd := sd || x; end loop;
  insert into molies(moly_no, moly_type_id, site_id, status) values ('TBP-1', (select x.id from moly_types x where x.diameter = 80 and x.deleted_at is null order by x.code limit 1), masma, 'available') returning id into mo;
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status) values (rid, m1, masma, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed');
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = m1;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true); perform pg_temp.ses(s_op);
  r := pg_temp.push('batch.load', s_op, jsonb_build_object('batch_id', b1, 'seed_size', 10, 'holder_size', 80, 'layout', '{"rows":[3,3],"size":10}'::jsonb, 'moly_ids', jsonb_build_array(mo), 'cells',
    (select jsonb_agg(jsonb_build_object('cell_no', k, 'row', 1 + (k - 1) / 3, 'col', 1 + (k - 1) % 3, 'x', ((k - 1) % 3 - 1) * 10.5, 'y', ((k - 1) / 3 - 0.5) * 10.5, 'piece_type', 'seed', 'piece_id', sd[k])) from generate_series(1, 6) k)), now() - interval '101 hours');
  if r->>'status' <> 'applied' then raise exception 'setup: %', r; end if;
  v := (select layout_version from batches where id = b1);

  -- A1 before cycle 1: swap sends the old piece straight back to stock and the new one takes its place; weight and count follow
  cl := (select id from batch_cells where batch_id = b1 and seed_id = sd[2]);
  r := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'swap', 'batch_id', b1, 'cell_id', cl, 'piece_type', 'seed', 'piece_id', sd[7], 'layout_version', v));
  j := floor_batch_json(b1);
  if r->>'status' = 'applied' and (select status from seeds where id = sd[2]) = 'available' and (select status from seeds where id = sd[7]) = 'in_batch' and (j->>'total_pieces')::int = 6 and (j->>'weight_now')::numeric = 6
     and (select ("row", col, cell_no) = (1, 2, 2) from batch_cells where batch_id = b1 and seed_id = sd[7]) then passed := passed + 1; else failed := failed || ('A1 ' || r::text || (j->>'weight_now')); end if;
  -- A2 the same piece comes back in the same place: one row per piece, the weight is not counted twice
  cl := (select id from batch_cells where batch_id = b1 and seed_id = sd[7]); v := (select layout_version from batches where id = b1);
  r := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'swap', 'batch_id', b1, 'cell_id', cl, 'piece_type', 'seed', 'piece_id', sd[2], 'layout_version', v)); j := floor_batch_json(b1);
  if r->>'status' = 'applied' and (select count(*) from batch_cells where batch_id = b1 and seed_id = sd[2]) = 1 and (j->>'weight_now')::numeric = 6 and jsonb_array_length(j->'cells') = 6 then passed := passed + 1; else failed := failed || ('A2 ' || r::text || (j->>'weight_now')); end if;
  -- A3 hold needs OK or REJECT; a held piece leaves the count and the weight; put back restores both
  cl := (select id from batch_cells where batch_id = b1 and seed_id = sd[3]);
  r := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'hold', 'batch_id', b1, 'cell_id', cl, 'reason', 'Defect'));
  r2 := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'hold', 'batch_id', b1, 'cell_id', cl, 'reason', 'REJECT · Defect')); j := floor_batch_json(b1);
  if r->>'error' like 'HOLD_REASON_REQUIRED%' and r2->>'status' = 'applied' and (j->>'total_pieces')::int = 5 and (j->>'weight_now')::numeric = 5 and (select hold_decision from batch_cells where id = cl) = 'REJECT' then passed := passed + 1; else failed := failed || ('A3 ' || r::text || r2::text || (j->>'weight_now')); end if;
  r := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'unhold', 'batch_id', b1, 'cell_id', cl)); j := floor_batch_json(b1);
  if r->>'status' = 'applied' and (j->>'total_pieces')::int = 6 and (j->>'weight_now')::numeric = 6 and (select status from seeds where id = sd[3]) = 'in_batch' then passed := passed + 1; else failed := failed || ('A4 ' || r::text); end if;
  -- A5 add: a taken place, a place outside the rows, a piece already used and old piece numbers are refused
  v := (select layout_version from batches where id = b1);
  r := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'add', 'batch_id', b1, 'row', 1, 'col', 1, 'x', 0, 'y', 0, 'piece_type', 'seed', 'piece_id', sd[8], 'layout_version', v));
  r2 := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'add', 'batch_id', b1, 'row', 3, 'col', 1, 'x', 0, 'y', 0, 'piece_type', 'seed', 'piece_id', sd[8], 'layout_version', v));
  h := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'swap', 'batch_id', b1, 'cell_id', cl, 'piece_type', 'seed', 'piece_id', sd[1], 'layout_version', v));
  j := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'swap', 'batch_id', b1, 'cell_id', cl, 'piece_type', 'seed', 'piece_id', sd[8], 'layout_version', v + 1));
  if r->>'error' like 'SPOT_TAKEN%' and r2->>'error' like 'CELL_OUTSIDE_GRID%' and h->>'error' like 'PIECE_NOT_AVAILABLE%' and j->>'error' like 'LAYOUT_CHANGED%' and (select status from seeds where id = sd[3]) = 'in_batch' then passed := passed + 1; else failed := failed || ('A5 ' || r::text || r2::text || h::text || j::text); end if;
  -- A6 hold a piece and put another on its place
  r := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'hold', 'batch_id', b1, 'cell_id', cl, 'reason', 'OK · Height not suited'));
  r2 := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'add', 'batch_id', b1, 'row', 1, 'col', 3, 'x', 10.5, 'y', -5.25, 'piece_type', 'seed', 'piece_id', sd[8], 'layout_version', (select layout_version from batches where id = b1))); j := floor_batch_json(b1);
  if r2->>'status' = 'applied' and (j->>'total_pieces')::int = 6 and (j->>'weight_now')::numeric = 6 and (select cell_no from batch_cells where batch_id = b1 and seed_id = sd[8]) = 3 then passed := passed + 1; else failed := failed || ('A6 ' || r2::text || j::text); end if;
  r := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'unhold', 'batch_id', b1, 'cell_id', cl));
  if r->>'error' like 'PLACE_GONE%' then passed := passed + 1; else failed := failed || ('A7 ' || r::text); end if;
  -- P1 the owner only looks; a phone cannot call the function itself
  perform pg_temp.ses(s_own); r := pg_temp.push('batch.pieces', s_own, jsonb_build_object('op', 'hold', 'batch_id', b1, 'cell_id', (select id from batch_cells where batch_id = b1 and seed_id = sd[1]), 'reason', 'OK · x')); perform pg_temp.ses(s_op);
  if r->>'error' like 'OWNER_READ_ONLY%' and not has_function_privilege('authenticated', 'batch_pieces(jsonb, timestamptz)', 'execute') and has_function_privilege('authenticated', 'polish_returns(integer)', 'execute') and not has_function_privilege('anon', 'polish_returns(integer)', 'execute') then passed := passed + 1; else failed := failed || ('P1 ' || r::text); end if;

  -- G1 while it grows nothing moves
  r := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', c1, 'machine_id', m1, 'batch_id', b1, 'start_at', now() - interval '100 hours', 'photos', ph, 'moly_ids', jsonb_build_array(mo)), now() - interval '100 hours');
  r2 := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'hold', 'batch_id', b1, 'cell_id', (select id from batch_cells where batch_id = b1 and seed_id = sd[1]), 'reason', 'OK · x'));
  if r->>'status' = 'applied' and r2->>'error' like 'BATCH_IS_GROWING%' then passed := passed + 1; else failed := failed || ('G1 ' || r::text || r2::text); end if;
  r := pg_temp.push('cycle.end', s_op, jsonb_build_object('cycle_id', c1, 'machine_id', m1, 'end_at', now() - interval '60 hours', 'reason_id', rs, 'result', 'pieces', 'free_machine', true, 'layout_version', (select layout_version from batches where id = b1), 'photos', ph,
     'heights', (select jsonb_agg(jsonb_build_object('cell_no', cell_no, 'final', 2.0, 'weight', 1.5)) from batch_cells where batch_id = b1 and held_at_cycle is null)), now() - interval '60 hours');
  if r->>'status' <> 'applied' then raise exception 'end: %', r; end if;
  update machine_state set state = 'available', checklist_run_id = rid where machine_id = m1; no1 := (select batch_no from batches where id = b1);
  -- G2 after a cycle a swapped piece goes to the hold box (never silently to stock); the new one keeps its own height, the others their final height
  cl := (select id from batch_cells where batch_id = b1 and "row" = 2 and col = 1 and held_at_cycle is null); v := (select layout_version from batches where id = b1);
  r := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'swap', 'batch_id', b1, 'cell_id', cl, 'piece_type', 'seed', 'piece_id', sd[9], 'layout_version', v));
  r2 := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'swap', 'batch_id', b1, 'cell_id', cl, 'piece_type', 'seed', 'piece_id', sd[9], 'layout_version', v, 'reason', 'REJECT · Crack'));
  j := floor_batch_json(b1);
  if r->>'error' like 'HOLD_REASON_REQUIRED%' and r2->>'status' = 'applied' and (select held_at_cycle from batch_cells where id = cl) = 2 and (select released_at from batch_cells where id = cl) is null and j->'changed' = '{"held": 1, "added": 1}'::jsonb
     and (select count(*) from jsonb_each_text(j->'now_heights') e where e.value::numeric = 2) = 5 and not (j->'now_heights' ? (select cell_no::text from batch_cells where batch_id = b1 and seed_id = sd[9])) then passed := passed + 1; else failed := failed || ('G2 ' || r::text || r2::text || (j->'changed')::text || (j->'now_heights')::text); end if;
  -- G3 the next cycle takes the pieces as they are now, with a new batch number (0131 rule), and the held piece stays in the hold box
  r := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', c2, 'machine_id', m1, 'batch_id', b1, 'start_at', now() - interval '50 hours', 'photos', ph), now() - interval '50 hours');
  if r->>'status' = 'applied' and (select count(*) from cycle_cell_heights where cycle_id = c2) = 6 and (select h2.start_height from cycle_cell_heights h2 join batch_cells bc on bc.id = h2.cell_id where h2.cycle_id = c2 and bc.seed_id = sd[9]) = 0.30
     and (select batch_no from batches where id = b1) <> no1 then passed := passed + 1; else failed := failed || ('G3 ' || r::text); end if;
  -- G4 a joined chocolate: no piece can be held, added or swapped
  r := pg_temp.push('cycle.end', s_op, jsonb_build_object('cycle_id', c2, 'machine_id', m1, 'end_at', now() - interval '30 hours', 'reason_id', rs, 'result', 'chocolate', 'free_machine', true, 'layout_version', (select layout_version from batches where id = b1), 'photos', ph, 'chocolate', '{"weight": 12, "height": 3, "length": 40, "width": 40}'::jsonb,
     'heights', (select jsonb_agg(jsonb_build_object('cell_no', cell_no, 'final', 3.0)) from batch_cells where batch_id = b1 and held_at_cycle is null)), now() - interval '30 hours');
  r2 := pg_temp.push('batch.pieces', s_op, jsonb_build_object('op', 'hold', 'batch_id', b1, 'cell_id', (select id from batch_cells where batch_id = b1 and held_at_cycle is null limit 1), 'reason', 'OK · x'));
  if r->>'status' = 'applied' and r2->>'error' like 'HOLD_NEEDS_SEPARATE_PIECES%' then passed := passed + 1; else failed := failed || ('G4 ' || r::text || r2::text); end if;
  -- D1 the batch page knows each piece's id, place and hold
  j := batch_detail(b1);
  if (select count(*) from jsonb_array_elements(j->'pieces') e where e ? 'cell_id' and e ? 'piece_id' and e ? 'x') = jsonb_array_length(j->'pieces') and exists (select 1 from jsonb_array_elements(j->'pieces') e where e->>'hold_reason' = 'REJECT · Crack' and (e->>'held')::boolean) then passed := passed + 1; else failed := failed || ('D1 ' || (j->'pieces')::text); end if;
  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
