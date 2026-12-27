-- 0173: parts sent back from polish, repeat passes with a reason, the pass list with ct in and out, ghanti of a job, turnaround per machine.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid;
  p_las uuid; p_sup uuid; p_adm uuid; p_own uuid; p_pol uuid; p_op uuid;
  s_las uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid(); s_op uuid := gen_random_uuid();
  c1 jsonb; c2 jsonb; b uuid[]; hold uuid; party uuid; j uuid; inp uuid; sid uuid; r jsonb; x jsonb; y jsonb; h handovers; bat uuid; pj uuid; pj2 uuid; pj3 uuid; k uuid; n numeric; a jsonb[]; s2 uuid; rt jsonb; ct numeric;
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
    'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'separate', 'layout_version', pg_temp.lv(bat), 'total_weight', 90, 'rows', pg_temp.rows3()))), '90 minutes');
  pj := (r->'result'->>'polish_job_id')::uuid; perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj), '80 minutes'); sid := gen_random_uuid();
  x := jsonb_build_object('send_id', sid, 'job_id', pj, 'layout_version', pg_temp.lv(bat), 'total_weight', 28.5, 'photos', pg_temp.photo(), 'cells', '[1]'::jsonb, 'rows', '[{"cell_no":1,"before":2.5,"after":2.40}]'::jsonb);

  -- F1 a part: what is refused. A piece of another job, the ct of the whole lot typed for one piece, a height missing for a piece of the part
  a := array[pg_temp.send(s_pol, 'polish.send', x || '{"cells":[1,9]}'), pg_temp.send(s_pol, 'polish.send', x || '{"total_weight":85}'), pg_temp.send(s_pol, 'polish.send', x || '{"cells":[1,2]}'), pg_temp.send(s_sup, 'polish.send', x)];
  if a[1]->>'error' like 'NOT_IN_THIS_LOT%' and a[2]->>'error' like 'WEIGHT_TOO_HIGH%' and a[3]->>'error' like 'HEIGHT_REQUIRED (piece 2%' and a[4]->>'error' like 'ROLE_LOCKED%'
     and (select count(*) from polish_jobs where batch_id = bat) = 1 and (select count(*) from polish_job_pieces where job_id = pj) = 3 and (select count(*) from handovers where job_id = pj or id = pj) = 1 then passed := passed + 1; else failed := failed || ('F1 ' || a::text); end if;

  -- F2 one piece goes back, two stay on the job they came with; the part is a lot of its own with its share of the ct
  r := pg_temp.send(s_pol, 'polish.send', x, '60 minutes'); pj2 := (select id from polish_jobs where part_of = pj); select * into h from handovers where id = sid;
  if r->>'status' = 'applied' and (r#>>'{result,left}')::int = 2 and (select status = 'issued' and weight_in = 60 from polish_jobs where id = pj) and (select status = 'received' and acid_status = 'pending' and job_no = (select job_no from polish_jobs where id = pj) || '-1' from polish_jobs where id = pj2)
     and (select string_agg(cell_no::text, ',' order by cell_no) from polish_job_pieces where job_id = pj) = '2,3' and (select string_agg(cell_no::text, ',') from polish_job_pieces where job_id = pj2) = '1'
     and (select weight = 28.5 and weight_in = 30 from polish_sends where id = sid) and h.kind = 'polish_return' and h.status = 'pending_receipt' and h.job_id = pj2 and jsonb_array_length(h.pieces) = 1
     and (select status = 'accepted' from handovers where id = pj2) and polish_weight_in(pj) = 60 and batch_route(bat)->>'at' = 'polish' then passed := passed + 1; else failed := failed || ('F2 ' || r::text || coalesce((select weight_in::text from polish_jobs where id = pj), '-')); end if;

  -- F3 the same save again changes nothing; polish may correct a part that was turned back
  r := pg_temp.send(s_pol, 'polish.send', x); y := pg_temp.send(s_adm, 'handover.reject', jsonb_build_object('id', sid, 'reason', 'weigh again'));
  y := pg_temp.send(s_pol, 'polish.resend', jsonb_build_object('id', sid, 'total_weight', 28.4, 'photos', pg_temp.photo())); a := array[y, pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', sid))];
  if (r->'result'->>'already')::boolean and (select count(*) from polish_jobs where part_of = pj) = 1 and a[1]->>'status' = 'applied' and a[2]->>'status' = 'applied' and (select weight = 28.4 from polish_sends where id = sid) then passed := passed + 1; else failed := failed || ('F3 ' || r::text || a::text); end if;

  -- F4 the batch waits for the rest; on which ghanti the rest runs: polish or the Shift Incharge, only an open job
  begin perform batch_return_guard(bat); y := '"free"'; exception when others then y := to_jsonb(sqlerrm); end; k := (select id from polish_ghantis where code = 'G02');
  a := array[pg_temp.send(s_pol, 'polish.ghanti', jsonb_build_object('job_id', pj, 'ghanti_id', k)), pg_temp.send(s_las, 'polish.ghanti', jsonb_build_object('job_id', pj, 'ghanti_id', k)), pg_temp.send(s_pol, 'polish.ghanti', jsonb_build_object('job_id', pj2, 'ghanti_id', k)),
             pg_temp.send(s_own, 'polish.ghanti', jsonb_build_object('job_id', pj, 'ghanti_id', k)), pg_temp.send(s_adm, 'polish.issue', jsonb_build_object('job_id', gen_random_uuid(), 'batch_id', bat, 'issued_to', p_pol, 'layout_version', pg_temp.lv(bat)))];
  if a[1]->>'status' = 'applied' and (select ghanti_id = k from polish_jobs where id = pj) and a[2]->>'error' like 'ROLE_LOCKED%' and a[3]->>'error' like 'POLISH_JOB_IS_RECEIVED%' and a[4]->>'error' like 'OWNER_READ_ONLY%' and a[5]->>'status' <> 'applied' then passed := passed + 1; else failed := failed || ('F4 ' || a::text); end if;

  -- F5 the rest goes back without `cells` (as an old phone does): everything left, on the job's own number
  s2 := gen_random_uuid(); r := pg_temp.send(s_pol, 'polish.send', jsonb_build_object('send_id', s2, 'job_id', pj, 'layout_version', pg_temp.lv(bat), 'total_weight', 57, 'photos', pg_temp.photo(), 'rows', '[{"cell_no":2,"after":2.41},{"cell_no":3,"after":2.42}]'::jsonb), '50 minutes');
  perform pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', s2), '45 minutes');
  perform pg_temp.send(s_op, 'acid.boil', jsonb_build_object('id', gen_random_uuid(), 'job_id', q.id, 'receiver_id', p_op), '40 minutes') from polish_jobs q where q.batch_id = bat;
  if r->>'status' = 'applied' and (select weight_in = 60 and weight = 57 from polish_sends where id = s2) and batch_route(bat)->>'at' = 'lab' and (batch_now_heights(bat)->>'1')::numeric = 2.4 and (batch_now_heights(bat)->>'3')::numeric = 2.42 and lot_weight_last(bat) = 85.4 and batch_weight_now(bat) = 85.4   -- 0175: less what polish took off
     then passed := passed + 1; else failed := failed || ('F5 ' || r::text || coalesce(lot_weight_last(bat)::text, 'null') || ' ' || batch_weight_now(bat)); end if;

  -- F6 again to polish: a reason is needed; the new pass starts from what polish weighed, and the first pass keeps its own heights
  pj3 := gen_random_uuid(); y := jsonb_build_object('job_id', pj3, 'batch_id', bat, 'issued_to', p_pol, 'side', 'growth', 'layout_version', pg_temp.lv(bat));
  a := array[pg_temp.send(s_sup, 'polish.issue', y || jsonb_build_object('rework', jsonb_build_object('no', (select job_no from polish_jobs where id = pj), 'why', ' '))),
             pg_temp.send(s_sup, 'polish.issue', y || jsonb_build_object('rework', jsonb_build_object('no', (select job_no from polish_jobs where id = pj), 'why', 'Scratches left')), '30 minutes')];
  if a[1]->>'error' like 'REASON_REQUIRED%' and a[2]->>'status' = 'applied' and (select rework_of = pj and rework_reason = 'Scratches left' from polish_jobs where id = pj3) and polish_weight_in(pj3) = 85.4
     and (select height_after = 2.40 from polish_job_pieces where job_id = pj2) and (select string_agg(round(height_before, 2)::text, ',' order by cell_no) from polish_job_pieces where job_id = pj3) = '2.40,2.41,2.42' then passed := passed + 1; else failed := failed || ('F6 ' || a::text || coalesce(polish_weight_in(pj3)::text, '-')); end if;

  -- F7 the pass list: laser, polish in two parts, polish again (still out); ct in and out, heights, reason, who and where
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true); rt := lot_passes('batch', bat);
  if jsonb_array_length(rt) = 4 and rt#>>'{0,dept}' = 'laser' and (rt#>>'{0,wi}')::numeric = 100 and (rt#>>'{0,wo}')::numeric = 90 and (rt#>>'{0,hb}')::numeric = 3.1 and (rt#>>'{0,ha}')::numeric = 2.5 and rt#>>'{0,work}' = 'Separate + Same Ht Facing' and rt#>>'{0,by}' = 'TEST Day'
     and (rt#>>'{1,part}')::boolean and rt#>>'{1,root}' = pj::text and rt#>>'{2,root}' = pj::text and (rt#>>'{1,wo}')::numeric = 28.4 and (rt#>>'{2,wo}')::numeric = 57 and rt#>>'{2,on,0}' = 'G02' and rt#>>'{1,by}' = 'TEST Polish' and rt->1 ? 'seen'
     and rt#>>'{3,rework,why}' = 'Scratches left' and (rt#>>'{3,still}')::boolean and not rt->3 ? 'wo' and lot_passes('polish_job', pj3) = rt and lot_passes('laser_job', j) = rt and rt#>>'{0,seen}' is not null then passed := passed + 1; else failed := failed || ('F7 ' || rt::text); end if;

  -- F8 one piece: its own heights, the ct of the lot
  k := (select piece_id from polish_job_pieces where job_id = pj3 and cell_no = 3); y := lot_passes('block', k);
  if jsonb_array_length(y) = 3 and (select (e->>'hb')::numeric = 2.5 and (e->>'ha')::numeric = 2.42 and (e->>'hn')::int = 1 and (e->>'wo')::numeric = 57 from jsonb_array_elements(y) e where e->>'dept' = 'polish' and e->>'id' = pj::text) then passed := passed + 1; else failed := failed || ('F8 ' || y::text); end if;

  -- F9 back to the laser after polish: the ct issued is what polish weighed, not the ct of the cycle
  perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj3), '29 minutes'); s2 := gen_random_uuid();
  perform pg_temp.send(s_pol, 'polish.send', jsonb_build_object('send_id', s2, 'job_id', pj3, 'layout_version', pg_temp.lv(bat), 'total_weight', 85, 'photos', pg_temp.photo(), 'rows', '[{"cell_no":1,"after":2.39},{"cell_no":2,"after":2.40},{"cell_no":3,"after":2.41}]'::jsonb), '25 minutes');
  perform pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', s2), '20 minutes'); y := batch_route(bat); perform pg_temp.send(s_op, 'acid.boil', jsonb_build_object('id', gen_random_uuid(), 'job_id', pj3, 'receiver_id', p_op), '15 minutes'); x := batch_route(bat);
  j := gen_random_uuid(); r := pg_temp.send(s_sup, 'laser.issue', jsonb_build_object('job_id', j, 'operation', 'facing', 'person_id', p_las, 'processes', '["Same Ht Facing"]'::jsonb, 'batch_id', bat, 'layout_version', pg_temp.lv(bat), 'rework', jsonb_build_object('no', rt#>>'{0,no}', 'why', 'Height not even'),
    'pieces', (select jsonb_agg(jsonb_build_object('piece_type', 'block', 'piece_id', block_id, 'piece_no', cell_no)) from batch_cells where batch_id = bat)), '10 minutes');
  if r->>'status' = 'applied' and (y->>'acid')::boolean and not x ? 'acid' and (select input_weight = 85 and rework_reason = 'Height not even' and rework_of is not null from laser_jobs where id = j) then passed := passed + 1; else failed := failed || ('F9 ' || r::text || coalesce((select input_weight::text from laser_jobs where id = j), '-')); end if;

  -- F10 turnaround: usual hours, per ghanti, and the passes with ct; the laser sees no polish, polish no laser
  perform set_config('request.headers', json_build_object('x-person-session', s_adm)::text, true); y := process_turnaround(30);
  perform set_config('request.headers', json_build_object('x-person-session', s_las)::text, true); x := process_turnaround(30); perform set_config('request.headers', json_build_object('x-person-session', s_pol)::text, true); rt := process_turnaround(30);
  if (y#>>'{polish,on,G02,n}')::int >= 1 and (y#>>'{laser,n}')::int >= 1 and exists (select 1 from jsonb_array_elements(y->'passes') e where e->>'id' = pj::text and (e->>'wi')::numeric = 60) and x->>'polish' is null and not exists (select 1 from jsonb_array_elements(x->'passes') e where e->>'dept' = 'polish')
     and rt->>'laser' is null and not exists (select 1 from jsonb_array_elements(rt->'passes') e where e->>'dept' = 'laser') then passed := passed + 1; else failed := failed || ('F10 ' || left(y::text, 500)); end if;

  -- F11 loose stock blocks: a part has the ct of its own pieces; the faced-only rule still holds for a batch
  pj2 := gen_random_uuid(); perform pg_temp.send(s_adm, 'polish.issue', jsonb_build_object('job_id', pj2, 'side', 'growth', 'issued_to', p_pol, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', b[1]), jsonb_build_object('piece_type', 'block', 'piece_id', b[2]))), '30 minutes');
  perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2)); s2 := gen_random_uuid();
  r := pg_temp.send(s_pol, 'polish.send', jsonb_build_object('send_id', s2, 'job_id', pj2, 'cells', '[2]'::jsonb, 'total_weight', 9.8, 'photos', pg_temp.photo(), 'rows', '[{"cell_no":2,"after":3.9}]'::jsonb));
  c2 := pg_temp.choc(s_adm, 'PE08', 2); j := gen_random_uuid(); inp := pg_temp.issue(s_sup, s_las, j, 'chocolate', array[(c2->>'choc')::uuid], '["Separate"]', p_las);
  perform pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'lab', 'photos', pg_temp.photo(),
    'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'separate', 'layout_version', pg_temp.lv((c2->>'batch')::uuid), 'total_weight', 95, 'rows', pg_temp.rows3('{"height":2.9,"before":2.9}')))));
  perform pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', q.id)) from handovers q where q.job_id = j and q.kind = 'laser_return';
  y := pg_temp.send(s_sup, 'polish.issue', jsonb_build_object('job_id', gen_random_uuid(), 'batch_id', c2->>'batch', 'issued_to', p_pol, 'layout_version', pg_temp.lv((c2->>'batch')::uuid)));
  if r->>'status' = 'applied' and (select weight_in = 10 from polish_sends where id = s2) and polish_weight_in(pj2) = 10 and (select status from blocks where id = b[2]) = 'available' and (select status from blocks where id = b[1]) = 'at_polish' and y->>'error' like 'FACED_ONLY%'
     then passed := passed + 1; else failed := failed || ('F11 ' || r::text || y::text); end if;

  -- F12 the internal steps are closed to the app
  if not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('polish_split', 'lot_weight_last', 'issue_pass', 'passes_of', 'polish_ghanti_set', 'polish_send', 'polish_weight_in') and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')))
     and has_function_privilege('authenticated', 'lot_passes(text, uuid)', 'execute') and not has_function_privilege('anon', 'lot_passes(text, uuid)', 'execute') and not has_function_privilege('anon', 'process_turnaround(int)', 'execute') then passed := passed + 1; else failed := failed || 'F12 open'::text; end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
