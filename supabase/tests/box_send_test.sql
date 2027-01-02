-- 0214: a whole vault box to the laser / to polish (vault.send). Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid;
  p_las uuid; p_sup uuid; p_adm uuid; p_own uuid; p_pol uuid; p_op uuid;
  s_las uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid(); s_op uuid := gen_random_uuid();
  bxl uuid; bxp uuid; bxe uuid; bxr uuid; pkt uuid; cho uuid; b uuid[]; sd uuid[]; r jsonb; r2 jsonb; pv jsonb; j uuid; j2 uuid; n int; n2 int; w numeric; txt text; ids jsonb; who record;
  bat uuid := gen_random_uuid(); mach uuid;
  passed int := 0; failed text[] := '{}';
begin
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST box send') returning id into dev;
  insert into people(name, role, home_site_id) values ('TEST Laser', 'laser', masma) returning id into p_las;
  insert into people(name, role, home_site_id) values ('TEST Incharge', 'supervisor', masma) returning id into p_sup;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into p_adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into p_own;
  insert into people(name, role, home_site_id) values ('TEST Polish', 'polish', masma) returning id into p_pol;
  insert into people(name, role, home_site_id) values ('TEST Lab', 'operator', masma) returning id into p_op;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at)
    select y.s, y.p, dev, now() - interval '400 hours', now() + interval '1 hour' from (values (s_las, p_las), (s_sup, p_sup), (s_adm, p_adm), (s_own, p_own), (s_pol, p_pol), (s_op, p_op)) y(s, p);
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true); perform set_config('request.jwt.claim.sub', u::text, true);
  create or replace function pg_temp.send(s uuid, kd text, p jsonb) returns jsonb language plpgsql as $f$
  declare o jsonb; begin
    perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
    o := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', kd, 'payload', p, 'device_time', now(), 'person_session_id', s)));
    return o->0; end $f$;
  create or replace function pg_temp.as_person(s uuid) returns void language sql as $f$ select set_config('request.headers', json_build_object('x-person-session', s)::text, true) $f$;

  insert into storage_boxes(box_no, name, site_id, purpose, box_role) values ('TEST-BOX-L', 'T laser', masma, 'any', null) returning id into bxl;
  insert into storage_boxes(box_no, name, site_id, purpose) values ('TEST-BOX-P', 'T polish', masma, 'any') returning id into bxp;
  insert into storage_boxes(box_no, name, site_id, purpose) values ('TEST-BOX-E', 'T empty', masma, 'any') returning id into bxe;
  insert into storage_boxes(box_no, name, site_id, purpose) values ('TEST-BOX-R', 'T running', masma, 'any') returning id into bxr;
  insert into storage_boxes(box_no, site_id, purpose, in_box_id) values ('TEST-PKT-1', masma, 'packet', bxl) returning id into pkt;
  -- purchased blocks / seeds ("new": never grown, so both laser and polish take them) and one whole chocolate
  with y as (insert into blocks(block_no, barcode, site_id, weight, length, width, height, status)
    select 'TEST/BS/B' || g, '39999880' || g, masma, 10 + g, 10, 10, 4, 'available' from generate_series(1, 8) g returning id, block_no) select array_agg(id order by block_no) into b from y;
  with y as (insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status)
    select 'TEST/BS/S' || g, '19999880' || g, masma, 1, 10, 10, 0.8, 'available' from generate_series(1, 3) g returning id, seed_no) select array_agg(id order by seed_no) into sd from y;
  insert into chocolates(chocolate_no, barcode, site_id, weight, current_weight, length, width, height, total_pieces, status)
    values ('TEST_CH_1', '29999880001', masma, 100, 100, 70, 70, 3.1, 4, 'available') returning id into cho;
  -- laser box: the chocolate, one loose block, two blocks in a packet
  update chocolates set box_id = bxl where id = cho;
  update blocks set box_id = bxl where id = b[1];
  update blocks set box_id = pkt where id in (b[2], b[3]);
  -- polish box: two blocks and one seed
  update blocks set box_id = bxp where id in (b[4], b[5]);
  insert into storage_boxes(box_no, site_id, purpose, in_box_id) values ('TEST-PKT-2', masma, 'packet', bxp) returning id into pkt;
  update seeds set box_id = pkt where id = sd[1];

  -- T1 preview: counts and total ct
  perform pg_temp.as_person(s_sup);
  pv := box_send_preview(bxl, 'laser');
  if (pv->>'count')::int = 4 and (pv->>'chocolates')::int = 1 and (pv->>'blocks')::int = 3 and (pv->>'ct')::numeric = 136 and jsonb_array_length(pv->'blockers') = 0
    then passed := passed + 1; else failed := failed || ('T1 ' || pv::text); end if;

  -- T2 who may not: lab operator, laser, polish person, owner. Nothing moves.
  n := 0;
  for who in select * from (values (s_op), (s_las), (s_pol), (s_own)) v(s) loop
    r := pg_temp.send(who.s, 'vault.send', jsonb_build_object('job_id', gen_random_uuid(), 'dest', 'laser', 'box_id', bxl, 'to_person', p_las, 'total_ct', 136, 'processes', '["Same Ht Facing"]'::jsonb, 'target_um', 3000));
    if r->>'status' = 'conflict' then n := n + 1; end if;
  end loop;
  if n = 4 and (select status from chocolates where id = cho) = 'available' and not exists (select 1 from box_sends where box_id = bxl)
    then passed := passed + 1; else failed := failed || ('T2 ' || n || ' ' || coalesce(r->>'error', '')); end if;

  -- T3 a box that changed since the sheet was shown
  r := pg_temp.send(s_sup, 'vault.send', jsonb_build_object('job_id', gen_random_uuid(), 'dest', 'laser', 'box_id', bxl, 'to_person', p_las, 'total_ct', 136, 'processes', '["Same Ht Facing"]'::jsonb,
         'target_um', 3000, 'expect', jsonb_build_array(b[1])));
  if r->>'error' like 'BOX_CHANGED%' then passed := passed + 1; else failed := failed || ('T3 ' || r::text); end if;

  -- T4 whole box to the laser: one job, every piece, identity and weights kept
  j := gen_random_uuid();
  select jsonb_agg(e->>'id') into ids from jsonb_array_elements(pv->'pieces') e;
  r := pg_temp.send(s_sup, 'vault.send', jsonb_build_object('job_id', j, 'dest', 'laser', 'box_id', bxl, 'to_person', p_las, 'total_ct', 136.5, 'processes', '["Same Ht Facing"]'::jsonb,
         'target_um', 3000, 'expect', ids));
  select count(*), count(distinct piece_id) into n, n2 from laser_job_inputs where job_id = j;
  if r->>'status' = 'applied' and r#>>'{result,job_no}' like 'LJ/%' and n = 4 and n2 = 4
     and (select count(*) from blocks where id = any(b[1:3]) and status = 'at_laser' and weight in (11, 12, 13)) = 3
     and (select status from chocolates where id = cho) = 'at_laser' and (select input_weight from laser_jobs where id = j) = 136.5
     and (select count(*) from blocks where block_no like 'TEST/BS/%') = 8
    then passed := passed + 1; else failed := failed || ('T4 ' || r::text || ' ' || n); end if;

  -- T5 the receiver has it: hand-over to the laser person with the box on it
  if exists (select 1 from handovers where id = j and kind = 'laser' and to_person = p_las and status = 'pending_receipt')
     and (select notes from laser_jobs where id = j) = 'Whole box TEST-BOX-L' then passed := passed + 1; else failed := failed || 'T5'; end if;

  -- T6 audit: who, when, box, job, pieces; append only; the ledger says it went to the laser
  begin update box_sends set pcs = 1 where id = j; txt := 'updated'; exception when others then txt := sqlerrm; end;
  perform pg_temp.as_person(s_sup); r2 := box_send_history(bxl);
  if r2#>>'{0,by}' = 'TEST Incharge' and r2#>>'{0,to}' = 'TEST Laser' and r2#>>'{0,box_no}' = 'TEST-BOX-L' and r2#>>'{0,status}' = 'issued' and (r2#>>'{0,pcs}')::int = 4
     and (r2#>>'{0,ct}')::numeric = 136.5 and txt like 'BOX_SENDS_ARE_APPEND_ONLY%' and exists (select 1 from box_ledger where from_box_id = bxl and action = 'ISSUE_LASER')
    then passed := passed + 1; else failed := failed || ('T6 ' || r2::text || ' ' || txt); end if;

  -- T7 second tap: refused in words, nothing new; the same save again answers "already"
  select count(*) into n from laser_jobs;
  r := pg_temp.send(s_sup, 'vault.send', jsonb_build_object('job_id', gen_random_uuid(), 'dest', 'laser', 'box_id', bxl, 'to_person', p_las, 'total_ct', 136.5, 'processes', '["Same Ht Facing"]'::jsonb));
  r2 := pg_temp.send(s_sup, 'vault.send', jsonb_build_object('job_id', j, 'dest', 'laser', 'box_id', bxl, 'to_person', p_las, 'total_ct', 136.5));
  if r->>'error' like 'BOX_ALREADY_SENT%' and r->>'error' like '%LJ/%' and (r2#>>'{result,already}')::boolean and (select count(*) from laser_jobs) = n and (select count(*) from box_sends where box_id = bxl) = 1
    then passed := passed + 1; else failed := failed || ('T7 ' || r::text || r2::text); end if;

  -- T8 empty box
  r := pg_temp.send(s_sup, 'vault.send', jsonb_build_object('job_id', gen_random_uuid(), 'dest', 'polish', 'box_id', bxe, 'to_person', p_pol, 'total_ct', 1));
  if r->>'error' like 'BOX_EMPTY%' then passed := passed + 1; else failed := failed || ('T8 ' || r::text); end if;

  -- T9 a whole chocolate blocks polish; the whole box stays
  insert into chocolates(chocolate_no, barcode, site_id, weight, current_weight, total_pieces, status, box_id) values ('TEST_CH_2', '29999880002', masma, 50, 50, 2, 'available', bxp);
  r := pg_temp.send(s_sup, 'vault.send', jsonb_build_object('job_id', gen_random_uuid(), 'dest', 'polish', 'box_id', bxp, 'to_person', p_pol, 'total_ct', 80));
  if r->>'error' like 'BOX_BLOCKED%TEST_CH_2%' and (select count(*) from blocks where id = any(b[4:5]) and status = 'available' and box_id = bxp) = 2
    then passed := passed + 1; else failed := failed || ('T9 ' || r::text); end if;
  update chocolates set box_id = null where chocolate_no = 'TEST_CH_2';

  -- T10 whole box to polish (an Admin): one PJ, seeds both sides, weights and heights kept, no batch made up
  j2 := gen_random_uuid();
  r := pg_temp.send(s_adm, 'vault.send', jsonb_build_object('job_id', j2, 'dest', 'polish', 'box_id', bxp, 'to_person', p_pol, 'total_ct', 30, 'side', 'growth'));
  select count(*), count(distinct piece_id) into n, n2 from polish_job_pieces where job_id = j2;
  if r->>'status' = 'applied' and r#>>'{result,job_no}' like 'PJ/%' and n = 3 and n2 = 3 and (select weight_in from polish_jobs where id = j2) = 30
     and (select side from polish_job_pieces where job_id = j2 and piece_type = 'seed') = 'both'
     and (select count(*) from blocks where id = any(b[4:5]) and status = 'at_polish' and weight in (14, 15)) = 2
     and (select status from seeds where id = sd[1]) = 'at_polish'
     and exists (select 1 from handovers where id = j2 and kind = 'polish' and to_person = p_pol)
    then passed := passed + 1; else failed := failed || ('T10 ' || r::text || ' ' || n); end if;

  -- T11 a run that is growing now: refused until confirmed
  select id into mach from machines where code = 'PE07';
  insert into batches(id, batch_no, site_id, machine_id, status, seed_size, holder_size, loaded_at) values (bat, 'TEST-P1', masma, mach, 'growing', 10, 80, now());
  insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_height, released_at) values (bat, 1, 1, 1, 'block', b[6], 4, now());
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, input_type, status, start_at, start_entered_at) values (gen_random_uuid(), bat, mach, masma, 1, 'batch', 'running', now() - interval '1 hour', now());
  update blocks set box_id = bxr where id = b[6];   -- it left that run and lies in the box while the rest grows
  pv := jsonb_build_object('job_id', gen_random_uuid(), 'dest', 'laser', 'box_id', bxr, 'to_person', p_las, 'total_ct', 16, 'processes', '["Same Ht Facing"]'::jsonb, 'target_um', 3000);
  r := pg_temp.send(s_sup, 'vault.send', pv);
  r2 := pg_temp.send(s_sup, 'vault.send', pv || '{"confirm_running": true}'::jsonb);
  if r->>'error' like 'CYCLE_RUNNING%TEST-P1%' and r2->>'status' = 'applied' and (select confirmed_running from box_sends where box_id = bxr)
     and (select count(*) from batch_cells where block_id = b[6]) = 1
    then passed := passed + 1; else failed := failed || ('T11 ' || r::text || r2::text); end if;

  -- T12 a held piece and a rejected one block the send; nothing moves
  update blocks set box_id = bxe where id in (b[7], b[8]);
  insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_height, held_at_cycle, hold_reason, released_at) values (bat, 2, 1, 2, 'block', b[7], 4, 1, 'reject: crack', now());
  r := pg_temp.send(s_sup, 'vault.send', jsonb_build_object('job_id', gen_random_uuid(), 'dest', 'laser', 'box_id', bxe, 'to_person', p_las, 'total_ct', 35));
  if r->>'error' like 'BOX_BLOCKED%TEST/BS/B7 rejected%' and (select count(*) from blocks where id in (b[7], b[8]) and status = 'available' and box_id = bxe) = 2
    then passed := passed + 1; else failed := failed || ('T12 ' || r::text); end if;

  -- T13 the job cancelled: the record says so, and the box can be sent again
  r := pg_temp.send(s_adm, 'polish.cancel', jsonb_build_object('job_id', j2, 'reason', 'test'));
  perform pg_temp.as_person(s_sup); r2 := box_send_history(bxp);
  if r->>'status' = 'applied' and r2#>>'{0,status}' = 'cancelled' then passed := passed + 1; else failed := failed || ('T13 ' || r::text || r2::text); end if;

  -- T14 the read functions are for admin / shift incharge; the table and the send itself are closed
  perform pg_temp.as_person(s_op);
  begin perform box_send_preview(bxl, 'laser'); txt := 'read'; exception when others then txt := sqlerrm; end;
  if txt like 'NOT_ALLOWED%' and not has_table_privilege('authenticated', 'public.box_sends', 'select') and not has_function_privilege('authenticated', 'public.box_send(jsonb,timestamptz)', 'execute')
     and has_function_privilege('authenticated', 'public.box_send_preview(uuid,text)', 'execute')
    then passed := passed + 1; else failed := failed || ('T14 ' || txt); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' || ');
end $$;
