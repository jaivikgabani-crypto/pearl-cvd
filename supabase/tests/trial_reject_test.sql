-- 0209: what comes out of a trial run is REJECT again, until an Admin or the Owner releases it.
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
  create or replace function pg_temp.lot(s uuid, m_code text, tag int, res text, trial boolean) returns jsonb language plpgsql as $f$
  declare m uuid := (select id from machines where code = m_code); site uuid := (select id from sites where code = 'MASMA'); sd uuid[]; bat uuid := gen_random_uuid(); cyc uuid := gen_random_uuid(); rid uuid := gen_random_uuid(); e jsonb; o jsonb := '[]';
  begin
    with y as (insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) select 'TEST/W/' || tag || '/' || g, '19998' || tag || '000' || g, site, 1.2, 10, 10, 0.8, 'available' from generate_series(1, 4) g returning id, seed_no)
      select array_agg(id order by seed_no) into sd from y;
    insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status)
      values (rid, m, site, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed');
    update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = m;
    e := pg_temp.send(s, 'batch.load', jsonb_build_object('batch_id', bat, 'machine_id', m, 'seed_size', 10, 'holder_size', 80, 'trial', trial, 'cells', (select jsonb_agg(jsonb_build_object('cell_no', g, 'row', 4, 'col', g, 'piece_type', 'seed', 'piece_id', sd[g])) from generate_series(1, 4) g)), '298 hours'); o := o || e;
    if res = 'loaded' then return jsonb_build_object('batch', bat, 'seeds', to_jsonb(sd), 'log', o); end if;
    e := pg_temp.send(s, 'cycle.start', jsonb_build_object('cycle_id', cyc, 'machine_id', m, 'start_at', now() - interval '297 hours', 'photos', pg_temp.photo()), '297 hours'); o := o || e;
    e := pg_temp.send(s, 'cycle.end', jsonb_build_object('cycle_id', cyc, 'end_at', now() - interval '100 hours', 'reason_id', (select id from closure_reasons where name = 'Duration Completed'), 'free_machine', true,
      'heights', '[{"cell_no":1,"final":3.0},{"cell_no":2,"final":3.1},{"cell_no":3,"final":3.2},{"cell_no":4,"final":3.2}]'::jsonb, 'is_final', false, 'photos', pg_temp.photo())
      || case when res = 'pieces' then '{"result":"pieces","pieces_weight":80}'::jsonb else '{"chocolate":{"weight":100,"length":70,"width":70,"height":3.1}}'::jsonb end); o := o || e;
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
  create or replace function pg_temp.laser(s uuid, typ text, pc uuid, procs jsonb, to_p uuid, j uuid default gen_random_uuid()) returns jsonb language sql as $f$
    select pg_temp.send(s, 'laser.issue', jsonb_build_object('job_id', j, 'operation', 'facing', 'person_id', to_p, 'processes', procs, 'taken_by', to_p, 'total_ct', 10,
      'pieces', jsonb_build_array(jsonb_build_object('piece_type', typ, 'piece_id', pc, 'input_id', gen_random_uuid())))) $f$;
  create or replace function pg_temp.as_(s uuid) returns void language plpgsql as $f$ begin perform set_config('request.headers', json_build_object('x-person-session', s)::text, true); end $f$;

  -- two runs of separate pieces: one a trial run, one not
  c1 := pg_temp.lot(s_sup, 'PE07', 1, 'pieces', true); c2 := pg_temp.lot(s_sup, 'PE08', 2, 'pieces', false);
  ids := array(select coalesce(block_id, seed_id) from batch_cells where batch_id = (c1->>'batch')::uuid order by cell_no);
  perform pg_temp.as_(s_adm);
  -- T1 every piece of the trial run is REJECT; the other run's are not; the floor list says which
  if cardinality(ids) = 4 and (select bool_and(box_piece_state(z) = 'reject') from unnest(ids) z)
     and not exists (select 1 from batch_cells where batch_id = (c2->>'batch')::uuid and trial_reject(coalesce(block_id, seed_id)))
     and (select count(*) from jsonb_array_elements_text(floor_pieces()->'trial_reject') e where e::uuid = any(ids)) = 4
     and jsonb_array_length(floor_pieces()->'trial_reject') = 4 and jsonb_array_length(trial_reject_list()) = 4 then passed := passed + 1; else failed := failed || ('T1 ' || (c1->'log')::text || floor_pieces()::text); end if;
  -- T11 "To put in box" sends the trial run's pieces to the Rejection Box, the other run's where it did before
  w := box_waiting();
  if (select e->>'to_box' from jsonb_array_elements(w->'lots') e where e->>'key' = 'pieces:' || (c1->>'cycle')) = (select box_no from storage_boxes where id = bx3)
     and (select e->>'to_box' from jsonb_array_elements(w->'lots') e where e->>'key' = 'pieces:' || (c2->>'cycle')) = 'BOX-1' then passed := passed + 1; else failed := failed || ('T11 ' || w::text); end if;
  update blocks set status = 'available' where id = any(ids);   -- out of their batch, loose in stock
  -- T2 not to the laser as good stock, and nothing is kept of the refused save
  r := pg_temp.laser(s_sup, 'block', ids[1], '["Same Ht Facing"]', p_las, '00000000-0000-4000-8000-000000000209');
  if r->>'error' like 'TRIAL_REJECT%' and not exists (select 1 from laser_job_inputs where piece_id = ids[1]) then passed := passed + 1; else failed := failed || ('T2 ' || r::text); end if;
  -- T3 not into a production batch; into another trial run it goes
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = (select id from checklist_runs where status = 'completed' limit 1) where machine_id = (select id from machines where code = 'PE09');
  w := jsonb_build_object('batch_id', gen_random_uuid(), 'machine_id', (select id from machines where code = 'PE09'), 'seed_size', 10, 'holder_size', 80,
        'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 4, 'col', 1, 'piece_type', 'block', 'piece_id', ids[1])));
  r := pg_temp.send(s_sup, 'batch.load', w);
  r2 := pg_temp.send(s_sup, 'batch.load', w || '{"trial":true}');
  if r->>'error' like 'TRIAL_REJECT%' and r2->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('T3 ' || r::text || r2::text); end if;
  declare cells jsonb; c2b uuid := (c2->>'batch')::uuid; held batch_cells;
  begin
  -- T12 nor put back on the row it had there before: it went to a trial run in between
    select * into held from batch_cells where batch_id = c2b and cell_no = 1;
    set local session_replication_role = replica;   -- the past, written as it was: held days ago, then loaded in a trial run
    update batch_cells set held_at_cycle = 2, released_at = now() - interval '1 day', released_to = 'stock', created_at = now() - interval '200 hours' where id = held.id;
    set local session_replication_role = origin;
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_height) values ((c1->>'batch')::uuid, 9, 6, 6, 'block', held.block_id, 3);
    update blocks set status = 'available' where id = held.block_id;
    r := pg_temp.send(s_sup, 'batch.pieces', jsonb_build_object('batch_id', c2b, 'op', 'add', 'piece_type', 'block', 'piece_id', held.block_id, 'row', 7, 'col', 1, 'x', -30, 'y', 30,
      'layout_version', (select layout_version from batches where id = c2b)));
    if r->>'error' like 'TRIAL_REJECT (' || (select block_no from blocks where id = held.block_id) || ' %' and (select held_at_cycle from batch_cells where id = held.id) = 2 then passed := passed + 1; else failed := failed || ('T12 ' || r::text); end if;
  -- T13 not into a production batch as the top-up of its next cycle (batch.next)
    select jsonb_agg(jsonb_build_object('piece_id', coalesce(block_id, seed_id), 'row', 4, 'col', cell_no, 'x', cell_no * 11 - 30, 'y', 0)) into cells from batch_cells where batch_id = c2b;
    cells := cells || jsonb_build_object('piece_id', ids[2], 'row', 4, 'col', 5, 'x', 25, 'y', 0);
    r := pg_temp.send(s_sup, 'batch.next', jsonb_build_object('id', gen_random_uuid(), 'batch_id', c2b, 'layout_version', (select layout_version from batches where id = c2b), 'total_weight', 100, 'photos', pg_temp.photo(),
      'heights', (select jsonb_object_agg(y->>'piece_id', 3.0) from jsonb_array_elements(cells) y), 'add', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', ids[2])), 'cells', cells, 'holder_size', 80,
      'layout', jsonb_build_object('rows', '[8,8,8,8,8,8,8,8]'::jsonb, 'size', 10, 'off', '[]'::jsonb)));
    if r->>'error' like 'TRIAL_REJECT (' || (select block_no from blocks where id = ids[2]) || ' %' and not exists (select 1 from batch_cells where batch_id = c2b and block_id = ids[2]) then passed := passed + 1; else failed := failed || ('T13 ' || r::text); end if;
    end;
  -- T4 a trial chocolate is separated, never faced; what is cut from it stays REJECT
  c3 := pg_temp.lot(s_sup, 'PE10', 3, 'chocolate', true);
  r := pg_temp.laser(s_sup, 'chocolate', (c3->>'choc')::uuid, '["Separate","Same Ht Facing"]', p_las);
  j := gen_random_uuid(); r2 := pg_temp.laser(s_sup, 'chocolate', (c3->>'choc')::uuid, '["Separate"]', p_las, j);
  insert into blocks(block_no, barcode, site_id, chocolate_id, weight, height, status) values ('TEST/T/CUT', '3999999209', masma, (c3->>'choc')::uuid, 5, 2, 'available') returning id into sd;
  insert into seeds(seed_no, barcode, site_id, from_block_id, weight, height, status) values ('TEST/T/SL', '1999999209', masma, sd, 1, 0.5, 'available') returning id into pk;
  if r->>'error' like 'TRIAL_REJECT%' and r2->>'status' = 'applied' and trial_reject(sd) and trial_reject(pk) then passed := passed + 1; else failed := failed || ('T4 ' || r::text || r2::text); end if;
  -- T5 only the Rejection Box takes it
  r := pg_temp.send(s_adm, 'box.put', jsonb_build_object('box_id', bx4, 'block_ids', jsonb_build_array(ids[2])));
  r2 := pg_temp.send(s_adm, 'box.put', jsonb_build_object('box_id', bx3, 'block_ids', jsonb_build_array(ids[2])));
  if r->>'error' like 'BOX_RULE%' and r2->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('T5 ' || r::text || r2::text); end if;
  -- T6 released only by an Admin's PIN or the Owner, with a reason; then it is ordinary stock
  w := jsonb_build_object('release_id', gen_random_uuid(), 'piece_ids', jsonb_build_array(ids[3]));
  a := array[pg_temp.send(s_sup, 'trial.release', w || '{"reason":"checked"}'), pg_temp.send(s_adm, 'trial.release', w),
             pg_temp.send(s_sup, 'trial.release', w || jsonb_build_object('reason', 'checked', 'signed_by', p_own)), pg_temp.send(s_adm, 'trial.release', w || '{"reason":"checked, good"}')];
  perform pg_temp.as_(s_sup); r := pg_temp.laser(s_sup, 'block', ids[3], '["Same Ht Facing"]', p_las);
  if a[1]->>'error' like 'ADMIN_ONLY%' and a[2]->>'error' like 'REASON_REQUIRED%' and a[3]->>'error' like 'ADMIN_ONLY%' and a[4]->>'status' = 'applied' and not trial_reject(ids[3])
     and coalesce(r->>'error', '') not like 'TRIAL_REJECT%' and exists (select 1 from trial_releases where piece_id = ids[3] and released_by = p_adm)
     and exists (select 1 from piece_events where piece_id = ids[3] and event_type = 'trial_released') then passed := passed + 1; else failed := failed || ('T6 ' || a::text || r::text); end if;
  -- T7 the Owner releases too
  r := pg_temp.send(s_own, 'trial.release', jsonb_build_object('release_id', gen_random_uuid(), 'reason', 'owner ok', 'piece_ids', jsonb_build_array(ids[4])));
  if r->>'status' = 'applied' and not trial_reject(ids[4]) then passed := passed + 1; else failed := failed || ('T7 ' || r::text); end if;
  -- T8 polish, Owner issue and the hold audit's OK are refused too
  j2 := gen_random_uuid(); insert into polish_jobs(id, job_no, site_id, batch_id, status, issued_at) values (j2, 'TEST/PJ', masma, (c1->>'batch')::uuid, 'issued', now());
  insert into polish_job_pieces(job_id, cell_id, cell_no, piece_id, piece_no) select j2, id, cell_no, block_id, 'TEST/P' from batch_cells where batch_id = (c1->>'batch')::uuid and block_id = ids[2];
  txt := '';
  begin perform trial_guard('polish.issue', jsonb_build_object('job_id', j2)); txt := 'polish '; exception when raise_exception then null; end;
  insert into parties(name, kind) values ('TEST O', 'owner') returning id into party;
  insert into owner_issues(id, issue_no, site_id, party_id) values (j2, 'TEST/OI', masma, party);
  insert into owner_issue_pieces(issue_id, piece_type, piece_id, piece_no) values (j2, 'block', ids[2], 'TEST/P');
  begin perform trial_guard('owner.issue', jsonb_build_object('issue_id', j2)); txt := txt || 'owner '; exception when raise_exception then null; end;
  insert into hold_handovers(id, site_id, proposed_by, proposed_at, proposed_ct) values (j2, masma, p_sup, now(), 1);
  insert into hold_handover_pieces(handover_id, cell_id, batch_id, piece_type, piece_id, piece_no, proposed, final) select j2, id, batch_id, 'block', block_id, 'TEST/P', 'OK', 'OK' from batch_cells where batch_id = (c1->>'batch')::uuid and block_id = ids[2];
  begin perform trial_guard('hold.audit', jsonb_build_object('handover_id', j2)); txt := txt || 'audit '; exception when raise_exception then null; end;
  if txt = '' then passed := passed + 1; else failed := failed || ('T8 ' || txt); end if;
  -- T9 an older "Trial run" of good stock keeps its pieces; one made from the Rejection Box counts whenever it was made
  update batches set created_at = (select started_at from trial_rule_start) - interval '1 day' where id in ((c1->>'batch')::uuid, null::uuid);
  txt := case when trial_counts((c1->>'batch')::uuid) then 'old ' else '' end;
  update batches set from_reject = true where id = (c1->>'batch')::uuid;
  if txt = '' and trial_counts((c1->>'batch')::uuid) and not trial_counts((c2->>'batch')::uuid) then passed := passed + 1; else failed := failed || ('T9 ' || txt); end if;
  -- T10 closed to every phone; the releases are kept
  txt := '';
  select string_agg(p.proname || ' ' || ro.rolname, ' ') into txt from pg_proc p, pg_roles ro where p.pronamespace = 'public'::regnamespace and ro.rolname in ('anon', 'anonymous', 'authenticated')
     and p.proname like 'trial\_%' and p.proname not in ('trial_batch_ids', 'trial_reject_list') and has_function_privilege(ro.oid, p.oid, 'execute');
  begin delete from trial_releases; txt := coalesce(txt, '') || ' deleted'; exception when raise_exception then null; end;
  if coalesce(txt, '') = '' then passed := passed + 1; else failed := failed || ('T10 ' || txt); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
