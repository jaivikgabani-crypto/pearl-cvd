-- 0162: rows saved on an old batch, re-pack after Hold, Hold only on separate pieces, no added pieces at Start cycle, back from the hold box,
-- starting weight + locks in Edit result. Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
-- sent as the signed-in phone, checked as the database owner
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language plpgsql as $$
declare r jsonb; begin set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0;
  reset role; return r; end $$;
-- { layout, cells }: the pieces on the holder (+ one from the hold box) in number order into these rows
create or replace function pg_temp.pack(b uuid, counts int[], plus uuid default null, back boolean default false, less int default null) returns jsonb language sql as $$
  select jsonb_build_object('layout', jsonb_build_object('rows', to_jsonb(counts), 'size', 10), 'cells', jsonb_agg(jsonb_build_object('cell_id', o.id, 'row', s.r, 'col', s.c, 'x', s.x, 'y', s.y)))
    from (select r, c, (c - (counts[r] + 1) / 2.0) * 10.5 x, (r - (cardinality(counts) + 1) / 2.0) * 10.5 y, row_number() over (order by r, c) k
            from generate_series(1, cardinality(counts)) r, generate_series(1, counts[r]) c) s
    join (select id, row_number() over (order by case when back then -cell_no else cell_no end) k from batch_cells
           where batch_id = b and deleted_at is null and (held_at_cycle is null or id = plus) and cell_no is distinct from less) o on o.k = s.k $$;
