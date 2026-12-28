-- 0180: vault boxes by role, an Admin's PIN into every box, one name for a moved batch.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid;
  p_las uuid; p_sup uuid; p_adm uuid; p_own uuid; p_pol uuid; p_op uuid; party uuid; b uuid[];
  s_las uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid(); s_op uuid := gen_random_uuid();
  bx1 uuid; bx3 uuid; bx4 uuid; c1 jsonb; c2 jsonb; c3 jsonb; p1 jsonb; r jsonb; r2 jsonb; w jsonb; a jsonb[]; j uuid; pk uuid; pk2 uuid; t0 timestamptz; sd uuid; ids uuid[]; txt text; f record;
  bx2 uuid; bx5 uuid; c4 jsonb; j2 uuid; inp uuid;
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
  insert into storage_boxes(box_no, name, site_id, purpose, auto_fill, box_role) values ('BOX-1', 'Hold for Laser', masma, 'laser', true, 'hold_laser'), ('BOX-2', 'Laser Box', masma, 'laser', false, 'laser'), ('BOX-3', 'Rejection Box', masma, 'any', false, 'reject'),
    ('BOX-4', 'OK Box', masma, 'any', false, 'ok'), ('BOX-5', 'Loading Box', masma, 'any', false, 'loading') on conflict (box_no) do nothing;
  bx1 := vault_box(masma, 'hold_laser'); bx2 := vault_box(masma, 'laser'); bx3 := vault_box(masma, 'reject'); bx4 := vault_box(masma, 'ok'); bx5 := vault_box(masma, 'loading');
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

  create or replace function pg_temp.as_(s uuid) returns void language plpgsql as $f$ begin perform set_config('request.headers', json_build_object('x-person-session', s)::text, true); end $f$;
  create or replace function pg_temp.place(s uuid, lots jsonb, bx uuid, by_ uuid) returns jsonb language sql as $f$ select pg_temp.send(s, 'box.place', jsonb_strip_nulls(jsonb_build_object('lots', lots, 'box_id', bx, 'signed_by', by_))) $f$;
  create or replace function pg_temp.one(t text, i text) returns jsonb language sql as $f$ select jsonb_build_array(jsonb_build_object('type', t, 'id', i)) $f$;

  -- V1 one box for one role; a packet has none; the board, the list and the laser list say the role
  c1 := pg_temp.lot(s_sup, 'PE07', 1, 'chocolate'); w := pg_temp.wait(s_adm); txt := '';
  begin insert into storage_boxes(box_no, site_id, purpose, box_role) values ('BOX-77', masma, 'any', 'loading'); txt := txt || 'two '; exception when unique_violation then null; end;
  begin insert into storage_boxes(box_no, site_id, purpose, box_role) values ('BOX-78', masma, 'packet', 'ok'); txt := txt || 'packet '; exception when check_violation then null; end;
  if txt = '' and (select count(distinct e->>'role') from jsonb_array_elements(w->'boxes') e) = 5 and (select count(distinct e->>'role') from jsonb_array_elements(box_board()) e) = 5
     and (select box_id from chocolates where id = (c1->>'choc')::uuid) = bx1 and pg_temp.line('chocolate:' || (c1->>'choc'))->>'to_box' = (select box_no from storage_boxes where id = bx1) then passed := passed + 1; else failed := failed || ('V1 ' || txt || w::text); end if;
  -- V2 ahead of time, Hold for Laser → Laser Box: only a plain Admin with their PIN, on anybody's phone
  a := array[pg_temp.place(s_sup, pg_temp.one('chocolate', c1->>'choc'), bx2, null), pg_temp.place(s_sup, pg_temp.one('chocolate', c1->>'choc'), bx2, p_sup), pg_temp.place(s_adm, pg_temp.one('chocolate', c1->>'choc'), bx2, p_own), pg_temp.place(s_own, pg_temp.one('chocolate', c1->>'choc'), bx2, null),
             pg_temp.send(s_sup, 'box.put', jsonb_build_object('box_id', bx2, 'chocolate_ids', jsonb_build_array(c1->>'choc')))];
  r := pg_temp.place(s_sup, pg_temp.one('chocolate', c1->>'choc'), bx2, p_adm); perform pg_temp.wait(s_adm);
  if a[1]->>'error' like 'ADMIN_ONLY%' and a[2]->>'error' like 'ADMIN_ONLY%' and a[3]->>'error' like 'ADMIN_ONLY%' and a[4]->>'error' like 'OWNER_READ_ONLY%' and a[5]->>'error' like 'ADMIN_ONLY%' and r->>'status' = 'applied'
     and (select box_id from chocolates where id = (c1->>'choc')::uuid) = bx2 and (select confirmed_by from box_placements where lot_id = (c1->>'choc')::uuid) = p_adm and pg_temp.line('chocolate:' || (c1->>'choc')) is null then passed := passed + 1; else failed := failed || ('V2 ' || a::text || r::text); end if;
  -- V3 a whole chocolate never goes in Rejection, OK or Loading
  a := array[pg_temp.place(s_adm, pg_temp.one('chocolate', c1->>'choc'), bx3, null), pg_temp.place(s_adm, pg_temp.one('chocolate', c1->>'choc'), bx4, null), pg_temp.place(s_adm, pg_temp.one('chocolate', c1->>'choc'), bx5, null), pg_temp.place(s_adm, pg_temp.one('chocolate', gen_random_uuid()::text), bx1, null), pg_temp.place(s_adm, '[]', bx1, null)];
  if a[1]->>'error' like 'NO_WHOLE_CHOCOLATE%' and a[2]->>'error' like 'NO_WHOLE_CHOCOLATE%' and a[3]->>'error' like 'NO_WHOLE_CHOCOLATE%' and a[4]->>'error' like 'UNKNOWN_LOT%' and a[5]->>'error' like 'NO_LOTS%' then passed := passed + 1; else failed := failed || ('V3 ' || a::text); end if;
  -- V4 a recalled issue comes back to the Laser Box, also when it was issued from Hold for Laser
  c2 := pg_temp.lot(s_sup, 'PE08', 2, 'chocolate'); j := gen_random_uuid(); perform pg_temp.issue(s_sup, s_las, j, 'chocolate', array[(c2->>'choc')::uuid], '["Separate"]', p_las);
  r := pg_temp.send(s_adm, 'laser.cancel', jsonb_build_object('job_id', j, 'reason', 'not today')); set constraints all immediate; set constraints all deferred;
  if r->>'status' = 'applied' and (select box_id = bx2 and status = 'available' from chocolates where id = (c2->>'choc')::uuid) then passed := passed + 1; else failed := failed || ('V4 ' || r::text); end if;
  -- V5 "Keep out": decided too, so it waits for no box
  c3 := pg_temp.lot(s_sup, 'PE09', 3, 'chocolate'); r := pg_temp.send(s_adm, 'box.place', jsonb_build_object('lots', pg_temp.one('chocolate', c3->>'choc'), 'reason', 'Lab inspection'));   -- 0190: out of a box needs a reason perform pg_temp.wait(s_adm);
  if r->>'status' = 'applied' and (r->'result'->>'placed')::int = 1 and (select box_id is null and last_box_id = bx1 from chocolates where id = (c3->>'choc')::uuid) and pg_temp.line('chocolate:' || (c3->>'choc')) is null then passed := passed + 1; else failed := failed || ('V5 ' || r::text); end if;
  -- V6 a packet: into the Loading Box with the PIN; the incharge cannot do it by the old way either, but may take it out
  pk := gen_random_uuid(); perform pg_temp.send(s_sup, 'box.create', jsonb_build_object('box_id', pk, 'purpose', 'packet', 'name', 'x', 'block_ids', to_jsonb(b[1:2])));
  a := array[pg_temp.send(s_sup, 'box.edit', jsonb_build_object('box_id', pk, 'in_box_id', bx5)), pg_temp.place(s_sup, pg_temp.one('packet', pk::text), bx5, p_adm)];
  if a[1]->>'error' like 'ADMIN_ONLY%' and a[2]->>'status' = 'applied' and (select in_box_id from storage_boxes where id = pk) = bx5 and pg_temp.send(s_sup, 'box.edit', jsonb_build_object('box_id', pk, 'name', 'y', 'in_box_id', bx5))->>'status' = 'applied'
     and pg_temp.send(s_sup, 'box.edit', jsonb_build_object('box_id', pk, 'in_box_id', null, 'signed_by', p_adm, 'reason', 'Re-weigh / Re-pack'))->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('V6 ' || a::text); end if;
  -- V7 right at Receive: not before it is accepted; its loose pieces get a packet of their own, in the box the Admin chose
  c4 := pg_temp.lot(s_sup, 'PE10', 4, 'chocolate'); j := gen_random_uuid(); inp := pg_temp.issue(s_sup, s_las, j, 'chocolate', array[(c4->>'choc')::uuid], '["Separate","Same Ht Facing"]', p_las); j2 := gen_random_uuid();
  r := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', j2, 'job_id', j, 'dest', 'lab', 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'separate',
      'layout_version', (select layout_version from batches where id = (c4->>'batch')::uuid), 'total_weight', 90, 'rows', (select jsonb_agg(jsonb_build_object('cell_no', g, 'before', 2.9, 'height', 2.503)) from generate_series(1, 4) g)))));
  select id into j2 from handovers where job_id = j and kind = 'laser_return' and gate is null;
  a := array[pg_temp.place(s_adm, pg_temp.one('handover', j2::text), bx5, null), pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', j2)), pg_temp.place(s_adm, pg_temp.one('handover', j2::text), bx5, null)];
  select max(e.id::text)::uuid into pk2 from storage_boxes e where e.id in (select k.box_id from blocks k join batch_cells bc on bc.block_id = k.id where bc.batch_id = (c4->>'batch')::uuid);
  if r->>'status' = 'applied' and a[1]->>'error' like 'NOT_RECEIVED_YET%' and a[2]->>'status' = 'applied' and a[3]->>'status' = 'applied' and (select purpose = 'packet' and in_box_id = bx5 from storage_boxes where id = pk2)
     and (select count(*) from blocks where box_id = pk2) = 4 then passed := passed + 1; else failed := failed || ('V7 ' || r::text || a::text); end if;

  c2 := pg_temp.lot(s_sup, 'PE12', 6, 'chocolate');
  -- N1 a moved batch: PE20/PE22-MAY03, PE20-MAY03 and PE22-MAY03 all find it; another pair does not
  update batches set ident_machine_id = (select id from machines where code = 'PE22'), ident_run = 'MAY03-26', machine_id = (select id from machines where code = 'PE20') where id = (c2->>'batch')::uuid; update cycles set machine_id = (select id from machines where code = 'PE20') where id = (c2->>'cycle')::uuid; perform pg_temp.as_(s_sup); txt := '';
  foreach txt in array array['PE20/PE22-MAY03', 'PE20/PE22 · MAY 03', 'pe20/pe22 may 3', 'PE20-MAY03', 'PE22-MAY03', 'CH · PE20/PE22-MAY03 · C1', 'CH · PE22-MAY03 · C1', 'CH PE20/PE22-MAY03'] loop
    exit when not (pe_lookup(txt)::text like '%' || (c2->>'batch') || '%'); txt := ''; end loop;
  if txt = '' and coalesce(pe_lookup('PE21-MAY03')::text || pe_lookup('PE20/PE21-MAY03')::text, '') not like '%' || (c2->>'batch') || '%' then passed := passed + 1; else failed := failed || ('N1 ' || txt || ' ' || coalesce(pe_lookup(txt)::text, '-')); end if;

  -- R1 rights: the new functions are closed to every phone
  txt := '';
  foreach j in array array[s_op, s_adm] loop
    perform pg_temp.as_(j); set local role authenticated;
    begin perform box_place('{}', now()); txt := txt || 'place '; exception when insufficient_privilege then null; end;
  end loop;
  for f in select p.oid::regprocedure fn, ro.rolname from pg_proc p, pg_roles ro where p.pronamespace = 'public'::regnamespace and ro.rolname in ('anon', 'anonymous', 'authenticated')
     and p.proname in ('vault_box', 'vault_box_no', 'vault_guard', 'box_place', 'laser_cancel_back_to_box') and has_function_privilege(ro.oid, p.oid, 'execute') loop txt := txt || f.rolname || ' ' || f.fn || ' '; end loop;
  if txt = '' then passed := passed + 1; else failed := failed || ('R1 ' || txt); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
