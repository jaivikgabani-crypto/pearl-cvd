-- Handover confirmation (owner 11-12-2026, 0107): the receiver confirms with his PIN before the next step; reject undoes the issue.
-- Aborts at the end.
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA');
  u uuid := gen_random_uuid(); dev uuid; lab uuid; las uuid; pol uuid;
  s_lab uuid := gen_random_uuid(); s_las uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid();
  k1 blocks; k2 blocks; k3 blocks; k4 blocks; j1 uuid := gen_random_uuid(); j2 uuid := gen_random_uuid(); j3 uuid := gen_random_uuid(); j4 uuid := gen_random_uuid(); t1 uuid := gen_random_uuid();
  loc uuid; loc0 uuid; inp uuid; r jsonb; mh jsonb; passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST handover phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Lab', 'supervisor', masma) returning id into lab;
  insert into people(name, role, home_site_id) values ('TEST Laser', 'laser', masma) returning id into las;
  insert into people(name, role, home_site_id) values ('TEST Polish', 'polish', masma) returning id into pol;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values
    (s_lab, lab, dev, now() - interval '10 hours', now() + interval '1 hour'), (s_las, las, dev, now() - interval '10 hours', now() + interval '1 hour'),
    (s_pol, pol, dev, now() - interval '10 hours', now() + interval '1 hour');
  insert into blocks(block_no, barcode, site_id, weight, length, width, height, status) values ('TEST/H/B1', '3999999981', masma, 5.0, 9.8, 9.6, 4.4, 'available') returning * into k1;
  insert into blocks(block_no, barcode, site_id, weight, length, width, height, status) values ('TEST/H/B2', '3999999982', masma, 4.0, 9.8, 9.6, 4.0, 'available') returning * into k2;
  insert into blocks(block_no, barcode, site_id, weight, length, width, height, status) values ('TEST/H/B3', '3999999983', masma, 3.0, 9.8, 9.6, 3.0, 'available') returning * into k3;
  insert into blocks(block_no, barcode, site_id, weight, length, width, height, status) values ('TEST/H/B4', '3999999984', masma, 3.5, 9.8, 9.6, 3.2, 'available') returning * into k4;
  select id into loc from stock_locations where site_id = masma order by name limit 1;
  select id into loc0 from stock_locations where site_id = masma and id <> loc order by name limit 1;
  update blocks set location_id = loc0 where id = k3.id;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- T1 lab issues a block to the laser person → pending for him
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.issue', 'person_session_id', s_lab, 'device_time', now() - interval '3 hours',
         'payload', jsonb_build_object('job_id', j1, 'operation', 'facing', 'person_id', las, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', k1.id))))))->0;
  if r->>'status' = 'applied' and (select status from handovers where id = j1) = 'pending_receipt' and (select to_person from handovers where id = j1) = las then passed := passed + 1; else failed := failed || ('T1 ' || r::text); end if;
  inp := (select id from laser_job_inputs where job_id = j1);

  -- T2 receive back before he confirmed → blocked
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.receive_facing', 'person_session_id', s_lab, 'device_time', now() - interval '2 hours',
         'payload', jsonb_build_object('job_id', j1, 'returned_by', las, 'rows', jsonb_build_array(jsonb_build_object('input_id', inp, 'weight', 4.8, 'height', 4.3))))))->0;
  if r->>'error' like 'NOT_CONFIRMED (TEST Laser has not confirmed receiving%' then passed := passed + 1; else failed := failed || ('T2 ' || r::text); end if;

  -- T3 someone else cannot confirm for him
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'handover.confirm', 'person_session_id', s_lab, 'device_time', now() - interval '150 minutes',
         'payload', jsonb_build_object('id', j1))))->0;
  if r->>'error' like 'ONLY_RECEIVER_CAN_ACCEPT%' then passed := passed + 1; else failed := failed || ('T3 ' || r::text); end if;

  -- T4 his list shows it; he confirms with his PIN; then the receive works
  perform set_config('app.sync_person_id', las::text, true); mh := my_handovers(); perform set_config('app.sync_person_id', '', true);
  if exists (select 1 from jsonb_array_elements(mh->'pending') x where x->>'id' = j1::text and (x->>'mine')::boolean
               and x->'pieces'->0->>'no' = 'TEST/H/B1' and (x->'pieces'->0->>'weight')::numeric > 0 and x->'pieces'->0 ? 'length' and (x->>'total_ct')::numeric > 0) then passed := passed + 1;
  else failed := failed || ('T4a ' || mh::text); end if;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'handover.confirm', 'person_session_id', s_las, 'device_time', now() - interval '140 minutes',
         'payload', jsonb_build_object('id', j1))))->0;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.receive_facing', 'person_session_id', s_lab, 'device_time', now() - interval '2 hours',
         'payload', jsonb_build_object('job_id', j1, 'returned_by', las, 'rows', jsonb_build_array(jsonb_build_object('input_id', inp, 'weight', 4.8, 'height', 4.3))))))->0;
  if (select status from handovers where id = j1) = 'accepted' and (select done_by from handovers where id = j1) = las and r->>'status' = 'applied'
  then passed := passed + 1; else failed := failed || ('T4 ' || r::text); end if;

  -- T5 polish person rejects (needs a reason) → job cancelled, block back in stock
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'polish.issue', 'person_session_id', s_lab, 'device_time', now() - interval '100 minutes',
         'payload', jsonb_build_object('job_id', j2, 'side', 'growth', 'issued_to', pol, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', k2.id))))))->0;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'handover.reject', 'person_session_id', s_pol, 'device_time', now() - interval '95 minutes',
         'payload', jsonb_build_object('id', j2))))->0;
  if r->>'error' like 'REASON_REQUIRED%' then passed := passed + 1; else failed := failed || ('T5a ' || r::text); end if;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'handover.reject', 'person_session_id', s_pol, 'device_time', now() - interval '90 minutes',
         'payload', jsonb_build_object('id', j2, 'reason', 'only got 0 pieces'))))->0;
  if r->>'status' = 'applied' and (select status from handovers where id = j2) = 'rejected' and (select status from polish_jobs where id = j2) = 'cancelled'
     and (select status from blocks where id = k2.id) = 'available' and (select cancel_reason from polish_jobs where id = j2) like 'Rejected by TEST Polish: only got 0%'
  then passed := passed + 1; else failed := failed || ('T5 ' || r::text || ' ' || (select status from blocks where id = k2.id)); end if;

  -- T6 transfer to a person: pieces cannot move on until confirmed; reject puts them back where they were
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'transfer.dept', 'person_session_id', s_lab, 'device_time', now() - interval '80 minutes',
         'payload', jsonb_build_object('transfer_id', t1, 'to_location_id', loc, 'to_person', pol, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', k3.id))))))->0;
  if r->>'status' = 'applied' and (select status from handovers where id = t1) = 'pending_receipt' and (select location_id from blocks where id = k3.id) = loc
     and (select from_location_id from dept_transfer_lines where transfer_id = t1) = loc0 then passed := passed + 1; else failed := failed || ('T6a ' || r::text); end if;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.issue', 'person_session_id', s_lab, 'device_time', now() - interval '75 minutes',
         'payload', jsonb_build_object('job_id', gen_random_uuid(), 'operation', 'facing', 'person_id', lab, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', k3.id))))))->0;
  if r->>'error' like 'NOT_CONFIRMED%' then passed := passed + 1; else failed := failed || ('T6b ' || r::text); end if;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'handover.reject', 'person_session_id', s_pol, 'device_time', now() - interval '70 minutes',
         'payload', jsonb_build_object('id', t1, 'reason', 'not in the tray'))))->0;
  if r->>'status' = 'applied' and (select location_id from blocks where id = k3.id) = loc0 then passed := passed + 1; else failed := failed || ('T6 ' || r::text); end if;

  -- T7 issued to yourself = confirmed at once; polish return records who returned it (0159: entered by the polish role only)
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'polish.issue', 'person_session_id', s_lab, 'device_time', now() - interval '60 minutes',
         'payload', jsonb_build_object('job_id', j3, 'side', 'growth', 'issued_to', lab, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', k4.id))))))->0;
  if (select status from handovers where id = j3) = 'accepted' then passed := passed + 1; else failed := failed || ('T7a ' || r::text); end if;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'polish.receive', 'person_session_id', s_pol, 'device_time', now() - interval '30 minutes',
         'payload', jsonb_build_object('job_id', j3, 'returned_by', pol, 'rows', jsonb_build_array(jsonb_build_object('cell_no', 1, 'after', 3.0))))))->0;
  if r->>'status' = 'applied' and (select returned_by from polish_jobs where id = j3) = pol then passed := passed + 1;
  else failed := failed || ('T7 ' || r::text || ' ' || coalesce((select status from polish_jobs where id = j3), '?')); end if;

  -- T8 a job issued before this change (no handover) is not held up
  reset role; delete from handovers where id = j1 or id = j4; set local role authenticated;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.issue', 'person_session_id', s_lab, 'device_time', now() - interval '20 minutes',
         'payload', jsonb_build_object('job_id', j4, 'operation', 'facing', 'person_id', las, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', k2.id))))))->0;
  reset role; delete from handovers where id = j4; set local role authenticated; inp := (select id from laser_job_inputs where job_id = j4);
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'laser.receive_facing', 'person_session_id', s_lab, 'device_time', now() - interval '10 minutes',
         'payload', jsonb_build_object('job_id', j4, 'returned_by', las, 'rows', jsonb_build_array(jsonb_build_object('input_id', inp, 'weight', 3.9, 'height', 3.9))))))->0;
  if r->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('T8 ' || r::text); end if;

  reset role;
  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;
