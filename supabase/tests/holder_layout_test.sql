-- 0153: the holder layout: real rows (4-6-6-6-6-4), numbers left → right / top → bottom, defects by piece, forms with old numbers, "not there",
-- correct layout, hold + re-pack at Start cycle. Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language sql as $$
  select sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0 $$;
-- rows of `size` mm seeds, each row centred on the holder, half-cell offsets included
create or replace function pg_temp.spots(counts int[], pitch numeric) returns table (row_ int, col_ int, x numeric, y numeric, k int) language sql as $$
  select r, c, (c - (counts[r] + 1) / 2.0) * pitch, (r - (cardinality(counts) + 1) / 2.0) * pitch, row_number() over (order by r, c)::int
    from generate_series(1, cardinality(counts)) r, generate_series(1, counts[r]) c $$;
create or replace function pg_temp.ordered(b uuid) returns boolean language sql as $$
  select coalesce(bool_and(cell_no = n), false) from (select cell_no, row_number() over (order by "row", col) n from batch_cells where batch_id = b and held_at_cycle is null) q $$;
-- numbers still run left → right, top → bottom; a held piece leaves a gap
create or replace function pg_temp.kept(b uuid) returns boolean language sql as $$
  select coalesce(bool_and(n > coalesce(prev, 0)), false) from (select cell_no n, lag(cell_no) over (order by "row", col) prev from batch_cells where batch_id = b and held_at_cycle is null) q $$;
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; sup uuid; adm uuid; own uuid;
  s_op uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid();
  sd uuid[] := '{}'; x uuid; i int; r jsonb; r2 jsonb; m1 uuid := (select id from machines where code = 'PE07'); bat uuid := gen_random_uuid(); cyc uuid := gen_random_uuid(); cyc2 uuid := gen_random_uuid();
  rid uuid := gen_random_uuid(); rep uuid := gen_random_uuid(); rep2 uuid := gen_random_uuid(); passed int := 0; failed text[] := '{}'; ph jsonb; bc batch_cells; bc2 batch_cells; snap jsonb; v int; before jsonb; after_ jsonb;
  rs uuid := (select id from closure_reasons where active order by name limit 1); hs jsonb;
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST layout phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into people(name, role, home_site_id) values ('TEST Sup', 'supervisor', masma) returning id into sup;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into own;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) select s, p, dev, now() - interval '400 hours', now() + interval '1 hour'
    from (values (s_op, op), (s_sup, sup), (s_adm, adm), (s_own, own)) v(s, p);
  for i in 1..34 loop
    insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('TEST/L/' || i, '1999988' || lpad(i::text, 3, '0'), masma, 1.0, 10, 10, 0.30 + i * 0.01, 'available') returning id into x; sd := sd || x; end loop;
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status)
  values (rid, m1, masma, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed');
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = m1;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ph := jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/1.jpg'));

  -- T1 rows 4-6-6-6-6-4 with half-cell offsets, sent with the numbers in the WRONG order: the server counts them left → right, top → bottom
  r := pg_temp.push('batch.load', s_op, jsonb_build_object('batch_id', bat, 'seed_size', 10, 'holder_size', 80, 'layout', '{"rows":[4,6,6,6,6,4],"size":10}'::jsonb, 'cells',
    (select jsonb_agg(jsonb_build_object('cell_no', 33 - k, 'row', row_, 'col', col_, 'x', s.x, 'y', s.y, 'piece_type', 'seed', 'piece_id', sd[k])) from pg_temp.spots(array[4,6,6,6,6,4], 10.5) s)), now() - interval '101 hours');
  if r->>'status' = 'applied' and pg_temp.ordered(bat) and (select count(*) from batch_cells where batch_id = bat) = 32
     and (select seed_id from batch_cells where batch_id = bat and cell_no = 5) = sd[5] and (select x_mm from batch_cells where batch_id = bat and cell_no = 1) = -15.75
     and (select layout->'rows' from batches where id = bat) = '[4,6,6,6,6,4]'::jsonb then passed := passed + 1; else failed := failed || ('T1 ' || r::text); end if;

  -- T2 a row number that cannot exist and two pieces on one place are refused; a seed size of 8.5 is accepted
  r := pg_temp.push('batch.load', s_op, jsonb_build_object('batch_id', gen_random_uuid(), 'seed_size', 10, 'holder_size', 80, 'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 61, 'col', 1, 'x', 39, 'y', 39, 'piece_type', 'seed', 'piece_id', sd[33]))));
  r2 := pg_temp.push('batch.load', s_op, jsonb_build_object('batch_id', gen_random_uuid(), 'seed_size', 10, 'holder_size', 80, 'cells', jsonb_build_array(
     jsonb_build_object('cell_no', 1, 'row', 1, 'col', 1, 'x', 0, 'y', 0, 'piece_type', 'seed', 'piece_id', sd[33]), jsonb_build_object('cell_no', 2, 'row', 1, 'col', 1, 'x', 0, 'y', 0, 'piece_type', 'seed', 'piece_id', sd[34]))));
  if r->>'error' like 'CELL_OUTSIDE_GRID%' and r2->>'error' like 'SPOT_TAKEN%' then passed := passed + 1; else failed := failed || ('T2a ' || r::text || r2::text); end if;
  begin
    r := pg_temp.push('batch.load', s_op, jsonb_build_object('batch_id', gen_random_uuid(), 'seed_size', 8.5, 'holder_size', 80, 'layout', '{"rows":[1],"size":8.5}'::jsonb, 'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 1, 'col', 1, 'x', 0, 'y', 0, 'piece_type', 'seed', 'piece_id', sd[33]))));
    if r->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('T2b ' || r::text); end if;
    raise exception 'undo' using errcode = 'P0002';
  exception when sqlstate 'P0002' then null; end;

  -- T3 a defect belongs to the piece; the floor copy gives it by cell id with who and when
  r := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', cyc, 'machine_id', m1, 'batch_id', bat, 'start_at', now() - interval '100 hours', 'photos', ph), now() - interval '100 hours');
  r := pg_temp.push('defect.report', s_op, jsonb_build_object('report_id', rep, 'machine_id', m1, 'defects', '{"dots":2,"crack":1}'::jsonb, 'cells', '[5,6,32]'::jsonb, 'defect_cells', '{"dots":[5,6],"crack":[32]}'::jsonb), now() - interval '50 hours');
  select * into bc from batch_cells where batch_id = bat and cell_no = 32;
  snap := (select value from jsonb_array_elements(floor_snapshot()->'machines') where value->>'code' = 'PE07');
  if r->>'status' = 'applied' and (select defect_cell_ids->'crack' from defect_reports where id = rep) = jsonb_build_array(bc.id)
     and snap #>> '{cycle,defect_log,0,by}' = 'TEST Op' and snap #> '{cycle,defect_log,0,cells,crack}' = jsonb_build_array(bc.id)
     and snap #>> '{batch,cells,0,id}' is not null and (snap #>> '{batch,cells,0,x}')::numeric = -15.75 and snap #>> '{batch,layout_version}' = '0' then passed := passed + 1; else failed := failed || ('T3 ' || r::text || left(coalesce(snap #>> '{cycle,defect_log}', 'null'), 300)); end if;

  -- T4 correct layout: refused for an operator, for the owner and when a piece is missing
  r := pg_temp.push('layout.correct', s_op, jsonb_build_object('batch_id', bat, 'cells', '[]'::jsonb)); r2 := pg_temp.push('layout.correct', s_own, jsonb_build_object('batch_id', bat, 'cells', '[]'::jsonb));
  if r->>'error' like 'ROLE_LOCKED%' and r2->>'error' like 'OWNER_READ_ONLY%' then passed := passed + 1; else failed := failed || ('T4a ' || r::text || r2::text); end if;
  r := pg_temp.push('layout.correct', s_sup, jsonb_build_object('batch_id', bat, 'layout_version', 0, 'layout', '{"rows":[1]}'::jsonb, 'cells', jsonb_build_array(jsonb_build_object('cell_id', bc.id, 'row', 1, 'col', 1, 'x', 0, 'y', 0))));
  if r->>'error' like 'LAYOUT_INCOMPLETE%' and pg_temp.ordered(bat) then passed := passed + 1; else failed := failed || ('T4b ' || r::text); end if;

  -- T5 the shift incharge turns the layout round (last piece first): numbers are counted again, every height and defect stays with its piece
  before := (select jsonb_object_agg(b.seed_id, h.start_height) from cycle_cell_heights h join batch_cells b on b.id = h.cell_id where h.cycle_id = cyc);
  r := pg_temp.push('layout.correct', s_sup, jsonb_build_object('batch_id', bat, 'layout_version', 0, 'layout', '{"rows":[4,6,6,6,6,4],"size":10}'::jsonb, 'cells',
    (select jsonb_agg(jsonb_build_object('cell_id', b.id, 'row', s.row_, 'col', s.col_, 'x', s.x, 'y', s.y)) from pg_temp.spots(array[4,6,6,6,6,4], 10.5) s join batch_cells b on b.batch_id = bat and b.cell_no = 33 - s.k)));
  after_ := (select jsonb_object_agg(b.seed_id, h.start_height) from cycle_cell_heights h join batch_cells b on b.id = h.cell_id where h.cycle_id = cyc);
  select * into bc2 from batch_cells where id = bc.id;
  if r->>'status' = 'applied' and pg_temp.ordered(bat) and before = after_ and bc2.cell_no = 1 and bc2.seed_id = bc.seed_id
     and (select defect_cells from defect_reports where id = rep) = '{"dots":[27,28],"crack":[1]}'::jsonb and (select cells from defect_reports where id = rep) = array[1,27,28]
     and (select layout_version from batches where id = bat) = 1 and (select jsonb_array_length(cells) from batch_layout_log where batch_id = bat and version = 0) = 32 then passed := passed + 1; else failed := failed || ('T5 ' || r::text || ' no ' || bc2.cell_no); end if;

  -- T6 a report from a form opened before the change (no version, old number 32) lands on the same piece, saved with today's number
  r := pg_temp.push('defect.report', s_op, jsonb_build_object('report_id', rep2, 'machine_id', m1, 'defects', '{"heat":1}'::jsonb, 'cells', '[32]'::jsonb, 'defect_cells', '{"heat":[32]}'::jsonb));
  if r->>'status' = 'applied' and (select defect_cell_ids->'heat' from defect_reports where id = rep2) = jsonb_build_array(bc.id) and (select defect_cells->'heat' from defect_reports where id = rep2) = '[1]'::jsonb then passed := passed + 1; else failed := failed || ('T6 ' || r::text); end if;

  -- T7 "not there": not for the operator, not for the owner, not for a defect nobody reported; the report itself stays
  r := pg_temp.push('defect.clear', s_op, jsonb_build_object('cell_id', bc.id, 'defects', '["crack"]'::jsonb)); r2 := pg_temp.push('defect.clear', s_own, jsonb_build_object('cell_id', bc.id, 'defects', '["crack"]'::jsonb));
  if r->>'error' like 'ROLE_LOCKED%' and r2->>'error' like 'OWNER_READ_ONLY%' then passed := passed + 1; else failed := failed || ('T7a ' || r::text || r2::text); end if;
  r2 := pg_temp.push('defect.clear', s_adm, jsonb_build_object('cell_id', bc.id, 'defects', '["poly"]'::jsonb)); r := pg_temp.push('defect.clear', s_adm, jsonb_build_object('cell_id', bc.id, 'defects', '["crack"]'::jsonb, 'note', 'Only a reflection'));
  snap := (select value from jsonb_array_elements(floor_snapshot()->'machines') where value->>'code' = 'PE07');
  if r2->>'error' like 'DEFECT_NOT_REPORTED%' and r->>'status' = 'applied' and snap #>> '{cycle,defect_clears,0,defect}' = 'crack' and snap #>> '{cycle,defect_clears,0,by}' = 'TEST Admin'
     and jsonb_array_length(snap #> '{cycle,defect_log}') = 2 then passed := passed + 1; else failed := failed || ('T7b ' || r::text || r2::text); end if;

  -- T8 End cycle from an old form is refused (heights by number would land on other pieces); with the right version it saves
  hs := (select jsonb_agg(jsonb_build_object('cell_no', cell_no, 'final', 2.00 + cell_no * 0.01)) from batch_cells where batch_id = bat);
  r := pg_temp.push('cycle.end', s_op, jsonb_build_object('cycle_id', cyc, 'machine_id', m1, 'end_at', now() - interval '2 hours', 'reason_id', rs, 'result', 'pieces', 'pieces_weight', 60, 'free_machine', true, 'heights', hs, 'photos', ph));
  r2 := pg_temp.push('cycle.end', s_op, jsonb_build_object('cycle_id', cyc, 'machine_id', m1, 'end_at', now() - interval '2 hours', 'reason_id', rs, 'result', 'pieces', 'pieces_weight', 60, 'free_machine', true, 'heights', hs, 'photos', ph, 'layout_version', 1));
  if r->>'error' like 'LAYOUT_CHANGED%' and r2->>'status' = 'applied' and (select final_height from cycle_cell_heights where cycle_id = cyc and cell_id = bc.id) = 2.01 then passed := passed + 1; else failed := failed || ('T8 ' || r::text || r2::text); end if;

  -- T9 cycle 2 (0162): an added piece is refused; piece 10 goes on hold and the others are re-packed 4-6-6-5-6-4: every piece keeps its number, 10 is a gap
  reset role; update machine_state set state = 'available', checklist_run_id = rid where machine_id = m1; set local role authenticated;
  select * into bc from batch_cells where batch_id = bat and cell_no = 10; select * into bc2 from batch_cells where batch_id = bat and cell_no = 11;
  r2 := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', cyc2, 'machine_id', m1, 'batch_id', bat, 'start_at', now() - interval '1 hour', 'photos', ph, 'layout_version', 1,
     'hold', '[{"cell_no":10,"reason":"crack"}]'::jsonb, 'add', jsonb_build_array(jsonb_build_object('piece_type', 'seed', 'piece_id', sd[33], 'row', bc.row, 'col', bc.col, 'x', bc.x_mm, 'y', bc.y_mm))));
  r := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', cyc2, 'machine_id', m1, 'batch_id', bat, 'start_at', now() - interval '1 hour', 'photos', ph, 'layout_version', 1,
     'hold', '[{"cell_no":10,"reason":"crack"}]'::jsonb, 'layout', '{"rows":[4,6,6,5,6,4],"size":10}'::jsonb, 'cells',
     (select jsonb_agg(jsonb_build_object('cell_id', o.id, 'row', s.row_, 'col', s.col_, 'x', s.x, 'y', s.y)) from pg_temp.spots(array[4,6,6,5,6,4], 10.5) s
        join (select id, row_number() over (order by cell_no) k from batch_cells where batch_id = bat and cell_no <> 10) o on o.k = s.k)));
  if r2->>'error' like 'ADD_ONLY_IN_MAKE_A_BATCH%' and r->>'status' = 'applied' and pg_temp.kept(bat) and (select cell_no from batch_cells where id = bc.id) = 10 and (select x_mm from batch_cells where id = bc.id) is null
     and (select cell_no from batch_cells where id = bc2.id) = 11 and (select start_height from cycle_cell_heights where cycle_id = cyc2 and cell_id = bc2.id) = 2.11 and (select layout_version from batches where id = bat) = 1
     and (select layout->'rows' from batches where id = bat) = '[4,6,6,5,6,4]'::jsonb and (select final_height from cycle_cell_heights where cycle_id = cyc and cell_id = bc.id) = 2.10 then passed := passed + 1; else failed := failed || ('T9 ' || r::text || r2::text); end if;
  -- T10 a retry of the saved start (the version has moved on) answers the same, it is not refused
  r := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', cyc2, 'machine_id', m1, 'batch_id', bat, 'start_at', now() - interval '1 hour', 'photos', ph, 'layout_version', 1, 'hold', '[{"cell_no":10}]'::jsonb));
  select layout_version into v from batches where id = bat;
  if r->>'status' = 'applied' and v = 1 and pg_temp.kept(bat) then passed := passed + 1; else failed := failed || ('T10 ' || r::text); end if;

  -- T11 the corrected result of cycle 1 (Admin) still finds the held piece by the number the screen shows now
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('override_id', gen_random_uuid(), 'cycle_id', cyc, 'reason', 'test', 'layout_version', v, 'heights', '[{"cell_no":10,"final":2.22}]'::jsonb));
  if r->>'status' = 'applied' and (select final_height from cycle_cell_heights where cycle_id = cyc and cell_id = bc.id) = 2.22 then passed := passed + 1; else failed := failed || ('T11 ' || r::text); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
