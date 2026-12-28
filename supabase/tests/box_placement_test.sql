-- 0177: "To put in box" (box_waiting, box.confirm) and held seeds in packets, BOX-3 and BOX-4. The laser issue never waits for a confirmation.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid;
  p_las uuid; p_sup uuid; p_adm uuid; p_own uuid; p_pol uuid; p_op uuid; party uuid; b uuid[];
  s_las uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid(); s_op uuid := gen_random_uuid();
  bx1 uuid; bx3 uuid; bx4 uuid; c1 jsonb; c2 jsonb; c3 jsonb; p1 jsonb; r jsonb; r2 jsonb; w jsonb; x jsonb; a jsonb[]; j uuid; pk uuid; pk2 uuid; t0 timestamptz; sd uuid; ids uuid[]; txt text; f record;
  passed int := 0; failed text[] := '{}';
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST process flow') returning id into dev;
  update people set active = false where role = 'admin' and not coalesce(is_owner, false);   -- only TEST Admin is the Lab Office here
  insert into people(name, role, home_site_id) values ('TEST Day', 'laser', masma) returning id into p_las;
  insert into people(name, role, home_site_id) values ('TEST Incharge', 'supervisor', masma) returning id into p_sup;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into p_adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into p_own;
  insert into people(name, role, home_site_id) values ('TEST Polish', 'polish', masma) returning id into p_pol;
  insert into people(name, role, home_site_id) values ('TEST Lab', 'operator', masma) returning id into p_op;
  insert into parties(name, kind) values ('TEST Outside', 'laser_party') returning id into party;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at)
    select y.s, y.p, dev, now() - interval '400 hours', now() + interval '1 hour' from (values (s_las, p_las), (s_sup, p_sup), (s_adm, p_adm), (s_own, p_own), (s_pol, p_pol), (s_op, p_op)) y(s, p);
  with y as (insert into blocks(block_no, barcode, site_id, weight, length, width, height, status)
    select 'TEST/S/B' || lpad(g::text, 2, '0'), '39999970' || lpad(g::text, 2, '0'), masma, 10, 10, 10, 4, 'available' from generate_series(1, 9) g returning id, block_no) select array_agg(id order by block_no) into b from y;
  insert into storage_boxes(box_no, name, site_id, purpose, auto_fill, box_role) values ('BOX-1', 'Hold for laser', masma, 'laser', true, 'hold_laser'), ('BOX-3', 'Rejection', masma, 'any', false, 'reject'), ('BOX-4', 'OK', masma, 'any', false, 'ok') on conflict (box_no) do nothing;
  select id into bx1 from storage_boxes where box_no = 'BOX-1'; select id into bx3 from storage_boxes where box_no = 'BOX-3'; select id into bx4 from storage_boxes where box_no = 'BOX-4';
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true); perform set_config('request.jwt.claim.sub', u::text, true);

  create or replace function pg_temp.send(s uuid, kd text, p jsonb, ago interval default '0') returns jsonb language plpgsql as $f$
  declare o jsonb; begin
    perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
    o := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', kd, 'payload', p, 'device_time', now() - ago, 'person_session_id', s)));
    return o->0; end $f$;
  create or replace function pg_temp.photo() returns jsonb language sql as $f$ select jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/' || gen_random_uuid() || '.jpg')) $f$;
  -- a batch of 4 seeds grown once: one chocolate, or separate pieces ("res" = pieces)
  create or replace function pg_temp.lot(s uuid, m_code text, tag int, res text, at_ interval default '0') returns jsonb language plpgsql as $f$
  declare m uuid := (select id from machines where code = m_code); site uuid := (select id from sites where code = 'MASMA'); sd uuid[]; bat uuid := gen_random_uuid(); cyc uuid := gen_random_uuid(); rid uuid := gen_random_uuid(); e jsonb; o jsonb := '[]';
  begin
    with y as (insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) select 'TEST/W/' || tag || '/' || g, '19998' || tag || '000' || g, site, 1.2, 10, 10, 0.8, 'available' from generate_series(1, 4) g returning id, seed_no)
      select array_agg(id order by seed_no) into sd from y;
    insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status)
      values (rid, m, site, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed');
    update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = m;
    e := pg_temp.send(s, 'batch.load', jsonb_build_object('batch_id', bat, 'machine_id', m, 'seed_size', 10, 'holder_size', 80, 'cells', (select jsonb_agg(jsonb_build_object('cell_no', g, 'row', 4, 'col', g, 'piece_type', 'seed', 'piece_id', sd[g])) from generate_series(1, 4) g)), '298 hours'); o := o || e;
    if res = 'loaded' then return jsonb_build_object('batch', bat, 'seeds', to_jsonb(sd), 'log', o); end if;
    e := pg_temp.send(s, 'cycle.start', jsonb_build_object('cycle_id', cyc, 'machine_id', m, 'start_at', now() - interval '297 hours', 'photos', pg_temp.photo()), '297 hours'); o := o || e;
    e := pg_temp.send(s, 'cycle.end', jsonb_build_object('cycle_id', cyc, 'end_at', now() - interval '100 hours', 'reason_id', (select id from closure_reasons where name = 'Duration Completed'), 'free_machine', true,
      'heights', '[{"cell_no":1,"final":3.0},{"cell_no":2,"final":3.1},{"cell_no":3,"final":3.2},{"cell_no":4,"final":3.2}]'::jsonb, 'is_final', false, 'photos', pg_temp.photo())
      || case when res = 'pieces' then '{"result":"pieces","pieces_weight":80}'::jsonb else '{"chocolate":{"weight":100,"length":70,"width":70,"height":3.1}}'::jsonb end, at_); o := o || e;
    return jsonb_build_object('batch', bat, 'cycle', cyc, 'choc', (select output_chocolate_id from cycles where id = cyc), 'seeds', to_jsonb(sd), 'log', o);
  end $f$;
  -- issue to the laser and accept it; returns the first input
  create or replace function pg_temp.issue(s_from uuid, s_las uuid, j uuid, typ text, pcs uuid[], procs jsonb, to_p uuid, to_party uuid default null) returns uuid language plpgsql as $f$
  declare e jsonb; begin
    e := pg_temp.send(s_from, 'laser.issue', jsonb_build_object('job_id', j, 'operation', 'facing', 'person_id', to_p, 'party_id', to_party, 'processes', procs, 'taken_by', to_p,
      'pieces', (select jsonb_agg(jsonb_build_object('piece_type', typ, 'piece_id', y, 'input_id', gen_random_uuid())) from unnest(pcs) y)), '3 hours');
    if e->>'status' <> 'applied' then raise exception 'issue: %', e; end if;
    if to_party is null then e := pg_temp.send(s_las, 'handover.confirm', jsonb_build_object('id', j), '2 hours'); if e->>'status' <> 'applied' then raise exception 'accept: %', e; end if; end if;
    return (select id from laser_job_inputs where job_id = j order by piece_no limit 1); end $f$;
  -- the list as a phone reads it; one line of it
  create or replace function pg_temp.wait(s uuid) returns jsonb language plpgsql as $f$ begin perform set_config('request.headers', json_build_object('x-person-session', s)::text, true); return box_waiting(); end $f$;
  create or replace function pg_temp.line(k text) returns jsonb language sql as $f$ select e from jsonb_array_elements(box_waiting()->'lots') e where e->>'key' like k limit 1 $f$;
  create or replace function pg_temp.ask(k text, bx uuid) returns jsonb language sql as $f$ select jsonb_build_object('lots', jsonb_build_array(jsonb_build_object('key', k, 'box_id', bx))) $f$;

  -- P1 only what is made after 0177 first ran waits; the start time is kept once
  select started_at into t0 from box_placement_start; insert into box_placement_start(one) values (true) on conflict do nothing;
  c1 := pg_temp.lot(s_sup, 'PE07', 1, 'chocolate'); update chocolates set created_at = t0 - interval '1 minute' where id = (c1->>'choc')::uuid;
  c2 := pg_temp.lot(s_sup, 'PE08', 2, 'chocolate'); c3 := pg_temp.lot(s_sup, 'PE09', 3, 'chocolate'); p1 := pg_temp.lot(s_sup, 'PE10', 4, 'pieces');
  w := pg_temp.wait(s_op);
  if pg_temp.line('chocolate:' || (c1->>'choc')) is null and pg_temp.line('chocolate:' || (c2->>'choc')) is not null and (select started_at from box_placement_start) = t0 then passed := passed + 1; else failed := failed || ('P1 ' || w::text || (c2->'log')::text); end if;
  -- P2 what the line says: the box it is meant for, its batch and weight; the chocolate is in BOX-1 already for Laser's own list
  x := pg_temp.line('chocolate:' || (c2->>'choc')); r := pg_temp.line('pieces:' || (p1->>'cycle'));
  if x->>'to_box' = 'BOX-1' and (x->>'ct')::numeric = 100 and x->>'cycle_id' = c2->>'cycle' and (select box_id from chocolates where id = (c2->>'choc')::uuid) = bx1 and r->>'to_box' = 'BOX-1' and (r->>'pcs')::int = 4 and r->>'machine' = 'PE10'
     and jsonb_array_length(w->'boxes') >= 3 then passed := passed + 1; else failed := failed || ('P2 ' || coalesce(x::text, '-') || coalesce(r::text, '-') || (p1->'log')::text); end if;
  -- P3 only a plain Admin confirms: not the incharge, the laser, the operator or the owner; an Admin may sign on another person's phone
  a := array[pg_temp.send(s_sup, 'box.confirm', pg_temp.ask('chocolate:' || (c2->>'choc'), bx1)), pg_temp.send(s_las, 'box.confirm', pg_temp.ask('chocolate:' || (c2->>'choc'), bx1) || jsonb_build_object('signed_by', p_las)),
             pg_temp.send(s_own, 'box.confirm', pg_temp.ask('chocolate:' || (c2->>'choc'), bx1)), pg_temp.send(s_op, 'box.confirm', pg_temp.ask('chocolate:' || (c2->>'choc'), bx1) || jsonb_build_object('signed_by', p_own)),
             pg_temp.send(s_adm, 'box.confirm', pg_temp.ask('chocolate:' || (c2->>'choc'), bx1) || jsonb_build_object('signed_by', p_sup)), pg_temp.send(s_sup, 'box.confirm', pg_temp.ask('chocolate:' || (c2->>'choc'), bx1) || jsonb_build_object('final_approved_by', p_adm))];
  if a[1]->>'error' like 'ADMIN_ONLY%' and a[2]->>'error' like 'ADMIN_ONLY%' and a[3]->>'error' like 'OWNER_READ_ONLY%' and a[4]->>'error' like 'ADMIN_ONLY%' and a[5]->>'error' like 'ADMIN_ONLY%' and a[6]->>'error' like 'ADMIN_ONLY%'
     and not exists (select 1 from box_placements) then passed := passed + 1; else failed := failed || ('P3 ' || a::text); end if;
  -- P4 THE rule: a lot nobody confirmed goes to the laser as before, and leaves the list by itself
  perform pg_temp.issue(s_sup, s_las, gen_random_uuid(), 'chocolate', array[(c3->>'choc')::uuid], '["Separate"]', p_las); perform pg_temp.wait(s_adm);
  if (select status from chocolates where id = (c3->>'choc')::uuid) = 'at_laser' and pg_temp.line('chocolate:' || (c3->>'choc')) is null then passed := passed + 1; else failed := failed || 'P4'::text; end if;
  -- P5 bulk with one PIN: the one that was issued meanwhile is left out and named, the other is saved, signed by the Admin on the incharge's phone
  r := pg_temp.send(s_sup, 'box.confirm', jsonb_build_object('signed_by', p_adm, 'lots', jsonb_build_array(jsonb_build_object('key', 'chocolate:' || (c3->>'choc'), 'box_id', bx1), jsonb_build_object('key', 'chocolate:' || (c2->>'choc'), 'box_id', bx1))));
  perform pg_temp.wait(s_adm);
  if r->>'status' = 'applied' and (r->'result'->>'confirmed')::int = 1 and r->'result'->'skipped'->0->>'no' = (select chocolate_no from chocolates where id = (c3->>'choc')::uuid) and pg_temp.line('chocolate:' || (c2->>'choc')) is null
     and (select confirmed_by = p_adm and box_id = bx1 from box_placements where lot_id = (c2->>'choc')::uuid) then passed := passed + 1; else failed := failed || ('P5 ' || r::text); end if;
  -- P6 twice is no second record; a lot that is only gone says so
  r := pg_temp.send(s_adm, 'box.confirm', pg_temp.ask('chocolate:' || (c2->>'choc'), bx1)); r2 := pg_temp.send(s_adm, 'box.confirm', pg_temp.ask('chocolate:' || (c3->>'choc'), bx1));
  if (r->'result'->>'already')::boolean and (select count(*) from box_placements where lot_id = (c2->>'choc')::uuid) = 1 and r2->>'error' like 'NOTHING_TO_CONFIRM%' then passed := passed + 1; else failed := failed || ('P6 ' || r::text || r2::text); end if;
  -- P7 the laser issue is cancelled: never confirmed = waits again; confirmed = stays confirmed
  j := (select job_id from laser_job_inputs where piece_id = (c3->>'choc')::uuid); r := pg_temp.send(s_adm, 'laser.cancel', jsonb_build_object('job_id', j, 'reason', 'x'));
  j := gen_random_uuid(); perform pg_temp.issue(s_sup, s_las, j, 'chocolate', array[(c2->>'choc')::uuid], '["Separate"]', p_las); r2 := pg_temp.send(s_adm, 'laser.cancel', jsonb_build_object('job_id', j, 'reason', 'x')); perform pg_temp.wait(s_adm);
  if r->>'status' = 'applied' and r2->>'status' = 'applied' and pg_temp.line('chocolate:' || (c3->>'choc')) is not null and pg_temp.line('chocolate:' || (c2->>'choc')) is null then passed := passed + 1; else failed := failed || ('P7 ' || r::text || r2::text); end if;
  -- P8 never a whole chocolate in BOX-3 / BOX-4; not in a packet; not in a box that does not exist
  a := array[pg_temp.send(s_adm, 'box.confirm', pg_temp.ask('chocolate:' || (c3->>'choc'), bx3)), pg_temp.send(s_adm, 'box.confirm', pg_temp.ask('chocolate:' || (c3->>'choc'), gen_random_uuid())), pg_temp.send(s_adm, 'box.confirm', '{"lots":[]}')];
  if a[1]->>'error' like 'NO_WHOLE_CHOCOLATE%' and a[2]->>'error' like 'UNKNOWN_BOX%' and a[3]->>'error' like 'NO_LOTS%' and not exists (select 1 from box_placements where lot_id = (c3->>'choc')::uuid) then passed := passed + 1; else failed := failed || ('P8 ' || a::text); end if;

  -- H1 two pieces of the separate Result are held: REJECT and OK, one line each, "packet first"; the others stay one lot of 2
  r := pg_temp.send(s_sup, 'batch.pieces', jsonb_build_object('op', 'hold', 'batch_id', p1->>'batch', 'cell_id', (select id from batch_cells where batch_id = (p1->>'batch')::uuid and cell_no = 1), 'reason', 'REJECT · crack'));
  r2 := pg_temp.send(s_sup, 'batch.pieces', jsonb_build_object('op', 'hold', 'batch_id', p1->>'batch', 'cell_id', (select id from batch_cells where batch_id = (p1->>'batch')::uuid and cell_no = 2), 'reason', 'OK · thin'));
  perform pg_temp.wait(s_adm); x := pg_temp.line('held:' || (p1->>'batch') || ':REJECT:%'); w := pg_temp.line('held:' || (p1->>'batch') || ':OK:%');
  a := array[pg_temp.send(s_adm, 'box.confirm', pg_temp.ask(x->>'key', bx3))];
  if x->>'to_box' = 'BOX-3' and w->>'to_box' = 'BOX-4' and (x->>'pcs')::int = 1 and a[1]->>'error' like 'PACKET_FIRST%' and (pg_temp.line('pieces:' || (p1->>'cycle'))->>'pcs')::int = 2 then passed := passed + 1; else failed := failed || ('H1 ' || r::text || r2::text || a::text || coalesce(x::text, '-')); end if;
  -- H2 its packet: the packet waits instead of the piece, for BOX-3; confirmed = kept in BOX-3
  pk := gen_random_uuid(); r := pg_temp.send(s_sup, 'box.create', jsonb_build_object('box_id', pk, 'purpose', 'packet', 'name', 'REJECT · TEST', 'block_ids', x->'blocks')); perform pg_temp.wait(s_adm);
  w := pg_temp.line('packet:' || pk); r2 := pg_temp.send(s_adm, 'box.confirm', pg_temp.ask('packet:' || pk, bx3)); perform pg_temp.wait(s_adm);
  if w->>'to_box' = 'BOX-3' and w->>'hold' = 'REJECT' and r2->>'status' = 'applied' and (select in_box_id from storage_boxes where id = pk) = bx3 and pg_temp.line('packet:' || pk) is null and pg_temp.line('held:' || (p1->>'batch') || ':REJECT:%') is not null = false
     then passed := passed + 1; else failed := failed || ('H2 ' || r::text || r2::text || coalesce(w::text, '-') || coalesce(pg_temp.line('held:' || (p1->>'batch') || ':REJECT:%')::text, '-')); end if;
  -- H3 the separate pieces: confirming makes their packet in BOX-1, both recorded
  r := pg_temp.send(s_adm, 'box.confirm', pg_temp.ask('pieces:' || (p1->>'cycle'), bx1)); pk2 := (r->'result'->'lots'->0->>'packet_id')::uuid; perform pg_temp.wait(s_adm);
  if r->>'status' = 'applied' and (select in_box_id = bx1 and purpose = 'packet' from storage_boxes where id = pk2) and (select count(*) from blocks where box_id = pk2) = 2 and pg_temp.line('packet:' || pk2) is null and pg_temp.line('pieces:' || (p1->>'cycle')) is null
     then passed := passed + 1; else failed := failed || ('H3 ' || r::text); end if;
  -- H4 the held OK piece straight into BOX-4 without a packet: it still waits for the Admin, then not; the same piece freed and held again waits again
  x := pg_temp.line('held:' || (p1->>'batch') || ':OK:%'); r := pg_temp.send(s_sup, 'box.put', jsonb_build_object('signed_by', p_adm, 'box_id', bx4, 'block_ids', x->'blocks')); perform pg_temp.wait(s_adm);
  w := pg_temp.line('held:' || (p1->>'batch') || ':OK:%'); r2 := pg_temp.send(s_adm, 'box.confirm', pg_temp.ask(w->>'key', bx4)); perform pg_temp.wait(s_adm);
  if r->>'status' = 'applied' and w->>'box_id' = bx4::text and r2->>'status' = 'applied' and pg_temp.line('held:' || (p1->>'batch') || ':OK:%') is null then passed := passed + 1; else failed := failed || ('H4 ' || r::text || r2::text || coalesce(w::text, '-')); end if;
  -- H5 held on Continue batch (no event of its own): waits too
  r := pg_temp.lot(s_sup, 'PE11', 5, 'pieces'); r2 := pg_temp.send(s_sup, 'batch.continue', jsonb_build_object('id', gen_random_uuid(), 'batch_id', r->>'batch', 'layout_version', (select layout_version from batches where id = (r->>'batch')::uuid), 'total_weight', 60, 'photos', pg_temp.photo(),
     'heights', '{"1":3,"2":3.1,"3":3.2}'::jsonb, 'hold', '[{"cell_no":4,"reason":"REJECT · dots"}]'::jsonb)); perform pg_temp.wait(s_adm);
  if r2->>'status' = 'applied' and pg_temp.line('held:' || (r->>'batch') || ':REJECT:%')->>'to_box' = 'BOX-3' then passed := passed + 1; else failed := failed || ('H5 ' || r2::text); end if;
  -- H6 the batch grows again: its loose Result needs no box any more
  if pg_temp.line('pieces:' || (r->>'cycle')) is not null then passed := passed + 1; else failed := failed || 'H6'::text; end if;
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, start_at, start_entered_at, status) select gen_random_uuid(), batch_id, machine_id, site_id, 2, 'batch', now(), now(), 'running' from cycles where id = (r->>'cycle')::uuid;
  if pg_temp.line('pieces:' || (r->>'cycle')) is null then passed := passed + 1; else failed := failed || 'H7'::text; end if;

  -- S1 a seed: found by number, an available one goes in a packet and in BOX-3 / BOX-4 and out; a seed growing in a batch does not
  insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('TEST/W/A', '1999880099', masma, 1.2, 10, 10, 0.5, 'available') returning id into sd;
  c1 := pg_temp.lot(s_sup, 'PE12', 6, 'loaded'); ids := array(select (e #>> '{}')::uuid from jsonb_array_elements(c1->'seeds') e); perform pg_temp.wait(s_sup);
  x := packet_find(array['TEST/W/A', 'TEST/W/6/1', 'NOSUCH']);
  a := array[pg_temp.send(s_sup, 'box.put', jsonb_build_object('box_id', pk2, 'seed_ids', jsonb_build_array(sd))), pg_temp.send(s_sup, 'box.put', jsonb_build_object('signed_by', p_adm, 'box_id', bx4, 'seed_ids', jsonb_build_array(sd))), pg_temp.send(s_sup, 'box.take', jsonb_build_object('signed_by', p_adm, 'reason', 'Correction', 'seed_ids', jsonb_build_array(sd))),   -- 0190
             pg_temp.send(s_sup, 'box.put', jsonb_build_object('signed_by', p_adm, 'box_id', bx3, 'seed_ids', jsonb_build_array(ids[1]))), pg_temp.send(s_sup, 'box.put', jsonb_build_object('signed_by', p_adm, 'box_id', bx1, 'seed_ids', jsonb_build_array(sd)))];
  if jsonb_array_length(x->'seeds') = 2 and x->'missing' = '["NOSUCH"]' and (select count(*) from jsonb_array_elements(x->'seeds') e where (e->>'in_lab')::boolean) = 1 and a[1]->>'status' = 'applied' and a[2]->>'status' = 'applied' and (a[3]->'result'->>'taken')::int = 1
     and a[4]->>'error' like 'NOT_IN_THE_LAB%' and a[5]->>'error' like 'SEEDS_GO_IN_A_PACKET%' and (select box_id is null from seeds where id = sd) then passed := passed + 1; else failed := failed || ('S1 ' || x::text || a::text); end if;
  -- S2 held seeds: a REJECT packet of seeds, in BOX-3 by confirmation; "in a batch" is still their state
  r := pg_temp.send(s_sup, 'batch.pieces', jsonb_build_object('op', 'hold', 'batch_id', c1->>'batch', 'cell_id', (select id from batch_cells where batch_id = (c1->>'batch')::uuid and cell_no = 1), 'reason', 'REJECT · chip')); perform pg_temp.wait(s_adm);
  x := pg_temp.line('held:' || (c1->>'batch') || ':REJECT:%'); pk := gen_random_uuid(); r2 := pg_temp.send(s_sup, 'box.create', jsonb_build_object('box_id', pk, 'purpose', 'packet', 'name', 'REJECT · seeds', 'seed_ids', x->'seeds')); perform pg_temp.wait(s_adm);
  w := pg_temp.line('packet:' || pk); a := array[pg_temp.send(s_adm, 'box.confirm', pg_temp.ask('packet:' || pk, bx3))];
  if r->>'status' = 'applied' and r2->>'status' = 'applied' and w->>'to_box' = 'BOX-3' and w->>'hold' = 'REJECT' and a[1]->>'status' = 'applied' and (select box_id = pk and status = 'in_batch' from seeds where id = ids[1]) then passed := passed + 1; else failed := failed || ('S2 ' || r::text || r2::text || a::text || coalesce(w::text, '-')); end if;
  -- S3 back into its batch and the machine starts: out of the packet by itself, as a block
  r := pg_temp.send(s_adm, 'hold.release', jsonb_build_object('cell_id', (select id from batch_cells where batch_id = (c1->>'batch')::uuid and seed_id = ids[1]), 'to', 'batch'));
  r2 := pg_temp.send(s_sup, 'cycle.start', jsonb_build_object('cycle_id', gen_random_uuid(), 'machine_id', (select id from machines where code = 'PE12'), 'start_at', now() - interval '1 hour', 'photos', pg_temp.photo(), 'layout_version', (select layout_version from batches where id = (c1->>'batch')::uuid)));
  if r->>'status' = 'applied' and r2->>'status' = 'applied' and (select box_id is null and last_box_id = pk and status = 'in_batch' from seeds where id = ids[1]) then passed := passed + 1; else failed := failed || ('S3 ' || r::text || r2::text); end if;

  -- R1 rights: the tables are closed to every phone, box_confirm is not callable by hand, and nothing works without a login
  txt := '';
  foreach j in array array[s_op, s_adm] loop
    perform pg_temp.wait(j); set local role authenticated;
    begin perform 1 from box_placements; txt := txt || 'placements '; exception when insufficient_privilege then null; end;
    begin insert into box_placement_start(one) values (true) on conflict do nothing; txt := txt || 'start '; exception when insufficient_privilege then null; end;
    begin perform box_confirm('{}', now()); txt := txt || 'confirm '; exception when insufficient_privilege then null; end;
    begin perform 1 from box_waiting_rows(); txt := txt || 'rows '; exception when insufficient_privilege then null; end;
    begin perform box_waiting(); perform packet_find(array['x']); exception when others then txt := txt || sqlerrm; end; reset role;
  end loop;
  for f in select p.oid::regprocedure fn, ro.rolname from pg_proc p, pg_roles ro where p.pronamespace = 'public'::regnamespace and ro.rolname in ('anon', 'anonymous')
     and p.proname in ('box_waiting', 'packet_find', 'sync_required_permission', 'box_waiting_rows', 'box_confirm', 'seed_on_hold', 'box_put', 'box_create', 'seed_leave_box', 'cycle_blocks_leave_box') and has_function_privilege(ro.oid, p.oid, 'execute') loop txt := txt || f.rolname || ' ' || f.fn || ' '; end loop;
  for f in select t.x tb, ro.rolname from unnest(array['public.box_placements', 'public.box_placement_start']) t(x), pg_roles ro where ro.rolname in ('anon', 'anonymous', 'authenticated') and has_table_privilege(ro.oid, t.x::regclass, 'select, insert, update, delete') loop txt := txt || f.rolname || ' ' || f.tb || ' '; end loop;
  if (select count(*) from pg_class where relname in ('box_placements', 'box_placement_start') and relrowsecurity) <> 2 then txt := txt || 'rls '; end if;
  if txt = '' then passed := passed + 1; else failed := failed || ('R1 ' || txt); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