create or replace function pg_temp.nos(b uuid) returns text language sql as $$
  select string_agg(cell_no::text, ',' order by "row", col) from batch_cells where batch_id = b and held_at_cycle is null and deleted_at is null $$;
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; sup uuid; adm uuid; s_op uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid();
  sd uuid[] := '{}'; x uuid; i int; r jsonb; r2 jsonb; m1 uuid := (select id from machines where code = 'PE07'); m2 uuid := (select id from machines where code = 'PE09'); rid uuid := gen_random_uuid();
  b1 uuid := gen_random_uuid(); b2 uuid := gen_random_uuid(); c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid(); c3 uuid := gen_random_uuid(); d1 uuid := gen_random_uuid(); d2 uuid := gen_random_uuid();
  rs uuid := (select id from closure_reasons where active order by name limit 1); ph jsonb; bt batches; bc batch_cells; c cycles; o admin_overrides; lk jsonb; passed int := 0; failed text[] := '{}';
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST rows phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into people(name, role, home_site_id) values ('TEST Sup', 'supervisor', masma) returning id into sup;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into adm;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) select s, p, dev, now() - interval '400 hours', now() + interval '1 hour' from (values (s_op, op), (s_sup, sup), (s_adm, adm)) v(s, p);
  for i in 1..12 loop
    insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('TEST/R/' || i, '1999977' || lpad(i::text, 3, '0'), masma, 1.0, 10, 10, 0.30, 'available') returning id into x; sd := sd || x; end loop;
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status)
  values (rid, m1, masma, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed');
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id in (m1, m2);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
 
  ph := jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/1.jpg'));


  -- an old batch: 6 pieces on the square grid, no rows, no holder Ø, growing in cycle 1
  r := pg_temp.push('batch.load', s_op, jsonb_build_object('batch_id', b1, 'seed_size', 10, 'holder_size', 80, 'cells',
    (select jsonb_agg(jsonb_build_object('cell_no', k, 'row', 4, 'col', 1 + k, 'piece_type', 'seed', 'piece_id', sd[k])) from generate_series(1, 6) k)), now() - interval '101 hours');
  r2 := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', c1, 'machine_id', m1, 'batch_id', b1, 'start_at', now() - interval '100 hours', 'photos', ph), now() - interval '100 hours');
  if r->>'status' = 'applied' and r2->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('R0 ' || r::text || r2::text); end if;
  update batches set holder_size = null, seed_size = null where id = b1;

  -- R1 an operator saves its first rows: the Ø must be given, the pieces lie in number order, nothing half saved
  r := pg_temp.push('layout.correct', s_op, jsonb_build_object('batch_id', b1, 'layout_version', 0) || pg_temp.pack(b1, array[2,2,2]));
  r2 := pg_temp.push('layout.correct', s_op, jsonb_build_object('batch_id', b1, 'layout_version', 0, 'holder_size', 60) || pg_temp.pack(b1, array[2,2,2], back => true));
  if r->>'error' like 'HOLDER_SIZE_REQUIRED%' and r2->>'error' like 'NUMBERS_MUST_STAY%' and (select layout is null and holder_size is null from batches where id = b1) and pg_temp.nos(b1) = '1,2,3,4,5,6' then passed := passed + 1; else failed := failed || ('R1a ' || r::text || r2::text); end if;
  r2 := pg_temp.push('layout.correct', s_op, jsonb_build_object('batch_id', b1, 'layout_version', 0, 'holder_size', 60) || pg_temp.pack(b1, array[2,3]));
  r := pg_temp.push('layout.correct', s_op, jsonb_build_object('batch_id', b1, 'layout_version', 0, 'holder_size', 60) || pg_temp.pack(b1, array[1,2,2,1]));
  select * into bt from batches where id = b1;
  if r2->>'error' like 'LAYOUT_INCOMPLETE%' and r->>'status' = 'applied' and bt.layout->'rows' = '[1,2,2,1]'::jsonb and bt.holder_size = 60 and bt.seed_size = 10 and bt.layout_version = 0
     and (select count(x_mm) from batch_cells where batch_id = b1) = 6 and pg_temp.nos(b1) = '1,2,3,4,5,6' and exists (select 1 from batch_layout_log where batch_id = b1) then passed := passed + 1; else failed := failed || ('R1b ' || r::text || r2::text); end if;
  -- R2 saved rows: not again by the operator; the shift incharge can, also in another order (then the numbers and the version change)
  r := pg_temp.push('layout.correct', s_op, jsonb_build_object('batch_id', b1, 'layout_version', 0) || pg_temp.pack(b1, array[3,3]));
  if r->>'error' like 'ROLE_LOCKED%' then passed := passed + 1; else failed := failed || ('R2a ' || r::text); end if;
  -- R3 the End cycle form that was open while the first rows were saved still saves; the cycle ends as one chocolate
  r := pg_temp.push('cycle.end', s_op, jsonb_build_object('cycle_id', c1, 'machine_id', m1, 'end_at', now() - interval '72 hours', 'reason_id', rs, 'result', 'chocolate', 'chocolate', '{"weight":9,"length":30,"width":30,"height":2.5}'::jsonb, 'free_machine', true, 'layout_version', 0, 'photos', ph,
     'heights', (select jsonb_agg(jsonb_build_object('cell_no', k, 'final', 2.0 + k * 0.1)) from generate_series(1, 6) k)));
  if r->>'status' = 'applied' and (select output_type from cycles where id = c1) = 'chocolate' then passed := passed + 1; else failed := failed || ('R3 ' || r::text); end if;
  r := pg_temp.push('layout.correct', s_sup, jsonb_build_object('batch_id', b1, 'layout_version', 0) || pg_temp.pack(b1, array[3,3]));
  if r->>'status' = 'applied' and (select layout_version from batches where id = b1) = 1 and pg_temp.nos(b1) = '1,2,3,4,5,6' then passed := passed + 1; else failed := failed || ('R2b ' || r::text); end if;

  -- R4 Hold on a joined chocolate: refused at the continuation and at the start, and nothing is left behind
  r := pg_temp.push('batch.continue', s_op, jsonb_build_object('id', gen_random_uuid(), 'batch_id', b1, 'layout_version', 1, 'total_weight', 9, 'photos', ph, 'heights', '{"1":2.1,"2":2.2,"3":2.3,"4":2.4,"6":2.6}'::jsonb, 'hold', '[{"cell_no":5,"reason":"x"}]'::jsonb));
  update machine_state set state = 'available', checklist_run_id = rid where machine_id = m1;
  r2 := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', c2, 'machine_id', m1, 'batch_id', b1, 'start_at', now() - interval '50 hours', 'photos', ph, 'layout_version', 1, 'hold', '[{"cell_no":5,"reason":"x"}]'::jsonb));
  if r->>'error' like 'HOLD_NEEDS_SEPARATE_PIECES%' and r2->>'error' like 'HOLD_NEEDS_SEPARATE_PIECES%' and not exists (select 1 from cycles where id = c2) and not exists (select 1 from batch_cells where batch_id = b1 and held_at_cycle is not null)
     and (select status from chocolates where origin_cycle_id = c1) = 'available' then passed := passed + 1; else failed := failed || ('R4 ' || r::text || r2::text); end if;
  -- R5 a continuation of the whole chocolate still saves; an operator cannot change full saved rows on the way
  r := pg_temp.push('batch.continue', s_op, jsonb_build_object('id', gen_random_uuid(), 'batch_id', b1, 'layout_version', 1, 'total_weight', 9, 'photos', ph, 'heights', '{"1":2.1,"2":2.2,"3":2.3,"4":2.4,"5":2.5,"6":2.6}'::jsonb) || pg_temp.pack(b1, array[2,2,2]));
  if r->>'error' like 'ROLE_LOCKED%' and not exists (select 1 from batch_continuations where batch_id = b1) then passed := passed + 1; else failed := failed || ('R5 ' || r::text); end if;

  -- R6 separated at the laser (0157 writes it so): Hold works, the rest is re-packed by the operator: numbers stay (5 is a gap), heights stay with their piece
  update cycles set output_type = 'pieces' where id = c1; update chocolates set status = 'consumed' where origin_cycle_id = c1;
  select * into bc from batch_cells where batch_id = b1 and cell_no = 5;
  r := pg_temp.push('batch.continue', s_op, jsonb_build_object('id', gen_random_uuid(), 'batch_id', b1, 'layout_version', 1, 'total_weight', 8, 'photos', ph, 'heights', '{"1":2.1,"2":2.2,"3":2.3,"4":2.4,"6":2.66}'::jsonb, 'hold', '[{"cell_no":5,"reason":"x"}]'::jsonb)
     || pg_temp.pack(b1, array[2,3], less => 5));
  select * into bt from batches where id = b1;
  if r->>'status' = 'applied' and pg_temp.nos(b1) = '1,2,3,4,6' and bt.layout->'rows' = '[2,3]'::jsonb and bt.layout_version = 1 and bt.total_pieces = 5 and (batch_now_heights(b1)->>'6')::numeric = 2.66
     and (select cell_no = 5 and held_at_cycle = 2 and x_mm is null from batch_cells where id = bc.id) then passed := passed + 1; else failed := failed || ('R6 ' || r::text || pg_temp.nos(b1)); end if;
  -- R7 the result of cycle 1 cannot turn into a chocolate any more: a piece is on Hold; its weight still can be corrected
  lk := result_edit_locks(c1);
  if lk->>'output' like 'Pieces of this result are on Hold%' and not lk ? 'is_final' and not lk ? 'weight' then passed := passed + 1; else failed := failed || ('R7 ' || lk::text); end if;
  -- R8 back from the hold box: the old place is gone; with new rows it goes in under its own number
  r := pg_temp.push('hold.release', s_adm, jsonb_build_object('cell_id', bc.id, 'to', 'batch'));
  r2 := pg_temp.push('hold.release', s_adm, jsonb_build_object('cell_id', bc.id, 'to', 'batch') || pg_temp.pack(b1, array[3,3], bc.id));
  if r->>'error' like 'PLACE_GONE%' and r2->>'status' = 'applied' and pg_temp.nos(b1) = '1,2,3,4,5,6' and (select layout_version from batches where id = b1) = 1 and (select total_pieces from batches where id = b1) = 6 then passed := passed + 1; else failed := failed || ('R8 ' || r::text || r2::text); end if;
  -- R9 Start cycle: an added piece is refused; a smaller moly (Ø 40) with held piece 2 and new rows for it; sent again it changes nothing
  r := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', c2, 'machine_id', m1, 'batch_id', b1, 'start_at', now() - interval '50 hours', 'photos', ph, 'layout_version', 1, 'add', jsonb_build_array(jsonb_build_object('row', 9, 'col', 1, 'piece_type', 'seed', 'piece_id', sd[12]))));
  if r->>'error' like 'ADD_ONLY_IN_MAKE_A_BATCH%' and (select status from seeds where id = sd[12]) = 'available' and not exists (select 1 from cycles where id = c2) then passed := passed + 1; else failed := failed || ('R9a ' || r::text); end if;
  update moly_types set diameter = 40 where id = (select mo.moly_type_id from batch_molies bm join molies mo on mo.id = bm.moly_id where bm.batch_id = b1 order by bm.position desc limit 1);   -- 0175: the Ø on the form is the moly's own
  r2 := jsonb_build_object('cycle_id', c2, 'machine_id', m1, 'batch_id', b1, 'start_at', now() - interval '50 hours', 'photos', ph, 'layout_version', 1, 'holder_size', 40, 'hold', '[{"cell_no":2,"reason":"x"}]'::jsonb) || pg_temp.pack(b1, array[2,3], less => 2);
  r := pg_temp.push('cycle.start', s_op, r2, now() - interval '50 hours'); r2 := pg_temp.push('cycle.start', s_op, r2);
  select * into bt from batches where id = b1;
  if r->>'status' = 'applied' and r2->>'status' = 'applied' and pg_temp.nos(b1) = '1,3,4,5,6' and bt.holder_size = 40 and bt.layout->'rows' = '[2,3]'::jsonb and bt.layout_version = 1 and bt.total_pieces = 5
     and (select count(*) from cycle_cell_heights where cycle_id = c2) = 5 then passed := passed + 1; else failed := failed || ('R9b ' || r::text || r2::text); end if;

  -- R10 Edit result: the starting weight of a finished cycle, also after the next one has started; before / after and the reason are kept
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('override_id', gen_random_uuid(), 'cycle_id', c1, 'weight_entering', 2.5));
  r2 := pg_temp.push('result.edit', s_adm, jsonb_build_object('override_id', gen_random_uuid(), 'cycle_id', c1, 'reason', 'test', 'weight_entering', 0));
  if r->>'error' like 'REASON_REQUIRED%' and r2->>'error' like 'WEIGHT_MUST_BE_POSITIVE%' then passed := passed + 1; else failed := failed || ('R10a ' || r::text || r2::text); end if;
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('override_id', c3, 'cycle_id', c1, 'reason', 'Typed 60 for 6', 'weight_entering', 2.5));
  select * into c from cycles where id = c1; select * into o from admin_overrides where id = c3;
  if r->>'status' = 'applied' and c.weight_entering = 2.5 and c.net_weight = 6.5 and c.output_weight = 9 and o.field = 'Starting weight' and (o.old_value->>'weight_entering')::numeric = 6 and (o.new_value->>'weight_entering')::numeric = 2.5
     and (o.new_value->>'ct_per_hour')::numeric = round(6.5 / c.run_hours, 4) and o.reason = 'Typed 60 for 6' then passed := passed + 1; else failed := failed || ('R10b ' || r::text || coalesce(o.old_value::text, '')); end if;
  -- an old cycle without a starting weight gets one; an operator cannot
  update cycles set weight_entering = null, net_weight = null where id = c1;
  r2 := pg_temp.push('result.edit', s_op, jsonb_build_object('override_id', gen_random_uuid(), 'cycle_id', c1, 'reason', 'x', 'weight_entering', 3));
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('override_id', gen_random_uuid(), 'cycle_id', c1, 'reason', 'From the paper', 'weight_entering', 6));
  if r2->>'status' <> 'applied' and r->>'status' = 'applied' and (select net_weight from cycles where id = c1) = 3 then passed := passed + 1; else failed := failed || ('R10c ' || r::text || r2::text); end if;

  -- R11 Final locks the chocolate / pieces switch, also when Final is taken off in the same save; one after the other works
  r := pg_temp.push('batch.load', s_op, jsonb_build_object('batch_id', b2, 'seed_size', 10, 'holder_size', 80, 'cells',
    (select jsonb_agg(jsonb_build_object('cell_no', k, 'row', 4, 'col', 3 + k, 'piece_type', 'seed', 'piece_id', sd[6 + k])) from generate_series(1, 2) k)), now() - interval '101 hours');
  r := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', d1, 'machine_id', m2, 'batch_id', b2, 'start_at', now() - interval '100 hours', 'photos', ph), now() - interval '100 hours');
  r := pg_temp.push('cycle.end', s_op, jsonb_build_object('cycle_id', d1, 'machine_id', m2, 'end_at', now() - interval '72 hours', 'reason_id', rs, 'result', 'pieces', 'pieces_weight', 5, 'free_machine', true, 'photos', ph, 'heights', '[{"cell_no":1,"final":5.2},{"cell_no":2,"final":5.3}]'::jsonb));
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('override_id', gen_random_uuid(), 'cycle_id', d1, 'reason', 'final', 'is_final', true));
  r2 := pg_temp.push('result.edit', s_adm, jsonb_build_object('override_id', gen_random_uuid(), 'cycle_id', d1, 'reason', 'both', 'is_final', false, 'output', 'chocolate'));
  if r->>'status' = 'applied' and r2->>'error' like 'OUTPUT_LOCKED (It is Final%' and (select is_final from cycles where id = d1) then passed := passed + 1; else failed := failed || ('R11a ' || r::text || r2::text); end if;
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('override_id', gen_random_uuid(), 'cycle_id', d1, 'reason', 'off', 'is_final', false));
  r2 := pg_temp.push('result.edit', s_adm, jsonb_build_object('override_id', gen_random_uuid(), 'cycle_id', d1, 'reason', 'joined', 'output', 'chocolate'));
  if r->>'status' = 'applied' and r2->>'status' = 'applied' and (select output_type = 'chocolate' and output_chocolate_id is not null from cycles where id = d1) then passed := passed + 1; else failed := failed || ('R11b ' || r::text || r2::text); end if;
  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
