-- 0149: Admin result correction, Final approval, owner read-only, deny by default, boxes right, shared laser handover, staff list, dashboard use.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
create or replace function pg_temp.push(k text, sess uuid, p jsonb, at timestamptz default now()) returns jsonb language sql as $$
  select sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'person_session_id', sess, 'device_time', at, 'payload', p)))->0 $$;
create or replace function pg_temp.mk(m text, bat uuid, cyc uuid, sess uuid, seeds uuid[], h0 numeric) returns void language plpgsql as $$
declare mach uuid := (select id from machines where code = m); rid uuid := gen_random_uuid(); r jsonb; begin
  r := pg_temp.push('batch.load', sess, jsonb_build_object('batch_id', bat, 'machine_id', mach, 'seed_size', 10, 'holder_size', 80, 'cells',
    (select jsonb_agg(jsonb_build_object('cell_no', n, 'row', 4, 'col', 3 + n, 'piece_type', 'seed', 'piece_id', s)) from unnest(seeds) with ordinality x(s, n))), now() - h0 * interval '1 hour');
  if r->>'status' <> 'applied' then raise exception 'load %', r; end if;
  r := pg_temp.push('cycle.start', sess, jsonb_build_object('cycle_id', cyc, 'machine_id', mach, 'start_at', now() - h0 * interval '1 hour',
    'photos', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/1.jpg'))), now() - h0 * interval '1 hour');
  if r->>'status' <> 'applied' then raise exception 'start %', r; end if; end $$;
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; op uuid; sup uuid; l1 uuid; l2 uuid; adm uuid; own uuid; vw uuid;
  s_op uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_l1 uuid := gen_random_uuid(); s_l2 uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_vw uuid := gen_random_uuid();
  sd uuid[] := array[]::uuid[]; x uuid; i int; r jsonb; snap jsonb; b1 uuid := gen_random_uuid(); c1 uuid := gen_random_uuid(); b2 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid();
  c12 uuid := gen_random_uuid(); rs uuid := (select id from closure_reasons where active order by name limit 1); rs2 uuid := (select id from closure_reasons where active order by name desc limit 1);
  passed int := 0; failed text[] := '{}'; c cycles; ch chocolates; ov uuid := gen_random_uuid(); j uuid := gen_random_uuid(); ph jsonb; rid uuid; p1 uuid := (select id from machines where code = 'PE07');
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST edit phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Op', 'operator', masma) returning id into op;
  insert into people(name, role, home_site_id) values ('TEST Sup', 'supervisor', masma) returning id into sup;
  insert into people(name, role, home_site_id) values ('TEST Laser Day', 'laser', masma) returning id into l1;
  insert into people(name, role, home_site_id) values ('TEST Laser Night', 'laser', masma) returning id into l2;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into own;
  insert into people(name, role, home_site_id) values ('TEST Viewer', 'viewer', masma) returning id into vw;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) select s, p, dev, now() - interval '400 hours', now() + interval '1 hour'
    from (values (s_op, op), (s_sup, sup), (s_l1, l1), (s_l2, l2), (s_adm, adm), (s_own, own), (s_vw, vw)) v(s, p);
  for i in 1..4 loop
    insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('TEST/E/' || i, '199999990' || i, masma, 1.0, 10, 10, 0.37, 'available') returning id into x; sd := sd || x; end loop;
  for x in select id from machines where code in ('PE07', 'PE09') loop
    rid := gen_random_uuid();
    insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status)
    values (rid, x, masma, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed');
    insert into checklist_run_steps(run_id, step_id, step_no, done_by, done_at) values (rid, (select id from checklist_steps where step_no = 1 limit 1), 1, op, now() - interval '299 hours');
    update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = x; end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  ph := jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/2.jpg'));

  -- T1 the P1120 case: an operator marks cycle 1 (0.52 mm, separate pieces) Final → saved, not locked: a request; the batch still waits for its next cycle
  perform pg_temp.mk('PE07', b1, c1, s_op, sd[1:2], 100);
  r := pg_temp.push('reading.add', s_op, jsonb_build_object('reading_id', gen_random_uuid(), 'machine_id', p1, 'power', 5, 'record_type', 'hourly', 'taken_at', now() - interval '90 hours', 'remark', '1 pcs crack', 'photos', ph), now() - interval '90 hours');
  r := pg_temp.push('reading.add', s_op, jsonb_build_object('reading_id', gen_random_uuid(), 'machine_id', p1, 'power', 5, 'record_type', 'hourly', 'taken_at', now() - interval '80 hours', 'remark', 'pcs ok', 'photos', ph), now() - interval '80 hours');
  snap := floor_snapshot();
  if snap #>> '{machines}' like '%1 pcs crack%' and exists (select 1 from jsonb_array_elements(snap->'machines') m where m->>'code' = 'PE07' and m #>> '{cycle,defect_remarks,0,remark}' = '1 pcs crack'
       and m #>> '{checklist_signed,0,by}' = 'TEST Op') then passed := passed + 1; else failed := failed || 'T1a snapshot crack / signer'::text; end if;
  r := pg_temp.push('cycle.end', s_op, jsonb_build_object('cycle_id', c1, 'end_at', now() - interval '72.4 hours', 'reason_id', rs, 'result', 'pieces', 'pieces_weight', 2.5, 'is_final', true, 'free_machine', true,
        'heights', '[{"cell_no":1,"final":0.5},{"cell_no":2,"final":0.54}]'::jsonb, 'photos', ph), now() - interval '72 hours');
  select * into c from cycles where id = c1; snap := floor_snapshot();
  if r->>'status' = 'applied' and (r #>> '{result,final_pending}')::boolean and not c.is_final and c.final_requested_by = op and (select status from batches where id = b1) = 'growing'
     and exists (select 1 from jsonb_array_elements(snap->'batches') b where b->>'id' = b1::text and (b #>> '{last_cycle,final_pending}')::boolean)
     and snap #>> '{final_requests,0,by}' = 'TEST Op' and (snap #>> '{final_requests,0,avg_final}')::numeric = 0.52 then passed := passed + 1; else failed := failed || ('T1 ' || r::text); end if;

  -- T2 only an admin decides; keep → the batch is free for cycle 2, the decision is logged
  r := pg_temp.push('final.keep', s_op, jsonb_build_object('cycle_id', c1));
  if r->>'error' like 'ADMIN_ONLY%' then passed := passed + 1; else failed := failed || ('T2a ' || r::text); end if;
  r := pg_temp.push('final.keep', s_adm, jsonb_build_object('cycle_id', c1));
  if r->>'status' = 'applied' and (select final_requested_at is null and not is_final from cycles where id = c1) and jsonb_array_length(floor_snapshot()->'final_requests') = 0 then passed := passed + 1; else failed := failed || ('T2 ' || r::text); end if;

  -- T3 "Mark batch finished" by a shift incharge asks too; approve with the admin PIN on their phone (final_approved_by) → finished pieces
  r := pg_temp.push('batch.finish', s_sup, jsonb_build_object('batch_id', b1));
  if (r #>> '{result,final_pending}')::boolean and not (select is_final from cycles where id = c1) then passed := passed + 1; else failed := failed || ('T3a ' || r::text); end if;
  r := pg_temp.push('final.approve', s_sup, jsonb_build_object('cycle_id', c1, 'final_approved_by', adm));
  if (select is_final from cycles where id = c1) and (select status from batches where id = b1) = 'completed'
     and (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = b1 and k.status = 'finished') = 2 then passed := passed + 1; else failed := failed || ('T3 ' || r::text); end if;

  -- T4 edit result: only a plain admin, with a reason
  r := pg_temp.push('result.edit', s_own, jsonb_build_object('cycle_id', c1, 'reason', 'x', 'is_final', false));
  if r->>'error' like 'OWNER_READ_ONLY%' then passed := passed + 1; else failed := failed || ('T4a ' || r::text); end if;
  r := pg_temp.push('result.edit', s_sup, jsonb_build_object('cycle_id', c1, 'reason', 'x', 'is_final', false));
  if r->>'error' like 'NOT_ALLOWED%' then passed := passed + 1; else failed := failed || ('T4b ' || r::text); end if;
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('cycle_id', c1, 'reason', ' ', 'is_final', false));
  if r->>'error' like 'REASON_REQUIRED%' then passed := passed + 1; else failed := failed || ('T4c ' || r::text); end if;

  -- T5 Final off + heights + weight + reason in one save; every figure follows; before / after kept
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('override_id', ov, 'cycle_id', c1, 'reason', 'Marked Final by mistake', 'is_final', false, 'output_weight', 2.8, 'end_reason_id', rs2,
        'heights', '[{"cell_no":1,"final":0.6},{"cell_no":2,"final":0.7}]'::jsonb));
  select * into c from cycles where id = c1;
  if r->>'status' = 'applied' and not c.is_final and c.avg_growth = 0.65 and c.net_height = 0.28 and c.avg_growth_rate = round(0.28 * 1000 / c.run_hours, 2) and c.max_growth_rate = round(0.33 * 1000 / c.run_hours, 2)
     and c.mkb_pct = 2.8 and c.net_weight = 0.8 and c.end_reason_id = rs2 and (select status from batches where id = b1) = 'growing'
     and (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = b1 and k.status = 'in_batch' and k.height in (0.6, 0.7)) = 2 then passed := passed + 1;
  else failed := failed || ('T5 ' || r::text || row_to_json(c)::text); end if;
  reset role;
  if (select old_value #>> '{heights,1}' = '0.50' and (new_value->>'avg_final_height')::numeric = 0.65 and reason = 'Marked Final by mistake' and person_id = adm from admin_overrides where id = ov)
    then passed := passed + 1; else failed := failed || 'T5b log'::text; end if;
  set local role authenticated;
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('override_id', ov, 'cycle_id', c1, 'reason', 'again', 'output_weight', 99));   -- the same save sent twice
  if (r #>> '{result,already}')::boolean and (select output_weight from cycles where id = c1) = 2.8 then passed := passed + 1; else failed := failed || ('T5c ' || r::text); end if;
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  r := batch_result((select batch_no from batches where id = b1));
  if r #>> '{cycles,0,edits,0,reason}' = 'Marked Final by mistake' and r #>> '{cycles,0,edits,0,by}' = 'TEST Admin' and r #>> '{cycles,0,output}' = 'pieces' then passed := passed + 1; else failed := failed || ('T5d ' || (r #> '{cycles,0}')::text); end if;

  -- T6 separate → chocolate → separate → chocolate: the same CH number comes back; the pieces keep their block numbers
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('cycle_id', c1, 'reason', 'It was one chocolate', 'output', 'chocolate'));
  select * into ch from chocolates where id = (select output_chocolate_id from cycles where id = c1);
  if r->>'status' = 'applied' and ch.status = 'available' and ch.weight = 2.8 and ch.height = 0.65 then passed := passed + 1; else failed := failed || ('T6a ' || r::text); end if;
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('cycle_id', c1, 'reason', 'No, separate', 'output', 'pieces'));
  if (select output_type = 'pieces' and output_chocolate_id is null from cycles where id = c1) and (select status = 'consumed' and deleted_at is not null from chocolates where id = ch.id) then passed := passed + 1; else failed := failed || ('T6b ' || r::text); end if;
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('cycle_id', c1, 'reason', 'Chocolate after all', 'output', 'chocolate', 'output_weight', 2.9));
  if (select output_chocolate_id from cycles where id = c1) = ch.id and (select status = 'available' and deleted_at is null and current_weight = 2.9 from chocolates where id = ch.id) then passed := passed + 1; else failed := failed || ('T6c ' || r::text); end if;

  -- T7 cycle 2 is running: Final and Chocolate / Separate are locked, the weight still corrects what went in
  reset role; update machine_state set state = 'available', checklist_run_id = (select id from checklist_runs where machine_id = p1 order by started_at desc limit 1) where machine_id = p1; set local role authenticated;
  r := pg_temp.push('cycle.start', s_op, jsonb_build_object('cycle_id', c12, 'machine_id', p1, 'batch_id', b1, 'start_at', now() - interval '60 hours', 'photos', ph), now() - interval '60 hours');
  if r->>'status' <> 'applied' then failed := failed || ('T7 start ' || r::text); end if;
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('cycle_id', c1, 'reason', 'x', 'is_final', true));
  if r->>'error' like 'FINAL_LOCKED (Cycle 2%' then passed := passed + 1; else failed := failed || ('T7a ' || r::text); end if;
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('cycle_id', c1, 'reason', 'x', 'output', 'pieces', 'output_weight', 5));
  if r->>'error' like 'OUTPUT_LOCKED%' and (select output_weight from cycles where id = c1) = 2.9 then passed := passed + 1; else failed := failed || ('T7b ' || r::text); end if;
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('cycle_id', c1, 'reason', 'x', 'end_at', now() - interval '50 hours'));
  if r->>'error' like 'END_AFTER_NEXT_START%' then passed := passed + 1; else failed := failed || ('T7c ' || r::text); end if;
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('cycle_id', c1, 'reason', 'end time wrong', 'end_at', now() - interval '70 hours', 'heights', '[{"cell_no":1,"final":0.65}]'::jsonb));
  select * into c from cycles where id = c1;
  if r->>'status' = 'applied' and abs(c.run_hours - 30) < 0.03 and c.avg_growth = 0.68 and (select min(start_height) from cycle_cell_heights where cycle_id = c12) = 0.65 then passed := passed + 1; else failed := failed || ('T7d ' || r::text || c.run_hours); end if;

  -- T8 an Admin PIN at Result locks Final at once and is logged
  perform pg_temp.mk('PE09', b2, c2, s_op, sd[3:4], 60);
  r := pg_temp.push('cycle.end', s_op, jsonb_build_object('cycle_id', c2, 'end_at', now() - interval '10 hours', 'reason_id', rs, 'result', 'chocolate', 'is_final', true, 'final_approved_by', adm, 'free_machine', true,
        'chocolate', '{"weight": 6, "height": 3.2}'::jsonb, 'heights', '[{"cell_no":1,"final":3.1},{"cell_no":2,"final":3.3}]'::jsonb, 'photos', ph), now() - interval '10 hours');
  if (select is_final from cycles where id = c2) and not (r->'result' ? 'final_pending') and jsonb_array_length(cycle_feed(c2)->'overrides') = 1 then passed := passed + 1; else failed := failed || ('T8 ' || r::text); end if;
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('cycle_id', c2, 'reason', 'weighed again', 'output_weight', 6.2));
  if (select weight = 6.2 and current_weight = 6.2 from chocolates where id = (select output_chocolate_id from cycles where id = c2)) then passed := passed + 1; else failed := failed || ('T8b ' || r::text); end if;

  -- T8c Final off and on again for a chocolate: the pieces inside go back into the batch, then into the chocolate again, never "finished" on their own
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('cycle_id', c2, 'reason', 'not final', 'is_final', false));
  if (select status from batches where id = b2) = 'growing' and (select count(*) from seeds where id = any(sd[3:4]) and status = 'in_batch' and grow_count = 0) = 2 then passed := passed + 1; else failed := failed || ('T8c ' || r::text); end if;
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('cycle_id', c2, 'reason', 'final after all', 'is_final', true));
  if (select status from batches where id = b2) = 'completed' and (select count(*) from seeds where id = any(sd[3:4]) and status = 'consumed' and grow_count = 1) = 2 then passed := passed + 1; else failed := failed || ('T8d ' || r::text); end if;

  -- T9 laser team: Day is named, Night accepts with their own PIN; an operator cannot; the board says who accepted
  select * into ch from chocolates where id = (select output_chocolate_id from cycles where id = c2);
  r := pg_temp.push('laser.issue', s_adm, jsonb_build_object('job_id', j, 'operation', 'pkt', 'processes', '["Separate"]'::jsonb, 'person_id', l1, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'chocolate', 'piece_id', ch.id))));
  if r->>'status' <> 'applied' then failed := failed || ('T9 issue ' || r::text); end if;
  r := pg_temp.push('handover.confirm', s_op, jsonb_build_object('id', j));
  if r->>'error' like 'ONLY_RECEIVER%' then passed := passed + 1; else failed := failed || ('T9a ' || r::text); end if;
  perform set_config('request.headers', json_build_object('x-person-session', s_l2)::text, true);
  if exists (select 1 from jsonb_array_elements(my_handovers()->'pending') h where h->>'id' = j::text and (h->>'mine')::boolean and not (h->>'to_me')::boolean) then passed := passed + 1; else failed := failed || 'T9b not actionable'::text; end if;
  r := pg_temp.push('handover.confirm', s_l2, jsonb_build_object('id', j));
  if (select done_by from handovers where id = j) = l2 and laser_snapshot() #>> array['accepted', j::text, 'by'] = 'TEST Laser Night' then passed := passed + 1; else failed := failed || ('T9c ' || r::text); end if;
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('cycle_id', c2, 'reason', 'x', 'output_weight', 6.5));
  if r->>'error' like 'WEIGHT_LOCKED%' then passed := passed + 1; else failed := failed || ('T9d ' || r::text); end if;
  r := pg_temp.push('result.edit', s_adm, jsonb_build_object('cycle_id', c2, 'reason', 'x', 'output', 'pieces'));
  if r->>'error' like 'OUTPUT_LOCKED%' then passed := passed + 1; else failed := failed || ('T9e ' || r::text); end if;

  -- T10 write gates: unknown kinds, the owner, boxes
  r := pg_temp.push('nonsense.kind', s_adm, '{}'::jsonb);
  if r->>'error' like 'UNKNOWN_KIND%' then passed := passed + 1; else failed := failed || ('T10a ' || r::text); end if;
  r := pg_temp.push('reading.add', s_own, jsonb_build_object('reading_id', gen_random_uuid(), 'machine_id', p1, 'power', 5));
  if r->>'error' like 'OWNER_READ_ONLY%' then passed := passed + 1; else failed := failed || ('T10b ' || r::text); end if;
  r := pg_temp.push('box.create', s_vw, '{}'::jsonb);
  if r->>'error' like 'NOT_ALLOWED%' then passed := passed + 1; else failed := failed || ('T10c ' || r::text); end if;
  if person_can(op, 'stock.boxes') and person_can(sup, 'stock.boxes') and person_can(l1, 'stock.boxes') and person_can(adm, 'stock.boxes') and not person_can(own, 'stock.boxes') and not person_can(vw, 'stock.boxes')
     and exists (select 1 from role_permissions where role = 'polish' and code = 'stock.boxes') then passed := passed + 1; else failed := failed || 'T10d boxes right'::text; end if;

  -- T11 staff list: everyone active at the site, no PIN hash, no rights
  r := device_bootstrap('t')->'staff';
  if exists (select 1 from jsonb_array_elements(r) s where s->>'id' = l2::text and s->>'role' = 'laser') and not exists (select 1 from jsonb_array_elements(r) s where s ? 'pin_hash' or s ? 'perms' or s ? 'has_pin') then passed := passed + 1; else failed := failed || 'T11 staff'::text; end if;

  -- T12 dashboard: two cycles over each other on one machine count once
  reset role;
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, start_at, start_entered_at, status) values (gen_random_uuid(), b2, p1, masma, 9, 'batch', now() - interval '60 hours', now(), 'running');
  set local role authenticated;
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  r := (select m from jsonb_array_elements(dashboard(2)->'machines') m where m->>'code' = 'PE07');
  if (r->>'use_pct')::numeric = 100 then passed := passed + 1; else failed := failed || ('T12 ' || r::text); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
