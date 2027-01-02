-- 0216: hold facts for the workbench, the Admin's override, polish waves from one packet (the number stays), piece_facts / batch_facts. Aborts at the end.
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid;
  p_adm uuid; p_pol uuid; p_op uuid; s_adm uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid(); s_op uuid := gen_random_uuid();
  box uuid; pkt uuid; blk uuid[]; held uuid; bid uuid := gen_random_uuid(); cell uuid := gen_random_uuid(); rej uuid := gen_random_uuid(); cell2 uuid := gen_random_uuid();
  j1 uuid := gen_random_uuid(); j2 uuid := gen_random_uuid(); r jsonb; h jsonb; a jsonb; b jsonb; c jsonb; n int; hb uuid[];
  passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST waves') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into p_adm;
  insert into people(name, role, home_site_id) values ('TEST Polish', 'polish', masma) returning id into p_pol;
  insert into people(name, role, home_site_id) values ('TEST Lab', 'operator', masma) returning id into p_op;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at)
    select y.s, y.p, dev, now() - interval '400 hours', now() + interval '1 hour' from (values (s_adm, p_adm), (s_pol, p_pol), (s_op, p_op)) y(s, p);
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true); perform set_config('request.jwt.claim.sub', u::text, true);
  create or replace function pg_temp.send(s uuid, kd text, p jsonb) returns jsonb language plpgsql as $f$
  declare o jsonb; begin
    perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
    o := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', kd, 'payload', p, 'device_time', now(), 'person_session_id', s)));
    return o->0; end $f$;
  create or replace function pg_temp.as_person(s uuid) returns void language sql as $f$ select set_config('request.headers', json_build_object('x-person-session', s)::text, true) $f$;

  insert into storage_boxes(box_no, name, site_id, purpose) values ('TEST-BOX-5', 'T loading', masma, 'any') returning id into box;
  insert into storage_boxes(box_no, site_id, purpose, in_box_id) values ('TEST-PKT-5', masma, 'packet', box) returning id into pkt;
  with y as (insert into blocks(block_no, barcode, site_id, weight, length, width, height, status)
    select 'TEST/WV/B' || g, '39999870' || g, masma, 10, 10, 10, 4, 'available' from generate_series(1, 5) g returning id, block_no) select array_agg(id order by block_no) into blk from y;
  update blocks set box_id = pkt where id = any(blk);

  create or replace function pg_temp.photo() returns jsonb language sql as $f$ select jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/1.jpg')) $f$;

  -- a batch in the lab with two blocks on hold (one OK, one REJECT) and one still in it, which lies in a packet
  insert into batches(id, batch_no, site_id, status, total_weight, total_pieces, loaded_at) values (bid, 'TEST_P9', masma, 'loaded', 30, 1, now() - interval '5 days');
  insert into storage_boxes(box_no, site_id, purpose, in_box_id) values ('TEST-PKT-6', masma, 'packet', box);
  with y as (insert into blocks(block_no, barcode, site_id, weight, length, width, height, status)
    select 'TEST/WV/H' || g, '39999871' || g, masma, 10, 10, 10, 4, 'in_batch' from generate_series(1, 3) g returning id, block_no) select array_agg(id order by block_no) into hb from y;
  update blocks set box_id = (select id from storage_boxes where box_no = 'TEST-PKT-6') where id = hb[3];
  insert into batch_cells(id, batch_id, cell_no, "row", col, piece_type, block_id, start_height, start_weight, held_at_cycle, hold_reason)
    values (cell, bid, 1, 1, 1, 'block', hb[1], 4, 10, 1, 'OK · Height'), (rej, bid, 2, 1, 2, 'block', hb[2], 4, 10, 1, 'REJECT · Defect'), (cell2, bid, 3, 1, 3, 'block', hb[3], 4, 10, null, null);
  insert into piece_events(piece_type, piece_id, piece_no, event_type, at, batch_id, site_id, person_id) values ('block', hb[1], 'TEST/WV/H1', 'held', now() - interval '3 days', bid, masma, p_op);

  -- H1 the hold box says who held it, from which department, and when
  perform pg_temp.as_person(s_adm);
  select e into h from jsonb_array_elements(hold_box()) e where e->>'cell_id' = cell::text;
  if h->>'held_by' = 'TEST Lab' and h->>'dept' = 'Lab' and (h->>'held_at')::timestamptz < now() - interval '2 days' and h->>'reason' = 'OK · Height' then passed := passed + 1; else failed := failed || ('H1 ' || h::text); end if;
  -- H2 a held piece cannot be issued, neither to polish nor to laser
  r := pg_temp.send(s_adm, 'polish.issue', jsonb_build_object('job_id', gen_random_uuid(), 'total_ct', 10, 'side', 'growth', 'issued_to', p_pol, 'batch_id', null, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', hb[1], 'side', 'growth'))));
  a := pg_temp.send(s_adm, 'laser.issue', jsonb_build_object('job_id', gen_random_uuid(), 'total_ct', 10, 'operation', 'facing', 'person_id', p_pol, 'processes', '["Same Ht Facing"]'::jsonb, 'target_um', 3000,
         'pieces', jsonb_build_array(jsonb_build_object('input_id', gen_random_uuid(), 'piece_type', 'block', 'piece_id', hb[1], 'piece_no', 'TEST/WV/H1'))));
  if r->>'status' = 'conflict' and a->>'status' = 'conflict' then passed := passed + 1; else failed := failed || ('H2 ' || r::text || a::text); end if;
  -- H3 override: a lab operator may not; an Admin needs a reason; a REJECT piece never
  r := pg_temp.send(s_op, 'hold.release', jsonb_build_object('cell_id', cell, 'to', 'stock', 'override_reason', 'urgent'));
  a := pg_temp.send(s_adm, 'hold.release', jsonb_build_object('cell_id', cell, 'to', 'stock', 'override_reason', '  '));
  b := pg_temp.send(s_adm, 'hold.release', jsonb_build_object('cell_id', rej, 'to', 'stock', 'override_reason', 'urgent'));
  if r->>'status' = 'conflict' and a->>'error' like 'REASON_REQUIRED%' and b->>'error' like 'HELD_REJECT%' and (select released_at is null from batch_cells where id = cell) then passed := passed + 1; else failed := failed || ('H3 ' || r::text || a::text || b::text); end if;
  -- H4 override with a reason releases it, writes the reason, and it can now be sent
  r := pg_temp.send(s_adm, 'hold.release', jsonb_build_object('cell_id', cell, 'to', 'stock', 'override_reason', 'Polish it today'));
  if r->>'status' = 'applied' and (select status from blocks where id = hb[1]) = 'available' and exists (select 1 from piece_events where piece_id = hb[1] and event_type = 'released' and note like '%Hold overridden: Polish it today') then passed := passed + 1; else failed := failed || ('H4 ' || r::text); end if;
  r := pg_temp.send(s_adm, 'polish.issue', jsonb_build_object('job_id', gen_random_uuid(), 'total_ct', 10, 'side', 'growth', 'issued_to', p_pol, 'batch_id', null, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', hb[1], 'side', 'growth'))));
  if r->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('H5 ' || r::text); end if;

  -- W1 two of five blocks of a packet go to polish: wave 1, three still in the packet under the same number
  r := pg_temp.send(s_adm, 'polish.issue', jsonb_build_object('job_id', j1, 'total_ct', 20, 'side', 'growth', 'issued_to', p_pol, 'batch_id', null,
         'pieces', (select jsonb_agg(jsonb_build_object('piece_type', 'block', 'piece_id', x, 'side', 'growth')) from unnest(blk[1:2]) x)));
  a := polish_job_json(j1)->'packet_waves'->0;
  if r->>'status' = 'applied' and a->>'no' = 'TEST-PKT-5' and (a->>'wave')::int = 1 and (a->>'left')::int = 3 then passed := passed + 1; else failed := failed || ('W1 ' || r::text || coalesce(a::text, ' none')); end if;
  -- W2 the next two are wave 2, a job of their own; the first job still says wave 1
  r := pg_temp.send(s_adm, 'polish.issue', jsonb_build_object('job_id', j2, 'total_ct', 20, 'side', 'growth', 'issued_to', p_pol, 'batch_id', null,
         'pieces', (select jsonb_agg(jsonb_build_object('piece_type', 'block', 'piece_id', x, 'side', 'growth')) from unnest(blk[3:4]) x)));
  a := polish_job_json(j2)->'packet_waves'->0; b := polish_job_json(j1)->'packet_waves'->0;
  if r->>'status' = 'applied' and (a->>'wave')::int = 2 and (a->>'left')::int = 1 and (b->>'wave')::int = 1
     and (select count(*) from polish_jobs where id in (j1, j2) and status = 'issued' and merged_into is null) = 2
     and (select box_id from blocks where id = blk[5]) = pkt and (select in_box_id from storage_boxes where id = pkt) = box
     and (select box_no from storage_boxes where id = pkt) = 'TEST-PKT-5' then passed := passed + 1; else failed := failed || ('W2 ' || r::text || coalesce(a::text, ' none')); end if;
  -- F1 while out: polish, its packet, and the first weight
  h := piece_facts('block', blk[1]);
  if h->>'dept' = 'Polish' and h#>>'{packet,no}' = 'TEST-PKT-5' and (h->>'initial_ct')::numeric = 10 then passed := passed + 1; else failed := failed || ('F1 ' || coalesce(h::text, 'null')); end if;
  -- W3 the first job comes back: what stayed keeps the number TEST-PKT-5, the returned part takes a letter (0179); the weight is the group's
  perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', j1));
  r := pg_temp.send(s_pol, 'polish.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j1, 'total_weight', 18, 'photos', pg_temp.photo(), 'rows', '[{"cell_no":1,"before":4,"after":3.9},{"cell_no":2,"before":4,"after":3.9}]'::jsonb));
  h := piece_facts('block', blk[1]);
  if r->>'status' = 'applied' and (select box_id from blocks where id = blk[5]) = pkt and (select box_no from storage_boxes where id = pkt) = 'TEST-PKT-5' and h#>>'{packet,no}' = 'TEST-PKT-5-A'
     and (h#>>'{polished,group_ct}')::numeric = 18 and (h#>>'{polished,pcs}')::int = 2 and h#>>'{polished,ct}' is null and (h->>'initial_ct')::numeric = 10 then passed := passed + 1; else failed := failed || ('W3 ' || r::text || coalesce(h::text, 'null')); end if;
  -- F2 the batch: first total weight and its packet
  h := batch_facts(bid);
  if (h->>'initial_ct')::numeric = 30 and h#>>'{packets,0,no}' = 'TEST-PKT-6' and h->'polished' is null then passed := passed + 1; else failed := failed || ('F2 ' || coalesce(h::text, 'null')); end if;
  -- P1 the helpers are not for phones
  if has_function_privilege('authenticated', 'piece_facts(text, uuid)', 'execute') and has_function_privilege('authenticated', 'batch_facts(uuid)', 'execute')
     and not has_function_privilege('authenticated', 'polish_last(uuid)', 'execute') and not has_function_privilege('authenticated', 'polish_packet_waves(uuid)', 'execute')
     and not has_function_privilege('anon', 'piece_facts(text, uuid)', 'execute') then passed := passed + 1; else failed := failed || 'P1 grants'; end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
