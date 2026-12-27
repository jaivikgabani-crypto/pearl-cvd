-- 0181: deleted cycles are not counted; a save says the numbers it made; "Already done at laser (backlog)".
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid;
  p_las uuid; p_sup uuid; p_adm uuid; p_own uuid; p_pol uuid; p_op uuid; party uuid; b uuid[];
  s_las uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid(); s_op uuid := gen_random_uuid();
  bx1 uuid; bx3 uuid; bx4 uuid; c1 jsonb; c2 jsonb; c3 jsonb; c4 jsonb; c5 jsonb; c6 jsonb; p1 jsonb; r jsonb; r2 jsonb; w jsonb; x jsonb; a jsonb[]; j uuid; pk uuid; pk2 uuid; t0 timestamptz; sd uuid; ids uuid[]; txt text; f record;
  old timestamptz := '2026-12-01 10:00+05:30'; m1 jsonb; passed int := 0; failed text[] := '{}';
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST backlog') returning id into dev;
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
  create or replace function pg_temp.as_(s uuid) returns void language plpgsql as $f$ begin perform set_config('request.headers', json_build_object('x-person-session', s)::text, true); end $f$;

  create or replace function pg_temp.old_(c jsonb) returns uuid language plpgsql as $f$
  begin perform set_config('app.importing', 'on', true); update chocolates set created_at = '2026-12-01 10:00+05:30' where id = (c->>'choc')::uuid; perform set_config('app.importing', 'off', true); return (c->>'choc')::uuid; end $f$;
  create or replace function pg_temp.back(s uuid, ch uuid, what text, dest text, adm uuid, extra jsonb default '{}', rid uuid default gen_random_uuid()) returns jsonb language sql as $f$
    select pg_temp.send(s, 'backlog.laser', jsonb_build_object('id', rid, 'chocolate_id', ch, 'outcome', what, 'destination', dest, 'signed_by', adm) || extra) $f$;

  c1 := pg_temp.lot(s_sup, 'PE07', 1, 'chocolate');
  -- B1 the save says which numbers it made
  if (c1->'log'->1->>'status') = 'applied' and exists (select 1 from jsonb_array_elements(c1->'log'->2->'result'->'created') e where e->>'t' = 'chocolates' and e->>'no' like 'CH%') then passed := passed + 1; else failed := failed || ('B1 ' || (c1->'log'->2)::text); end if;
  -- B2 too new
  r := pg_temp.back(s_adm, (c1->>'choc')::uuid, 'separated', 'batch', p_adm);
  if r->>'error' like 'TOO_NEW%' then passed := passed + 1; else failed := failed || ('B2 ' || r::text); end if;
  perform pg_temp.old_(c1);
  -- B3 only an Admin: a lab person is refused, and so is an owner's name on an Admin's phone
  r := pg_temp.back(s_op, (c1->>'choc')::uuid, 'separated', 'batch', p_op); r2 := pg_temp.back(s_own, (c1->>'choc')::uuid, 'separated', 'batch', p_own);
  if r->>'error' like 'ADMIN_ONLY%' and r2->>'status' = 'conflict' then passed := passed + 1; else failed := failed || ('B3 ' || r::text || r2::text); end if;
  -- B4 separated, batch can grow again: 4 blocks stay with it, no laser job
  r := pg_temp.back(s_adm, (c1->>'choc')::uuid, 'separated', 'batch', p_adm);
  select count(*)::text into txt from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = (c1->>'batch')::uuid and k.status = 'in_batch' and k.weight is null;
  if r->>'status' = 'applied' and txt = '4' and (select count(*) from jsonb_array_elements(r->'result'->'created') e where e->>'t' = 'blocks') = 4 and (select status from chocolates where id = (c1->>'choc')::uuid) = 'consumed'
     and not exists (select 1 from laser_job_inputs where piece_id = (c1->>'choc')::uuid) and (select output_type from cycles where id = (c1->>'cycle')::uuid) = 'pieces'
     and cycle_lasered((c1->>'cycle')::uuid) and (batch_route((c1->>'batch')::uuid)->>'backlog')::boolean then passed := passed + 1; else failed := failed || ('B4 ' || txt || ' ' || r::text); end if;
  -- B5 once only
  r := pg_temp.back(s_adm, (c1->>'choc')::uuid, 'separated', 'batch', p_adm);
  if r->>'error' like 'ALREADY_RECONCILED%' then passed := passed + 1; else failed := failed || ('B5 ' || r::text); end if;
  -- B6 the batch goes on from the pieces
  r := pg_temp.send(s_sup, 'batch.continue', jsonb_build_object('id', gen_random_uuid(), 'batch_id', c1->>'batch', 'total_weight', 50, 'heights', '{"1":3,"2":3,"3":3,"4":3}'::jsonb, 'photos', pg_temp.photo()));
  if r->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('B6 ' || r::text); end if;
  -- B7 completed batch, seed removed: blocks and their seeds go to free stock; a piece that moved on is left alone
  c2 := pg_temp.lot(s_sup, 'PE08', 2, 'chocolate'); perform pg_temp.old_(c2); update batches set status = 'completed' where id = (c2->>'batch')::uuid;
  update seeds set status = 'available' where id = (c2->'seeds'->>0)::uuid;
  perform pg_temp.as_(s_adm); x := backlog_laser_info((c2->>'choc')::uuid);
  r := pg_temp.back(s_adm, (c2->>'choc')::uuid, 'seed_removed', 'stock', p_adm);
  select count(*)::text into txt from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = (c2->>'batch')::uuid and k.status = 'available' and k.seed_separated;
  if x->>'destination' = 'stock' and r->>'status' = 'applied' and txt = '3' and (r->'result'->>'left_alone')::int = 1 and jsonb_array_length(r->'result'->'made') = 6
     and (select count(*) from seeds where id in (select (v)::uuid from jsonb_array_elements_text(c2->'seeds') v) and status = 'available') = 4 then passed := passed + 1; else failed := failed || ('B7 ' || txt || ' ' || r::text || x::text); end if;
  -- B8 sliced: N new seeds, nothing of a block left, the batch is closed
  c3 := pg_temp.lot(s_sup, 'PE09', 3, 'chocolate'); perform pg_temp.old_(c3);
  r := pg_temp.back(s_adm, (c3->>'choc')::uuid, 'sliced', 'batch', p_adm); r2 := pg_temp.back(s_adm, (c3->>'choc')::uuid, 'sliced', 'batch', p_adm, '{"seeds":5,"total_ct":12.5,"height":0.4}');
  if r->>'error' like 'SEED_COUNT_REQUIRED%' and r2->>'status' = 'applied' and (select count(*) from seeds where from_batch_id = (c3->>'batch')::uuid and origin = 'slice' and status = 'available') = 5
     and (select count(*) from jsonb_array_elements(r2->'result'->'created') e where e->>'t' = 'seeds') = 5 and (select status from batches where id = (c3->>'batch')::uuid) = 'completed'
     and exists (select 1 from weighed_lots where source = 'backlog' and ct = 12.5) then passed := passed + 1; else failed := failed || ('B8 ' || r::text || r2::text); end if;
  -- B9 a Final cycle: the pieces go to Final stock
  c4 := pg_temp.lot(s_sup, 'PE10', 4, 'chocolate'); perform pg_temp.old_(c4); update cycles set is_final = true where id = (c4->>'cycle')::uuid;
  r := pg_temp.back(s_adm, (c4->>'choc')::uuid, 'separated', 'final', p_adm);
  if r->>'status' = 'applied' and (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = (c4->>'batch')::uuid and k.status = 'finished') = 4 then passed := passed + 1; else failed := failed || ('B9 ' || r::text); end if;
  -- B10 a real laser job and a growing batch are refused; a changed destination saves nothing
  c5 := pg_temp.lot(s_sup, 'PE11', 5, 'chocolate'); perform pg_temp.old_(c5);
  r2 := pg_temp.back(s_adm, (c5->>'choc')::uuid, 'separated', 'stock', p_adm);
  j := gen_random_uuid(); perform pg_temp.issue(s_sup, s_las, j, 'chocolate', array[(c5->>'choc')::uuid], '["Same Ht Facing"]', p_las);
  r := pg_temp.back(s_adm, (c5->>'choc')::uuid, 'separated', 'batch', p_adm);
  if r->>'error' like 'ON_A_LASER_JOB%' and r2->>'error' like 'BACKLOG_CHANGED%' then passed := passed + 1; else failed := failed || ('B10 ' || r::text || r2::text); end if;
  -- B11 a deleted cycle is not a finished one
  c6 := pg_temp.lot(s_sup, 'PE12', 6, 'chocolate'); perform set_config('app.importing', 'on', true); update cycles set deleted_at = now() where id = (c6->>'cycle')::uuid; perform set_config('app.importing', 'off', true);
  x := floor_batch_json((c6->>'batch')::uuid);
  if (x->>'cycles_done')::int = 0 and x->'last_cycle' = 'null'::jsonb and x->'route' = 'null'::jsonb then passed := passed + 1; else failed := failed || ('B11 ' || (x - 'cells')::text); end if;
  -- B12 closed to everyone but what is granted
  if not has_function_privilege('authenticated', 'backlog_laser_save(jsonb,timestamptz)', 'execute') and not has_function_privilege('anon', 'backlog_laser_list(text,int)', 'execute')
     and has_function_privilege('authenticated', 'backlog_laser_list(text,int)', 'execute') and not has_table_privilege('authenticated', 'backlog_laser', 'select') then passed := passed + 1; else failed := failed || 'B12'; end if;
  -- B13 the list is the Admin's
  perform pg_temp.as_(s_adm); x := backlog_laser_list('PE');
  perform pg_temp.as_(s_op); begin perform backlog_laser_list(); txt := 'open'; exception when others then txt := 'closed'; end;
  if x ? 'rows' and txt = 'closed' then passed := passed + 1; else failed := failed || ('B13 ' || txt || x::text); end if;

  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' || ');
end $$;
