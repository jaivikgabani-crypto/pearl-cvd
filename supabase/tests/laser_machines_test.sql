-- 0150: machines of a laser lot (many per lot, set by the laser), who gets the credit, and Quick receive refused for a cut block.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid; party uuid;
  p_day uuid; p_night uuid; p_sup uuid; p_adm uuid; p_own uuid; p_op uuid; p_pol uuid;
  s_day uuid := gen_random_uuid(); s_night uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_op uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid();
  a jsonb[]; b uuid[]; l2 uuid := (select id from laser_machines where code = 'L02'); l5 uuid := (select id from laser_machines where code = 'L05'); l8 uuid := (select id from laser_machines where code = 'L08');
  j1 uuid := gen_random_uuid(); j2 uuid := gen_random_uuid(); j3 uuid := gen_random_uuid(); j4 uuid := gen_random_uuid(); j5 uuid := gen_random_uuid(); j6 uuid := gen_random_uuid();
  j7 uuid := gen_random_uuid(); inp uuid; r jsonb; n int; ct0 numeric; ct1 numeric; ct_l numeric; busy_l text[]; passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST laser machines') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Day', 'laser', masma) returning id into p_day;
  insert into people(name, role, home_site_id) values ('TEST Night', 'laser', masma) returning id into p_night;
  insert into people(name, role, home_site_id) values ('TEST Incharge', 'supervisor', masma) returning id into p_sup;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into p_adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into p_own;
  insert into people(name, role, home_site_id) values ('TEST Lab', 'operator', masma) returning id into p_op;
  insert into people(name, role, home_site_id) values ('TEST Polish', 'polish', masma) returning id into p_pol;
  insert into parties(name, kind) values ('TEST Outside', 'laser_party') returning id into party;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at)
    select x.s, x.p, dev, now() - interval '9 hours', now() + interval '1 hour' from (values (s_day, p_day), (s_night, p_night), (s_sup, p_sup), (s_adm, p_adm), (s_own, p_own), (s_op, p_op), (s_pol, p_pol)) x(s, p);
  with x as (insert into blocks(block_no, barcode, site_id, weight, length, width, height, status)
    select 'TEST/M/B' || g, '39999980' || lpad(g::text, 2, '0'), masma, 10, 10, 10, 4, 'available' from generate_series(1, 8) g returning id, block_no) select array_agg(id order by block_no) into b from x;
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true); perform set_config('request.jwt.claim.sub', u::text, true);

  create or replace function pg_temp.send(s uuid, k text, p jsonb) returns jsonb language plpgsql as $f$
  declare o jsonb; begin
    perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
    o := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', k, 'payload', p, 'device_time', now(), 'person_session_id', s)));
    return o->0; end $f$;
  create or replace function pg_temp.issue(j uuid, blk uuid[], procs jsonb, to_p uuid, to_party uuid, extra jsonb default '{}') returns jsonb language sql as $f$
    select jsonb_build_object('job_id', j, 'operation', 'facing', 'person_id', to_p, 'party_id', to_party, 'processes', procs, 'taken_by', to_p,
      'pieces', (select jsonb_agg(jsonb_build_object('piece_type', 'block', 'piece_id', x, 'input_id', gen_random_uuid())) from unnest(blk) x)) || extra $f$;

  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);   -- what is really at the laser now, so a copy with live jobs counts too
  ct_l := coalesce((select (z->>'ct')::numeric from jsonb_array_elements(stock_zones(null)->'zones') z where (z->>'zone')::int = 3), 0);
  busy_l := array(select m->>'code' from jsonb_array_elements(station_efficiency('laser', 30)->'machines') m where (m->>'busy')::boolean);

  -- M1 issue without a machine; nothing can be set before the laser accepts
  r := pg_temp.send(s_adm, 'laser.issue', pg_temp.issue(j1, array[b[1], b[2]], '["Same Ht Facing"]', p_day, null));
  if r->>'status' = 'applied' and (select machine_id is null from laser_jobs where id = j1)
     and pg_temp.send(s_day, 'laser.machines', jsonb_build_object('job_id', j1, 'add', jsonb_build_array(l2)))->>'error' like 'NOT_ACCEPTED_YET%' then passed := passed + 1; else failed := failed || ('M1 ' || r::text); end if;

  -- M2 sent to Day, the Night person accepts and puts it on two machines in the same save
  r := pg_temp.send(s_night, 'handover.confirm', jsonb_build_object('id', j1, 'machine_ids', jsonb_build_array(l5, l2)));
  if r->>'status' = 'applied' and laser_job_machine_label(j1) = 'L02 + L05' and (select machine_id from laser_jobs where id = j1) = l2 then passed := passed + 1; else failed := failed || ('M2 ' || r::text); end if;

  -- M3 the snapshot lists them with who did it; several can work at once: Day adds L08 while Night takes off L05
  perform pg_temp.send(s_day, 'laser.machines', jsonb_build_object('job_id', j1, 'add', jsonb_build_array(l8)));
  r := pg_temp.send(s_night, 'laser.machines', jsonb_build_object('job_id', j1, 'remove', jsonb_build_array(l5)));
  if laser_job_machine_label(j1) = 'L02 + L08' and laser_snapshot()#>>array['job_machines', j1::text, '1', 'by'] = 'TEST Day' then passed := passed + 1; else failed := failed || ('M3 ' || r::text); end if;

  -- M4 the same tap twice, and taking off what is not on, change nothing
  r := pg_temp.send(s_day, 'laser.machines', jsonb_build_object('job_id', j1, 'add', jsonb_build_array(l8, l8), 'remove', jsonb_build_array(l5)));
  select count(*) into n from laser_job_machines where job_id = j1 and removed_at is null and deleted_at is null;
  if r->>'status' = 'applied' and n = 2 then passed := passed + 1; else failed := failed || ('M4 ' || n || r::text); end if;

  -- M5 a wrong tap (off within 10 minutes) is not in the history; a real move is
  update laser_job_machines set created_at = now() - interval '3 hours', added_at = now() - interval '3 hours' where job_id = j1 and machine_id = l2;
  perform pg_temp.send(s_night, 'laser.machines', jsonb_build_object('job_id', j1, 'remove', jsonb_build_array(l2)));
  if laser_job_machine_codes(j1) = '["L02", "L08"]' and laser_job_machine_label(j1) = 'L08 Hallmark' and (select machine_id from laser_jobs where id = j1) = l8
     and (select removed_by from laser_job_machines where job_id = j1 and machine_id = l2) = p_night then passed := passed + 1; else failed := failed || ('M5 ' || laser_job_machine_codes(j1)::text); end if;

  -- M6 who may: the laser only (0159). Shift Incharge, Admin, owner, lab operator and polish are refused and change nothing
  -- (each save in its own statement: a check in the same expression would still see the rows from before it)
  a := array[pg_temp.send(s_sup, 'laser.machines', jsonb_build_object('job_id', j1, 'add', jsonb_build_array(l2))),
             pg_temp.send(s_adm, 'laser.machines', jsonb_build_object('job_id', j1, 'remove', jsonb_build_array(l8))),
             pg_temp.send(s_own, 'laser.machines', jsonb_build_object('job_id', j1, 'remove', jsonb_build_array(l8))),
             pg_temp.send(s_op, 'laser.machines', jsonb_build_object('job_id', j1, 'remove', jsonb_build_array(l8))),
             pg_temp.send(s_pol, 'laser.machines', jsonb_build_object('job_id', j1, 'remove', jsonb_build_array(l8)))];
  if a[1]->>'error' like 'LASER_ONLY%' and a[2]->>'error' like 'LASER_ONLY%' and a[3]->>'error' like 'OWNER_READ_ONLY%' and a[4]->>'error' like 'NOT_ALLOWED%' and a[5]->>'error' like 'NOT_ALLOWED%'
     and laser_job_machine_label(j1) = 'L08 Hallmark' then passed := passed + 1; else failed := failed || ('M6 ' || a::text || coalesce(laser_job_machine_label(j1), '-')); end if;
  perform pg_temp.send(s_day, 'laser.machines', jsonb_build_object('job_id', j1, 'add', jsonb_build_array(l2, l5)));

  -- M7 every change is in the audit log with the person and the phone
  select count(*) into n from audit_log a join laser_job_machines x on x.id = a.row_id where a.table_name = 'laser_job_machines' and x.job_id = j1 and a.person_id in (p_day, p_night, p_sup, p_adm) and a.device_id = dev;
  if n >= 7 then passed := passed + 1; else failed := failed || ('M7 audit rows ' || n); end if;

  -- M8 stock zones: 2 pieces of 10 ct on 3 machines are 2 pieces and 20 ct, under one label (beside what is really at the laser: ct_l)
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true);
  r := stock_zones(null);
  if (select (z->>'ct')::numeric from jsonb_array_elements(r->'zones') z where (z->>'zone')::int = 3) - ct_l = 20 then passed := passed + 1; else failed := failed || ('M8 ' || left(r::text, 500)); end if;

  -- M9 busy machines and the credit: accepted by Night, so the efficiency row is Night's, not the named Day person
  r := station_efficiency('laser', 30);
  if (select count(*) from jsonb_array_elements(r->'machines') m where (m->>'busy')::boolean and not m->>'code' = any(busy_l)) = 3 - (select count(*) from unnest(busy_l) c where c in ('L02', 'L05', 'L08'))
     and exists (select 1 from jsonb_array_elements(r->'rows') x where x->>'operator' = 'TEST Night') and not exists (select 1 from jsonb_array_elements(r->'rows') x where x->>'operator' = 'TEST Day')
     then passed := passed + 1; else failed := failed || ('M9 ' || left(r::text, 500)); end if;

  -- M10 an admin accepts for the missing receiver: the credit stays with the person named
  perform pg_temp.send(s_adm, 'laser.issue', pg_temp.issue(j2, array[b[3]], '["Same Ht Facing"]', p_day, null));
  r := pg_temp.send(s_adm, 'handover.override', jsonb_build_object('id', j2, 'reason', 'on leave'));
  if r->>'status' = 'applied' and laser_job_operator(j2) = p_day and laser_job_operator(j1) = p_night then passed := passed + 1; else failed := failed || ('M10 ' || r::text); end if;

  -- M11 register, challan and loss report
  if (select x->>'laser_in' from jsonb_array_elements(laser_register(7)) x where x->>'id' = j1::text) = 'TEST Night'
     and (select x->'machines' from jsonb_array_elements(laser_register(7)) x where x->>'id' = j1::text) = '["L02", "L05", "L08"]'
     and process_challan('laser', array[j1])#>>'{jobs,0,taken_by}' = 'TEST Night' and jsonb_array_length(process_challan('laser', array[j1])#>'{jobs,0,machines}') = 3
     and (select x->>'to' from jsonb_array_elements(laser_loss_report(current_date - 2, current_date + 1)->'jobs') x where x->>'job_no' = (select job_no from laser_jobs where id = j1)) = 'TEST Night'
     then passed := passed + 1; else failed := failed || ('M11 ' || process_challan('laser', array[j1])::text); end if;

  -- M12 outside lot: no hand-over, no machine, not even from an old phone that still sends one
  r := pg_temp.send(s_adm, 'laser.issue', pg_temp.issue(j3, array[b[4]], '["Slice"]', null, party, jsonb_build_object('machine_id', l2)));
  if r->>'status' = 'applied' and (select machine_id is null from laser_jobs where id = j3) and laser_job_machine_codes(j3) = '[]' and laser_job_operator(j3) is null
     and pg_temp.send(s_day, 'laser.machines', jsonb_build_object('job_id', j3, 'add', jsonb_build_array(l2)))->>'error' like 'OUTSIDE_LASER_JOB%' then passed := passed + 1; else failed := failed || ('M12 ' || r::text); end if;

  -- M13 an old phone that sends a machine with somebody else's Issue or Accept (0159): the issue and the accept are saved, the machine is not
  r := pg_temp.send(s_adm, 'laser.issue', pg_temp.issue(j4, array[b[5]], '["Same Ht Facing"]', p_day, null, jsonb_build_object('machine_id', l5)));
  perform pg_temp.send(s_sup, 'laser.issue', pg_temp.issue(j7, array[b[8]], '["Same Ht Facing"]', p_adm, null));
  a := array[pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', j7, 'machine_ids', jsonb_build_array(l5)))];
  if r->>'status' = 'applied' and laser_job_machine_label(j4) is null and (select machine_id is null from laser_jobs where id = j4) and a[1]->>'status' = 'applied' and laser_job_machine_label(j7) is null
     then passed := passed + 1; else failed := failed || ('M13 ' || r::text || a::text || coalesce(laser_job_machine_label(j4), '-')); end if;

  -- M14 Quick receive of a block issued for Slice is refused and changes nothing; the whole block back uncut is saved
  select id into inp from laser_job_inputs where job_id = j3;
  r := pg_temp.send(s_day, 'laser.output', jsonb_build_object('job_id', j3, 'input_id', inp, 'splits', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'split', 'A', 'piece_count', 3, 'weight', 9, 'dest', 'lab'))));
  select count(*) into n from laser_job_inputs where id = inp and status = 'pending';
  a := array[pg_temp.send(s_day, 'laser.receive_facing', jsonb_build_object('job_id', j3, 'rows', jsonb_build_array(jsonb_build_object('input_id', inp, 'weight', 9.5, 'height', 3.9))))];
  if r->>'error' like 'CUT_BLOCK_NEEDS_PIECES%' and n = 1 and a[1]->>'status' = 'applied'
     and (select weight = 9.5 and status = 'available' from blocks where id = b[4]) then passed := passed + 1; else failed := failed || ('M14 ' || r::text); end if;

  -- M15 the slices themselves still become new seeds
  perform pg_temp.send(s_adm, 'laser.issue', pg_temp.issue(j5, array[b[6]], '["Slice"]', null, party)); select id into inp from laser_job_inputs where job_id = j5;
  r := pg_temp.send(s_day, 'laser.receive_pkt_block', jsonb_build_object('job_id', j5, 'input_id', inp, 'mode', 'slice', 'main', '{"weight":5}'::jsonb, 'slices', '[{"weight":2},{"weight":2}]'::jsonb));
  if r->>'status' = 'applied' and jsonb_array_length(r#>'{result,new_seeds}') = 2 then passed := passed + 1; else failed := failed || ('M15 ' || r::text); end if;

  -- M16 Quick receive still works for a faced block, and a finished lot takes no more machine changes but keeps its history
  select id into inp from laser_job_inputs where job_id = j2; perform pg_temp.send(s_day, 'laser.machines', jsonb_build_object('job_id', j2, 'add', jsonb_build_array(l5)));
  r := pg_temp.send(s_day, 'laser.output', jsonb_build_object('job_id', j2, 'input_id', inp, 'splits', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'split', 'A', 'piece_count', 1, 'weight', 9, 'dest', 'lab', 'heights', '[{"pre":4,"post":3.5}]'::jsonb))));
  if r->>'status' = 'applied' and (select status from laser_jobs where id = j2) = 'received' and laser_job_machine_codes(j2) = '["L05"]'
     and pg_temp.send(s_day, 'laser.machines', jsonb_build_object('job_id', j2, 'add', jsonb_build_array(l8)))->>'error' like 'LASER_JOB_CLOSED%' then passed := passed + 1; else failed := failed || ('M16 ' || r::text); end if;

  -- M17 all pieces back in the Lab Office Vault: the lot is off its machines, and none can be added until it is taken back
  perform pg_temp.send(s_day, 'handover.confirm', jsonb_build_object('id', j4, 'machine_ids', jsonb_build_array(l5))); inp := gen_random_uuid();
  perform pg_temp.send(s_day, 'laser.vault_return', jsonb_build_object('id', inp, 'job_id', j4, 'to_person', p_adm));
  r := pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', inp));
  if r->>'status' = 'applied' and laser_job_machine_label(j4) is null and (select machine_id is null from laser_jobs where id = j4)
     and pg_temp.send(s_day, 'laser.machines', jsonb_build_object('job_id', j4, 'add', jsonb_build_array(l8)))->>'error' like 'LOT_IN_VAULT%' then passed := passed + 1; else failed := failed || ('M17 ' || r::text); end if;

  -- M18 an unknown machine refuses the whole save: the accept is not half done
  perform pg_temp.send(s_adm, 'laser.issue', pg_temp.issue(j6, array[b[7]], '["Side DLC"]', p_day, null));
  r := pg_temp.send(s_day, 'handover.confirm', jsonb_build_object('id', j6, 'machine_ids', jsonb_build_array(l2, gen_random_uuid())));
  if r->>'error' like 'UNKNOWN_LASER_MACHINE%' and (select status from handovers where id = j6) = 'pending_receipt' and laser_job_machine_codes(j6) = '[]' then passed := passed + 1; else failed := failed || ('M18 ' || r::text); end if;

  -- M19 the table itself is closed to the app, and the internal steps cannot be called
  if not has_table_privilege('authenticated', 'laser_job_machines', 'select') and not has_function_privilege('authenticated', 'laser_machines_set(jsonb, timestamptz)', 'execute')
     and not has_function_privilege('authenticated', 'laser_job_operator(uuid)', 'execute') then passed := passed + 1; else failed := failed || 'M19 rights'::text; end if;

  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;
