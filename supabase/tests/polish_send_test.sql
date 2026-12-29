-- 0159: the polish operator enters its work (Initial H, height after, total ct, group photo) and sends it to the Lab Office Vault; the machines of a lot are the laser's only.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid;
  p_las uuid; p_sup uuid; p_adm uuid; p_own uuid; p_pol uuid; p_op uuid;
  s_las uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid(); s_op uuid := gen_random_uuid();
  c1 jsonb; c2 jsonb; b uuid[]; hold uuid; party uuid; j uuid; inp uuid; sid uuid; r jsonb; x jsonb; y jsonb; h handovers; bat uuid; pj uuid; pj2 uuid; pj3 uuid; k uuid; n numeric; a jsonb[];
  passed int := 0; failed text[] := '{}';
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST laser send') returning id into dev;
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
  insert into storage_boxes(box_no, name, site_id, purpose, auto_fill) values ('BOX-TEST', 'TEST hold for laser', masma, 'laser', true) returning id into hold;
  perform set_config('request.jwt.claims', json_build_object('sub', u)::text, true); perform set_config('request.jwt.claim.sub', u::text, true);

  create or replace function pg_temp.send(s uuid, kd text, p jsonb, ago interval default '0') returns jsonb language plpgsql as $f$
  declare o jsonb; begin
    perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
    o := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', kd, 'payload', p, 'device_time', now() - ago, 'person_session_id', s)));
    return o->0; end $f$;
  -- 0179: a lot of the laser goes to polish after a Shift Incharge or an Admin released it: send + release, one answer
  create or replace function pg_temp.send_pol(s uuid, s_app uuid, p jsonb, ago interval default '0') returns jsonb language plpgsql as $f$
  declare o jsonb := pg_temp.send(s, 'laser.send', p, ago); e jsonb; begin
    if o->>'status' <> 'applied' then return o; end if;
    e := pg_temp.send(s_app, 'handover.confirm', jsonb_build_object('id', o#>>'{result,gate_id}', 'side', coalesce(p->>'side', 'growth')), ago); if e->>'status' <> 'applied' then return e; end if;
    return jsonb_set(o, '{result}', (e->'result') || (o->'result')); end $f$;
  create or replace function pg_temp.photo() returns jsonb language sql as $f$ select jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'x/' || gen_random_uuid() || '.jpg')) $f$;
  -- a batch of 3 seeds grown once into one chocolate of 100 ct
  create or replace function pg_temp.choc(s uuid, m_code text, tag int) returns jsonb language plpgsql as $f$
  declare m uuid := (select id from machines where code = m_code); site uuid := (select id from sites where code = 'MASMA'); sd uuid[]; bat uuid := gen_random_uuid(); cyc uuid := gen_random_uuid(); rid uuid := gen_random_uuid(); e jsonb; o jsonb := '[]';
  begin
    with y as (insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) select 'TEST/S/' || tag || '/' || g, '19999' || tag || '000' || g, site, 1.2, 10, 10, 0.8, 'available' from generate_series(1, 3) g returning id, seed_no)
      select array_agg(id order by seed_no) into sd from y;
    insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status)
      values (rid, m, site, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed');
    update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = m;
    e := pg_temp.send(s, 'batch.load', jsonb_build_object('batch_id', bat, 'machine_id', m, 'seed_size', 10, 'holder_size', 80, 'cells', (select jsonb_agg(jsonb_build_object('cell_no', g, 'row', 4, 'col', g, 'piece_type', 'seed', 'piece_id', sd[g])) from generate_series(1, 3) g)), '298 hours'); o := o || e;
    e := pg_temp.send(s, 'cycle.start', jsonb_build_object('cycle_id', cyc, 'machine_id', m, 'start_at', now() - interval '297 hours', 'photos', pg_temp.photo()), '297 hours'); o := o || e;
    e := pg_temp.send(s, 'cycle.end', jsonb_build_object('cycle_id', cyc, 'end_at', now() - interval '100 hours', 'reason_id', (select id from closure_reasons where name = 'Duration Completed'),
      'heights', '[{"cell_no":1,"final":3.0},{"cell_no":2,"final":3.1},{"cell_no":3,"final":3.2}]'::jsonb, 'chocolate', '{"weight":100,"length":70,"width":70,"height":3.1}'::jsonb, 'is_final', false, 'photos', pg_temp.photo()), '100 hours'); o := o || e;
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
  create or replace function pg_temp.rows3(extra jsonb default '{}') returns jsonb language sql as $f$ select jsonb_agg(jsonb_build_object('cell_no', g, 'before', 3.0 + (g - 1) * 0.1, 'height', 2.5) || extra) from generate_series(1, 3) g $f$;
  create or replace function pg_temp.lv(b uuid) returns int language sql as $f$ select layout_version from batches where id = b $f$;
  -- a card of my_handovers as this person sees it
  create or replace function pg_temp.card(s uuid, i uuid) returns jsonb language plpgsql as $f$ begin
    perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
    return (select e from jsonb_array_elements(my_handovers()->'pending') e where e->>'id' = i::text); end $f$;

  -- a batch grown once, separated and faced at the laser (90 ct, 2.5 mm), sent to polish and accepted
  c1 := pg_temp.choc(s_adm, 'PE07', 1); bat := (c1->>'batch')::uuid; j := gen_random_uuid(); inp := pg_temp.issue(s_sup, s_las, j, 'chocolate', array[(c1->>'choc')::uuid], '["Separate","Same Ht Facing"]', p_las);
  r := pg_temp.send_pol(s_las, s_sup, jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'polish', 'to_person', p_pol, 'side', 'growth', 'photos', pg_temp.photo(),
    'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'separate', 'layout_version', pg_temp.lv(bat), 'total_weight', 90, 'rows', pg_temp.rows3()))));
  pj := (r->'result'->>'polish_job_id')::uuid; sid := gen_random_uuid();
  x := jsonb_build_object('send_id', sid, 'job_id', pj, 'layout_version', pg_temp.lv(bat), 'total_weight', 85, 'photos', pg_temp.photo(),
    'rows', '[{"cell_no":1,"before":2.52,"after":2.40,"dia_no":"7"},{"cell_no":2,"before":2.5,"after":2.41,"dia_no":"8"},{"cell_no":3,"after":2.42}]'::jsonb);

  -- P1 not before polish has accepted the lot
  r := pg_temp.send(s_pol, 'polish.send', x);
  if r->>'error' like 'NOT_CONFIRMED%' then passed := passed + 1; else failed := failed || ('P1 ' || r::text); end if;
  r := pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj));

  -- P2 who may not: Shift Incharge (even with a reason), admin without a reason, lab operator, laser, owner
  a := array[pg_temp.send(s_sup, 'polish.send', x || '{"override_reason":"x"}'), pg_temp.send(s_adm, 'polish.send', x), pg_temp.send(s_adm, 'polish.send', x || '{"override_reason":"  "}'), pg_temp.send(s_op, 'polish.send', x),
             pg_temp.send(s_las, 'polish.send', x || '{"override_reason":"x"}'), pg_temp.send(s_own, 'polish.send', x || '{"override_reason":"x"}')];
  if a[1]->>'error' like 'ROLE_LOCKED%' and a[2]->>'error' like 'POLISH_ONLY%' and a[3]->>'error' like 'POLISH_ONLY%' and a[4]->>'error' like 'ROLE_LOCKED%' and a[5]->>'error' like 'ROLE_LOCKED%' and a[6]->>'error' like 'OWNER_READ_ONLY%'
     and not exists (select 1 from polish_sends where job_id = pj) and not exists (select 1 from admin_overrides where kind = 'polish_entry') then passed := passed + 1; else failed := failed || ('P2 ' || a::text); end if;

  -- P3 an old phone's polish.receive: refused for everybody but the polish role
  y := jsonb_build_object('job_id', pj, 'layout_version', pg_temp.lv(bat), 'rows', '[{"cell_no":1,"after":2.4},{"cell_no":2,"after":2.4},{"cell_no":3,"after":2.4}]'::jsonb);
  a := array[pg_temp.send(s_adm, 'polish.receive', y), pg_temp.send(s_sup, 'polish.receive', y), pg_temp.send(s_op, 'polish.receive', y), pg_temp.send(s_las, 'polish.receive', y), pg_temp.send(s_own, 'polish.receive', y)];
  if a[1]->>'error' like 'ROLE_LOCKED%' and a[2]->>'error' like 'ROLE_LOCKED%' and a[3]->>'error' like 'ROLE_LOCKED%' and a[4]->>'error' like 'ROLE_LOCKED%' and a[5]->>'error' like 'OWNER_READ_ONLY%'
     and (select status from polish_jobs where id = pj) = 'issued' then passed := passed + 1; else failed := failed || ('P3 ' || a::text); end if;

  -- P4 what is always needed: photo, total ct, every height, never higher than before, a reason for a hold, the same layout
  a := array[pg_temp.send(s_pol, 'polish.send', x || '{"photos":[]}'), pg_temp.send(s_pol, 'polish.send', x - 'total_weight'), pg_temp.send(s_pol, 'polish.send', x || '{"total_weight":0}'), pg_temp.send(s_pol, 'polish.send', x #- '{rows,1,after}'),
             pg_temp.send(s_pol, 'polish.send', x #- '{rows,2}'), pg_temp.send(s_pol, 'polish.send', jsonb_set(x, '{rows,0,after}', '2.53')), pg_temp.send(s_pol, 'polish.send', jsonb_set(x, '{rows,2,after}', '2.51')),
             pg_temp.send(s_pol, 'polish.send', jsonb_set(x, '{rows,1}', '{"cell_no":2,"hold":true}')), pg_temp.send(s_pol, 'polish.send', x || '{"layout_version":99}'), pg_temp.send(s_pol, 'polish.send', x - 'send_id')];
  if a[1]->>'error' like 'GROUP_PHOTO_REQUIRED%' and a[2]->>'error' like 'TOTAL_WEIGHT_REQUIRED%' and a[3]->>'error' like 'TOTAL_WEIGHT_REQUIRED%' and a[4]->>'error' like 'HEIGHT_REQUIRED (piece 2%after%' and a[5]->>'error' like 'HEIGHT_REQUIRED (piece 3%'
     and a[6]->>'error' like 'HEIGHT_CANNOT_GROW (piece 1%' and a[7]->>'error' like 'HEIGHT_CANNOT_GROW (piece 3%' and a[8]->>'error' like 'REASON_REQUIRED%' and a[9]->>'error' like 'LAYOUT_CHANGED%' and a[10]->>'error' like 'SEND_ID_REQUIRED%'
     and not exists (select 1 from polish_sends where job_id = pj) and (select bool_and(pre_polish_h is null and height_after is null) from polish_job_pieces where job_id = pj) then passed := passed + 1; else failed := failed || ('P4 ' || a::text); end if;

  -- P5 sent: ONE card to the Lab Office admin (not to who issued it), all saved, heights on the pieces, ct in known (the whole batch)
  r := pg_temp.send(s_pol, 'polish.send', x); select * into h from handovers where id = sid;
  if r->>'status' = 'applied' and h.kind = 'polish_return' and h.status = 'pending_receipt' and h.to_person = p_adm and h.from_person = p_pol and h.send_id = sid and h.job_id = pj and (select count(*) from handovers where job_id = pj and kind = 'polish_return') = 1
     and (select weight = 85 and weight_in = 90 and person_id = p_pol and cardinality(photo_ids) = 1 and override_reason is null from polish_sends where id = sid)
     and (select string_agg(round(pre_polish_h, 2) || '>' || round(height_after, 2) || ':' || coalesce(dia_no, '-') || ':' || round(height_before, 2), ' ' order by cell_no) from polish_job_pieces where job_id = pj) = '2.52>2.40:7:2.50 2.50>2.41:8:2.50 2.50>2.42:-:2.50'
     and (select height from blocks where id = (select piece_id from polish_job_pieces where job_id = pj and cell_no = 1)) = 2.40
     and (select status = 'received' and returned_by = p_pol and acid_status = 'pending' from polish_jobs where id = pj)
     and exists (select 1 from piece_events where ref_id = pj and event_type = 'polished' and note like '%2.52 → 2.40 mm') then passed := passed + 1; else failed := failed || ('P5 ' || r::text || coalesce(h.status, '-') || (select string_agg(round(pre_polish_h, 2) || '>' || round(height_after, 2) || ':' || coalesce(dia_no, '-') || ':' || round(height_before, 2), ' ' order by cell_no) from polish_job_pieces where job_id = pj)); end if;

  -- P6 the same save again changes nothing; another send of the same job is refused
  r := pg_temp.send(s_pol, 'polish.send', x);
  if (r->'result'->>'already')::boolean and (select count(*) from polish_sends where job_id = pj) = 1 and pg_temp.send(s_pol, 'polish.send', x || jsonb_build_object('send_id', gen_random_uuid()))->>'error' like 'POLISH_JOB_IS_RECEIVED%'
     then passed := passed + 1; else failed := failed || ('P6 ' || r::text); end if;

  -- P7 the card: photo, ct, before → after; Dia # only for the polish role; old phones find no "send" of the laser in it
  r := pg_temp.card(s_adm, sid); y := pg_temp.card(s_pol, sid);
  if (r->>'mine')::boolean and not (y->>'mine')::boolean and jsonb_array_length(r->'polish_send'->'photos') = 1 and (r->>'total_ct')::numeric = 85 and (r->>'count')::int = 3 and r->>'from' = 'TEST Polish' and r->>'to' = 'TEST Admin' and not r ? 'send'
     and (r#>>'{polish_send,items,0,before}')::numeric = 2.52 and (r#>>'{polish_send,items,0,after}')::numeric = 2.4 and r::text not like '%dia_no%' and y#>>'{polish_send,items,0,dia_no}' = '7' then passed := passed + 1; else failed := failed || ('P7 ' || coalesce(r::text, 'null')); end if;

  -- P8 polish cannot accept its own lot, nor the Shift Incharge; the next step of the pieces waits
  a := array[pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', sid)), pg_temp.send(s_sup, 'handover.confirm', jsonb_build_object('id', sid)), pg_temp.send(s_pol, 'handover.recall', jsonb_build_object('id', sid))];
  begin perform batch_return_guard(bat); y := '"free"'; exception when others then y := to_jsonb(sqlerrm); end;
  if a[1]->>'error' like 'ONLY_RECEIVER%' and a[2]->>'error' like 'ONLY_RECEIVER%' and a[3]->>'error' like 'RETURN_CANNOT_BE_RECALLED%' and y::text like '%NOT_CONFIRMED%' then passed := passed + 1; else failed := failed || ('P8 ' || a::text || y::text); end if;

  -- P9 turned back with a reason: polish sees it, only a real correction sends it again
  r := pg_temp.send(s_adm, 'handover.reject', jsonb_build_object('id', sid, 'reason', 'Piece 2 is 2.35')); y := pg_temp.card(s_pol, sid);
  a := array[pg_temp.send(s_pol, 'handover.resend', jsonb_build_object('id', sid)), pg_temp.send(s_adm, 'handover.resend', jsonb_build_object('id', sid))];
  if r->>'status' = 'applied' and y->>'status' = 'rejected' and y->>'reason' = 'Piece 2 is 2.35' and a[1]->>'error' like 'CORRECT_AND_RESEND%' and a[2]->>'error' like 'CORRECT_AND_RESEND%' then passed := passed + 1; else failed := failed || ('P9 ' || r::text || a::text); end if;

  -- P10 who may correct, and what is refused
  k := (select id from polish_job_pieces where job_id = pj and cell_no = 2);
  y := jsonb_build_object('id', sid, 'total_weight', 84.5, 'photos', pg_temp.photo(), 'fixes', jsonb_build_array(jsonb_build_object('id', k, 'before', 2.49, 'after', 2.35, 'dia_no', '9')));
  a := array[pg_temp.send(s_sup, 'polish.resend', y || '{"override_reason":"x"}'), pg_temp.send(s_adm, 'polish.resend', y), pg_temp.send(s_las, 'polish.resend', y), pg_temp.send(s_own, 'polish.resend', y), pg_temp.send(s_pol, 'polish.resend', jsonb_set(y, '{fixes,0,after}', '2.6')),
             pg_temp.send(s_pol, 'polish.resend', jsonb_set(y, '{fixes,0,id}', to_jsonb(gen_random_uuid()))), pg_temp.send(s_pol, 'polish.resend', y || '{"total_weight":0}')];
  if a[1]->>'error' like 'ROLE_LOCKED%' and a[2]->>'error' like 'POLISH_ONLY%' and a[3]->>'error' like 'ROLE_LOCKED%' and a[4]->>'error' like 'OWNER_READ_ONLY%' and a[5]->>'error' like 'HEIGHT_CANNOT_GROW%' and a[6]->>'error' like 'NOT_IN_THIS_LOT%' and a[7]->>'error' like 'TOTAL_WEIGHT_REQUIRED%'
     and (select status from handovers where id = sid) = 'rejected' and (select weight from polish_sends where id = sid) = 85 then passed := passed + 1; else failed := failed || ('P10 ' || a::text); end if;

  -- P11 corrected and sent again: piece, ct and photo changed, waiting for the admin again; twice = once
  r := pg_temp.send(s_pol, 'polish.resend', y); select * into h from handovers where id = sid;
  if r->>'status' = 'applied' and h.status = 'pending_receipt' and h.reason is null and h.to_person = p_adm and (select weight = 84.5 and cardinality(photo_ids) = 2 from polish_sends where id = sid)
     and (select pre_polish_h = 2.49 and height_after = 2.35 and dia_no = '9' and height_before = 2.5 from polish_job_pieces where id = k) and (select height from blocks where id = (select piece_id from polish_job_pieces where id = k)) = 2.35
     and (select count(*) from piece_events where piece_id = (select piece_id from polish_job_pieces where id = k) and note like '%turned back: Piece 2 is 2.35%') = 1 and (batch_now_heights(bat)->>'2')::numeric = 2.35
     and (pg_temp.send(s_pol, 'polish.resend', y)->'result'->>'already')::boolean then passed := passed + 1; else failed := failed || ('P11 ' || r::text || h.status); end if;

  -- P12 accepted with the PIN only: ct received = what polish entered; the batch weighs that much less from now on (owner 25-12-2026, 0175: was 90, the ct from the laser), the ct that went in stays 90
  r := pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', sid)); perform batch_return_guard(bat);
  if r->>'status' = 'applied' and (select status = 'accepted' and received_weight = 84.5 and done_by = p_adm from handovers where id = sid) and batch_weight_now(bat) = 84.5 and polish_weight_in(pj) = 90 and pg_temp.card(s_adm, sid) is null
     then passed := passed + 1; else failed := failed || ('P12 ' || r::text || batch_weight_now(bat)); end if;

  -- P13 stock blocks: who may issue to polish. The polish role no longer; admin and Shift Incharge yes
  y := jsonb_build_object('side', 'growth', 'issued_to', p_pol, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', b[1]), jsonb_build_object('piece_type', 'block', 'piece_id', b[2])));
  pj2 := gen_random_uuid(); pj3 := gen_random_uuid();
  a := array[pg_temp.send(s_pol, 'polish.issue', y || jsonb_build_object('job_id', gen_random_uuid())), pg_temp.send(s_las, 'polish.issue', y || jsonb_build_object('job_id', gen_random_uuid())), pg_temp.send(s_sup, 'polish.issue', y || jsonb_build_object('job_id', pj2), '20 minutes'),
             pg_temp.send(s_adm, 'polish.issue', jsonb_build_object('job_id', pj3, 'side', 'growth', 'issued_to', p_pol, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', b[3]))), '20 minutes')];
  perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2)); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj3));
  if a[1]->>'error' like 'ROLE_LOCKED%' and a[2]->>'error' like 'APPROVAL_NEEDED%' and a[3]->>'status' = 'applied' and a[4]->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('P13 ' || a::text); end if;

  -- P14 admin entry with a reason: logged as polish_entry, no Dia #, a held piece, more ct than known is saved (a warning on the phone, never a stop); accepted at once
  sid := gen_random_uuid();
  r := pg_temp.send(s_adm, 'polish.send', jsonb_build_object('send_id', sid, 'job_id', pj2, 'total_weight', 21, 'photos', pg_temp.photo(), 'override_reason', 'Polish on leave',
    'rows', '[{"cell_no":1,"after":3.9,"dia_no":"5"},{"cell_no":2,"hold":true,"reason":"chip"}]'::jsonb));
  if r->>'status' = 'applied' and (select reason from admin_overrides where kind = 'polish_entry' and new_value->>'job_id' = pj2::text and person_id = p_adm) = 'Polish on leave'
     and (select weight = 21 and weight_in = 20 and override_reason = 'Polish on leave' from polish_sends where id = sid) and (select dia_no is null and height_after = 3.9 from polish_job_pieces where job_id = pj2 and cell_no = 1)
     and (select held and hold_reason = 'chip' from polish_job_pieces where job_id = pj2 and cell_no = 2) and (select status = 'accepted' and received_weight = 21 from handovers where id = sid) and (select returned_by from polish_jobs where id = pj2) = p_pol
     then passed := passed + 1; else failed := failed || ('P14 ' || r::text); end if;

  -- P15 an old phone of the polish operator still sends: to the Lab Office admin, turned back and sent again as before; height can never grow there either
  y := jsonb_build_object('job_id', pj3, 'rows', '[{"cell_no":1,"after":3.8,"pre_polish_h":4}]'::jsonb);
  a := array[pg_temp.send(s_pol, 'polish.receive', jsonb_set(y, '{rows,0,after}', '4.1')), pg_temp.send(s_pol, 'polish.receive', y)]; select * into h from handovers where job_id = pj3 and kind = 'polish_return';
  if a[1]->>'error' like 'HEIGHT_CANNOT_GROW%' and a[2]->>'status' = 'applied' and h.status = 'pending_receipt' and h.to_person = p_adm and h.send_id is null then passed := passed + 1; else failed := failed || ('P15 ' || a::text || coalesce(h.status, '-')); end if;
  perform pg_temp.send(s_adm, 'handover.reject', jsonb_build_object('id', h.id, 'reason', 'count'));
  a := array[pg_temp.send(s_sup, 'handover.resend', jsonb_build_object('id', h.id)), pg_temp.send(s_pol, 'handover.resend', jsonb_build_object('id', h.id)), pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', h.id, 'weight', 9.4, 'note', 'spot ok'))];
  if a[1]->>'error' like 'POLISH_ONLY%' and a[2]->>'status' = 'applied' and a[3]->>'status' = 'applied' and (select received_weight = 9.4 and received_note = 'spot ok' from handovers where id = h.id) then passed := passed + 1; else failed := failed || ('P16 ' || a::text); end if;

  -- P17 the board: ct in and Initial H, never Dia #
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true); y := polish_board();
  if y::text not like '%dia_no%' and exists (select 1 from jsonb_array_elements(y->'recent') e where e->>'id' = pj::text and (e#>>'{pieces,0,pre}')::numeric = 2.52) then passed := passed + 1; else failed := failed || ('P17 ' || left(y::text, 400)); end if;
  -- P18 ct in: unknown when only part of a batch is at polish and a piece has no ct of its own; the sum when each has one
  update weighed_lot_pieces set is_current = false where piece_id in (select piece_id from polish_job_pieces where job_id in (pj, pj2));   -- 0178: as before that polish weighed them
  update polish_jobs set status = 'issued' where id = pj2; update batches set layout_version = layout_version where id = bat;
  if polish_weight_in(pj2) = 20 and polish_weight_in(pj) = 90 then n := 1; else n := 0; end if;
  update polish_jobs set weight_in = null where id = pj;   -- a job from before 0194: nothing was entered at issue
  delete from polish_job_pieces where job_id = pj and cell_no = 3;
  if n = 1 and polish_weight_in(pj) is null then passed := passed + 1; else failed := failed || ('P18 ' || coalesce(polish_weight_in(pj)::text, 'null') || ' ' || n); end if;

  -- P20 the packet of a block, for the heading (LotTitle): in it now; sent whole to polish; one taken out earlier while others are about; not in any
  declare pk uuid; k uuid[]; e text := ''; begin
    insert into storage_boxes(box_no, name, site_id, purpose) values ('PKT-9901', 'TEST packet', masma, 'packet') returning id into pk;
    with y as (insert into blocks(block_no, barcode, site_id, status, box_id) select 'TEST/K/B' || g, '399998800' || g, masma, 'available', case when g < 4 then pk end from generate_series(1, 4) g returning id, block_no) select array_agg(id order by block_no) into k from y;
    x := piece_codes(array['TEST/K/B1', 'TEST/K/B4']); if x->'TEST/K/B1'->'pk' is distinct from '{"no": "PKT-9901", "in": true, "n": 3}'::jsonb or x->'TEST/K/B4' ? 'pk' then e := e || ' in ' || x::text; end if;
    update blocks set box_id = null, last_box_id = pk where id = k[1];
    x := piece_codes(array['TEST/K/B1', 'TEST/K/B2']); if x->'TEST/K/B1'->'pk' is distinct from '{"no": "PKT-9901", "in": false, "n": 1}'::jsonb or x->'TEST/K/B2'->'pk'->>'n' <> '2' then e := e || ' one out ' || x::text; end if;
    update blocks set status = 'at_polish' where id = any(k[2:3]);
    x := piece_codes(array['TEST/K/B2']); if x->'TEST/K/B2'->'pk' is distinct from '{"no": "PKT-9901", "in": false, "n": 3}'::jsonb then e := e || ' sent ' || x::text; end if;
    if e = '' then passed := passed + 1; else failed := failed || ('P20' || e); end if;
  end;

  -- P19 closed to the app: the table, Dia #, and the internal steps
  if (select relrowsecurity from pg_class where oid = 'polish_sends'::regclass) and not has_table_privilege('authenticated', 'polish_sends', 'select') and not has_table_privilege('anon', 'polish_sends', 'select') and not has_table_privilege('authenticated', 'polish_sends', 'insert')
     and not has_column_privilege('authenticated', 'polish_job_pieces', 'dia_no', 'select') and has_column_privilege('authenticated', 'polish_job_pieces', 'height_after', 'select')
     and not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('polish_send', 'polish_resend', 'polish_send_who', 'polish_send_part', 'polish_photo_ids', 'polish_send_pieces', 'polish_send_json', 'polish_weight_in')
       and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')))
     then passed := passed + 1; else failed := failed || 'P19 open'::text; end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
