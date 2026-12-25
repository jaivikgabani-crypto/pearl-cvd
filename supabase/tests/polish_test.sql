-- Polish section (owner 05-12-2026): stock blocks / seeds go to polish with the side per piece (growth / seed / both);
-- job number PJ/n; pieces are "at polish" and cannot be sent twice; receive gives new heights and the pieces back to stock. Aborts at the end.
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA');
  u uuid := gen_random_uuid(); dev uuid; op uuid; s_op uuid := gen_random_uuid(); pol uuid; s_pol uuid := gen_random_uuid();
  k1 blocks; k2 blocks; k3 blocks; sd seeds; jid uuid := gen_random_uuid(); r jsonb; bd jsonb;
  passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST polish phone') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Polish', 'supervisor', masma) returning id into op;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_op, op, dev, now() - interval '1 hour', now() + interval '1 hour');
  -- 0159: only the polish role enters polish work
  insert into people(name, role, home_site_id) values ('TEST Polisher', 'polish', masma) returning id into pol;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_pol, pol, dev, now() - interval '1 hour', now() + interval '1 hour');
  select * into k1 from blocks where status = 'available' and site_id = masma and height > 1.6 order by block_no limit 1;
  select * into k2 from blocks where status = 'available' and site_id = masma and height is not null and id <> k1.id order by block_no limit 1;
  select * into k3 from blocks where status = 'available' and site_id = masma and height is not null and id not in (k1.id, k2.id) and box_id is null order by block_no desc limit 1;
  select * into sd from seeds where status = 'available' and site_id = masma and height > 0.6 order by seed_no limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);

  -- T1 issue 3 stock pieces: whole job growth side, the second block seed side, the seed (thin plate) both sides
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'polish.issue', 'person_session_id', s_op, 'device_time', now() - interval '30 minutes',
         'payload', jsonb_build_object('job_id', jid, 'side', 'growth', 'issued_to', op, 'pieces', jsonb_build_array(
            jsonb_build_object('piece_type', 'block', 'piece_id', k1.id), jsonb_build_object('piece_type', 'block', 'piece_id', k2.id, 'side', 'seed'),
            jsonb_build_object('piece_type', 'seed', 'piece_id', sd.id, 'side', 'both'))))))->0;
  reset role;
  if r->>'status' = 'applied' and (select job_no from polish_jobs where id = jid) ~ '^PJ/\d{4}$' and (select batch_id from polish_jobs where id = jid) is null
     and (select status from blocks where id = k1.id) = 'at_polish' and (select status from seeds where id = sd.id) = 'at_polish'
     and polish_sides_text(jid) = '1 × growth side, 1 × seed side, 1 × both sides'
     and (select sides from polish_job_pieces where job_id = jid and cell_no = 3) = 2
     and exists (select 1 from piece_events where piece_id = k2.id and event_type = 'sent_to_polish' and note like '%seed side%')
  then passed := passed + 1; else failed := failed || ('T1 ' || r::text || ' ' || coalesce(polish_sides_text(jid), '-')); end if;
  set local role authenticated;

  -- T2 the board lists it as at polish, with the sides per piece
  bd := polish_board();
  if exists (select 1 from jsonb_array_elements(bd->'open') x where x->>'id' = jid::text and jsonb_array_length(x->'pieces') = 3
             and x->'pieces'->1->>'side' = 'seed' and x->'pieces'->2->>'side' = 'both' and x->>'to' = 'TEST Polish')
  then passed := passed + 1; else failed := failed || ('T2 ' || bd::text); end if;

  -- T3 a piece at polish cannot be sent again
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'polish.issue', 'person_session_id', s_op, 'device_time', now() - interval '20 minutes',
         'payload', jsonb_build_object('job_id', gen_random_uuid(), 'sides', 1, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', k1.id))))))->0;
  if r->>'status' <> 'applied' and r::text like '%PIECE_NOT_IN_STOCK%' then passed := passed + 1; else failed := failed || ('T3 ' || r::text); end if;

  -- T4 receive: block 1 → 1.50, block 2 held (chip), seed → 0.90; pieces back in stock
  perform set_config('request.headers', json_build_object('x-person-session', s_pol)::text, true);
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'polish.receive', 'person_session_id', s_pol, 'device_time', now() - interval '5 minutes',
         'payload', jsonb_build_object('job_id', jid, 'rows', jsonb_build_array(jsonb_build_object('cell_no', 1, 'after', 1.5),
            jsonb_build_object('cell_no', 2, 'hold', true, 'reason', 'chip'), jsonb_build_object('cell_no', 3, 'after', 0.5))))))->0;
  perform set_config('request.headers', json_build_object('x-person-session', s_op)::text, true);
  reset role;
  if r->>'status' = 'applied' and (select status || ' ' || height from blocks where id = k1.id) = 'available 1.50'
     and (select status from blocks where id = k2.id) = 'available' and (select height from blocks where id = k2.id) = k2.height
     and (select status || ' ' || height from seeds where id = sd.id) = 'available 0.50'
     and exists (select 1 from piece_events where piece_id = k1.id and event_type = 'polished' and height = 1.5 and note like 'Polished growth side: %')
     and exists (select 1 from piece_events where piece_id = k2.id and event_type = 'held' and note like 'Held at polish: chip%')
     and (select status from polish_jobs where id = jid) = 'received'
  then passed := passed + 1; else failed := failed || ('T4 ' || r::text); end if;
  set local role authenticated;

  -- T5 board: no longer open, in the received list
  bd := polish_board();
  if not exists (select 1 from jsonb_array_elements(bd->'open') x where x->>'id' = jid::text)
     and exists (select 1 from jsonb_array_elements(bd->'recent') x where x->>'id' = jid::text and (x->'pieces'->0->>'after')::numeric = 1.5)
  then passed := passed + 1; else failed := failed || ('T5 ' || bd::text); end if;

  -- T6 (another block: the first ones wait for the Lab Office to accept them back) cancel a job sent by mistake: a reason is required; the stock piece goes back to stock; not at polish any more
  jid := gen_random_uuid();
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'polish.issue', 'person_session_id', s_op, 'device_time', now() - interval '4 minutes',
         'payload', jsonb_build_object('job_id', jid, 'side', 'growth', 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', k3.id))))))->0;
  if r->>'status' <> 'applied' then failed := failed || ('T6 issue ' || r::text); end if;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'polish.cancel', 'person_session_id', s_op, 'device_time', now() - interval '3 minutes',
         'payload', jsonb_build_object('job_id', jid, 'reason', ''))))->0;
  if r->>'status' <> 'applied' and r::text like '%REASON_REQUIRED%' then passed := passed + 1; else failed := failed || ('T6a ' || r::text); end if;
  r := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'polish.cancel', 'person_session_id', s_op, 'device_time', now() - interval '2 minutes',
         'payload', jsonb_build_object('job_id', jid, 'reason', 'wrong piece'))))->0;
  reset role;
  if r->>'status' = 'applied' and (select status from blocks where id = k3.id) = 'available' and (select status || ' ' || cancel_reason from polish_jobs where id = jid) = 'cancelled wrong piece'
     and exists (select 1 from piece_events where piece_id = k3.id and event_type = 'polish_cancelled')
  then passed := passed + 1; else failed := failed || ('T6 ' || r::text); end if;
  set local role authenticated;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
