-- 0203: laser → polish in N waves on one card: each wave written down, nothing typed lost, follow-up cards, taking a wave off again.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  p_sup2 uuid; s_sup2 uuid := gen_random_uuid(); c4 jsonb; gt uuid; it jsonb; px jsonb; kk uuid[]; a1 jsonb; a2 jsonb; a3 jsonb; a4 jsonb; a5 jsonb; bp uuid; k_ uuid;
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid;
  p_las uuid; p_sup uuid; p_adm uuid; p_own uuid; p_pol uuid; p_op uuid; party uuid; b uuid[];
  s_las uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid(); s_op uuid := gen_random_uuid();
  s_pa uuid := gen_random_uuid(); p_pa uuid; wv jsonb; w1ct numeric; v int; before_rows text; env jsonb; jn text;
  bx1 uuid; bx3 uuid; bx4 uuid; c1 jsonb; c2 jsonb; c3 jsonb; p1 jsonb; r jsonb; r2 jsonb; w jsonb; x jsonb; a jsonb[]; j uuid; pk uuid; pk2 uuid; t0 timestamptz; sd uuid; ids uuid[]; txt text; f record;
  inp uuid; sid uuid; pj uuid; pj2 uuid; bid uuid; lay int; n numeric; passed int := 0; failed text[] := '{}';
begin
  -- 0165: a cycle needs a real moly: every batch made in this test gets one (undone with the test)
  execute $t$create function pg_temp.test_moly() returns trigger language plpgsql security definer set search_path to 'public' as $f$ declare m uuid; begin
    insert into molies(moly_no, moly_type_id, site_id, status) values ('TEST-' || new.id, (select x.id from moly_types x where x.diameter = coalesce(new.holder_size, 80) and x.deleted_at is null order by x.code limit 1), new.site_id, 'in_use') returning id into m; insert into batch_molies(batch_id, moly_id, position) values (new.id, m, 1); return new; end $f$ $t$;
  execute 'create trigger zz_test_moly after insert on batches for each row execute function pg_temp.test_moly()';
  insert into devices(auth_user_id, site_id, label) values (u, masma, 'TEST process flow') returning id into dev;
  update people set active = false where role = 'admin' and not coalesce(is_owner, false);   -- only TEST Admin is the Lab Office here
  insert into people(name, role, home_site_id) values ('TEST Day', 'laser', masma) returning id into p_las;
  insert into people(name, role, home_site_id) values ('TEST Incharge', 'supervisor', masma) returning id into p_sup;
  insert into people(name, role, home_site_id) values ('TEST Incharge 2', 'supervisor', masma) returning id into p_sup2;
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into p_adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into p_own;
  insert into people(name, role, home_site_id) values ('TEST Polish', 'polish', masma) returning id into p_pol;
  insert into people(name, role, home_site_id) values ('TEST Lab', 'operator', masma) returning id into p_op;
  insert into parties(name, kind) values ('TEST Outside', 'laser_party') returning id into party;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at)
    select y.s, y.p, dev, now() - interval '400 hours', now() + interval '1 hour' from (values (s_las, p_las), (s_sup, p_sup), (s_sup2, p_sup2), (s_adm, p_adm), (s_own, p_own), (s_pol, p_pol), (s_op, p_op)) y(s, p);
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
  create or replace function pg_temp.lot(s uuid, m_code text, tag int, res text, at_ interval default '0', n int default 4) returns jsonb language plpgsql as $f$
  declare m uuid := (select id from machines where code = m_code); site uuid := (select id from sites where code = 'MASMA'); sd uuid[]; bat uuid := gen_random_uuid(); cyc uuid := gen_random_uuid(); rid uuid := gen_random_uuid(); e jsonb; o jsonb := '[]';
  begin
    with y as (insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) select 'TEST/W/' || tag || '/' || g, '1999' || tag || (1000 + g), site, 1.2, 10, 10, 0.8, 'available' from generate_series(1, n) g returning id, seed_no)
      select array_agg(id order by seed_no) into sd from y;
    insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status)
      values (rid, m, site, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed');
    update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = m;
    e := pg_temp.send(s, 'batch.load', jsonb_build_object('batch_id', bat, 'machine_id', m, 'seed_size', 10, 'holder_size', 80, 'cells', (select jsonb_agg(jsonb_build_object('cell_no', g, 'row', (g - 1) / 6 + 1, 'col', (g - 1) % 6 + 1, 'piece_type', 'seed', 'piece_id', sd[g])) from generate_series(1, n) g)), '298 hours'); o := o || e;
    if res = 'loaded' then return jsonb_build_object('batch', bat, 'seeds', to_jsonb(sd), 'log', o); end if;
    e := pg_temp.send(s, 'cycle.start', jsonb_build_object('cycle_id', cyc, 'machine_id', m, 'start_at', now() - interval '297 hours', 'photos', pg_temp.photo()), '297 hours'); o := o || e;
    e := pg_temp.send(s, 'cycle.end', jsonb_build_object('cycle_id', cyc, 'end_at', now() - interval '100 hours', 'reason_id', (select id from closure_reasons where name = 'Duration Completed'), 'free_machine', true,
      'heights', (select jsonb_agg(jsonb_build_object('cell_no', g, 'final', 3.0)) from generate_series(1, n) g), 'is_final', false, 'photos', pg_temp.photo())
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
  -- the list as a phone reads it; one line of it
  create or replace function pg_temp.wait(s uuid) returns jsonb language plpgsql as $f$ begin perform set_config('request.headers', json_build_object('x-person-session', s)::text, true); return box_waiting(); end $f$;
  create or replace function pg_temp.line(k text) returns jsonb language sql as $f$ select e from jsonb_array_elements(box_waiting()->'lots') e where e->>'key' like k limit 1 $f$;
  create or replace function pg_temp.ask(k text, bx uuid) returns jsonb language sql as $f$ select jsonb_build_object('lots', jsonb_build_array(jsonb_build_object('key', k, 'box_id', bx))) $f$;
  -- a separated lot of 4 with one total and a packet, accepted by the Lab Office; {batch, packet, input, send}
  create or replace function pg_temp.sep(s_sup uuid, s_las uuid, s_adm uuid, mac text, tag int, p_las uuid, fin boolean default false) returns jsonb language plpgsql as $f$
  declare cc jsonb := pg_temp.lot(s_sup, mac, tag, 'chocolate'); bid uuid := (cc->>'batch')::uuid; j uuid := gen_random_uuid(); inp uuid; sid uuid := gen_random_uuid(); pk uuid := gen_random_uuid(); r jsonb; begin
    if fin then update cycles set is_final = true where id = (cc->>'cycle')::uuid; end if;
    inp := pg_temp.issue(s_sup, s_las, j, 'chocolate', array[(cc->>'choc')::uuid], '["Separate","Same Ht Facing"]', p_las);
    r := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', sid, 'job_id', j, 'dest', 'lab', 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'separate',
      'layout_version', (select layout_version from batches where id = bid), 'total_weight', 90, 'packet', jsonb_build_object('box_id', pk, 'name', 'x'), 'rows', (select jsonb_agg(jsonb_build_object('cell_no', g, 'before', 2.9, 'height', 2.503)) from generate_series(1, 4) g)))));
    if r->>'status' <> 'applied' then raise exception 'laser.send: %', r; end if;
    r := pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', sid)); if r->>'status' <> 'applied' then raise exception 'accept: %', r; end if;
    return jsonb_build_object('batch', bid, 'packet', pk, 'input', inp, 'send', sid); end $f$;
  create or replace function pg_temp.polish(s uuid, j uuid, bat uuid, cells jsonb, pol uuid) returns jsonb language sql as $f$
    select pg_temp.send(s, 'polish.issue', jsonb_build_object('job_id', j, 'batch_id', bat, 'side', 'growth', 'issued_to', pol, 'layout_version', (select layout_version from batches where id = bat), 'cells', cells)) $f$;
  create or replace function pg_temp.back(s uuid, j uuid, ct numeric, cells int[]) returns jsonb language sql as $f$
    select pg_temp.send(s, 'polish.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'total_weight', ct, 'photos', pg_temp.photo(), 'cells', to_jsonb(cells), 'rows', (select jsonb_agg(jsonb_build_object('cell_no', c, 'before', 2.503, 'after', 2.497)) from unnest(cells) c))) $f$;
  create or replace function pg_temp.ct(box uuid) returns text language sql as $f$ select concat_ws(' ', x.ct::float8, x.about, x.missing) from pieces_ct(array(select id from blocks where box_id = box)) x $f$;

  -- who asks: the session of this person for a direct call
  create or replace function pg_temp.as_(s uuid) returns void language plpgsql as $f$ begin perform set_config('request.headers', json_build_object('x-person-session', s)::text, true); end $f$;
  create or replace function pg_temp.card(s uuid, i uuid) returns jsonb language plpgsql as $f$ begin perform pg_temp.as_(s); return (select e from jsonb_array_elements(my_handovers()->'pending') e where e->>'id' = i::text); end $f$;
  create or replace function pg_temp.job(s uuid, i uuid) returns jsonb language plpgsql as $f$ begin perform pg_temp.as_(s); return (select e from jsonb_array_elements(laser_snapshot()->'pending') e where e->>'id' = i::text); end $f$;
  create or replace function pg_temp.lv(b uuid) returns int language sql as $f$ select layout_version from batches where id = b $f$;

  insert into people(name, role, home_site_id) values ('TEST Plain Admin', 'supervisor', masma) returning id into p_pa;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at) values (s_pa, p_pa, dev, now() - interval '400 hours', now() + interval '1 hour');

  -- a separated chocolate of n pieces on a new laser job; {batch, job, chocolate input}
  create or replace function pg_temp.start(s_sup uuid, s_las uuid, p_las uuid, mac text, tag int, n int) returns jsonb language plpgsql as $f$
  declare c jsonb := pg_temp.lot(s_sup, mac, tag, 'chocolate', '0', n); j uuid := gen_random_uuid(); inp uuid := gen_random_uuid(); begin
    perform pg_temp.send(s_sup, 'laser.issue', jsonb_build_object('job_id', j, 'operation', 'facing', 'person_id', p_las, 'processes', '["Separate","Same Ht Facing"]'::jsonb, 'target_um', 2500, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'chocolate', 'piece_id', c->>'choc', 'input_id', inp))), '3 hours');
    perform pg_temp.send(s_las, 'handover.confirm', jsonb_build_object('id', j), '2 hours');
    return jsonb_build_object('batch', c->>'batch', 'job', j, 'input', inp); end $f$;
  -- the next k pieces leave the laser for polish and are released; returns the polish job (not yet accepted)
  create or replace function pg_temp.wave(s_sup uuid, s_las uuid, p_sup uuid, lot jsonb, k int, ct numeric) returns uuid language plpgsql as $f$
  declare j uuid := (lot->>'job')::uuid; kk uuid[]; a jsonb; r jsonb; w jsonb; begin
    kk := array(select i.id from laser_job_inputs i where i.job_id = j and i.status = 'pending' and i.piece_type <> 'chocolate' order by piece_no limit k);
    if cardinality(kk) = 0 then
      w := jsonb_build_object('kind', 'lot', 'input_id', lot->>'input', 'layout_version', pg_temp.lv((lot->>'batch')::uuid), 'blocks_total', ct, 'rows', (select jsonb_agg(jsonb_build_object('cell_no', g, 'before', 3.0, 'height', 2.5)) from generate_series(1, k) g));
    else
      w := jsonb_build_object('kind', 'lot', 'blocks_total', ct, 'rows', (select jsonb_agg(jsonb_build_object('input_id', y, 'before', 3.0, 'height', 2.5)) from unnest(kk) y));
    end if;
    a := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'polish', 'approver', p_sup, 'photos', pg_temp.photo(), 'work', jsonb_build_array(w)));
    r := pg_temp.send(s_sup, 'handover.confirm', jsonb_build_object('id', a#>>'{result,gate_id}', 'side', 'growth'));
    if r#>>'{result,polish_job_id}' is null then raise exception 'wave: % %', a, r; end if;
    return (r#>>'{result,polish_job_id}')::uuid; end $f$;
  create or replace function pg_temp.n(j uuid) returns int language sql as $f$ select count(*)::int from polish_job_pieces where job_id = j $f$;
  create or replace function pg_temp.out(s uuid, j uuid, ct numeric, cells int[], bat uuid) returns jsonb language sql as $f$
    select pg_temp.send(s, 'polish.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'total_weight', ct, 'photos', pg_temp.photo(), 'cells', to_jsonb(cells), 'layout_version', case when bat is null then null else pg_temp.lv(bat) end,
      'rows', (select jsonb_agg(jsonb_build_object('cell_no', cell_no, 'before', height_before, 'after', height_before - 0.01)) from polish_job_pieces where job_id = j and cell_no = any(cells)))) $f$;
  create or replace function pg_temp.cells(j uuid) returns int[] language sql as $f$ select array(select cell_no from polish_job_pieces where job_id = j order by cell_no) $f$;
  create or replace function pg_temp.waves(j uuid) returns text language sql as $f$ select string_agg(concat_ws(':', wave_no, pcs, ct::float8, case when cancelled_at is not null then 'off' end), ' ' order by wave_no) from polish_waves where job_id = j $f$;
  -- pieces of a batch still out at polish
  create or replace function pg_temp.out_left(bat uuid) returns int language sql as $f$ select count(*)::int from polish_job_pieces p join polish_jobs j on j.id = p.job_id where j.batch_id = bat and j.status = 'issued' and j.deleted_at is null $f$;

  -- W1 19 of 30 first: one card, written down as wave 1
  c1 := pg_temp.lot(s_sup, 'PE08', 9, 'loaded');   -- (warm up the batch trigger)
  c1 := pg_temp.start(s_sup, s_las, p_las, 'PE07', 1, 30); bid := (c1->>'batch')::uuid;
  pj := pg_temp.wave(s_sup, s_las, p_sup, c1, 19, 57); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj));
  w1ct := polish_weight_in(pj);
  if pg_temp.n(pj) = 19 and pg_temp.waves(pj) = '1:19:' || w1ct::float8 and (select sent_by = p_las and approved_by = p_sup and accepted_at is not null and sent_at is not null and jsonb_array_length(pieces) = 19 from polish_waves where receipt_job_id = pj)
     then passed := passed + 1; else failed := failed || ('W1 ' || pg_temp.n(pj) || ' ' || coalesce(pg_temp.waves(pj), '-')); end if;

  -- W2 the other 11: until accepted it is a card of its own that says where it will go
  insert into work_drafts(site_id, kind, ref_id, data) values (masma, 'polish', pj, '{"pre":{"1":"3000","2":"2990"},"after":{"1":"2490","2":"2480"},"dia":{"1":"D7","2":"D8"},"held":{"3":"OK · chip"},"heldCt":{"3":"2.9"},"total":"55","photos":[{"id":"x"}],"for":"1,2,3"}');
  update polish_job_pieces set dia_no = 'D-OLD', pre_polish_h = 2.999 where job_id = pj and cell_no = 4; update polish_jobs set notes = 'careful' where id = pj;
  select string_agg(to_jsonb(p)::text, '|' order by cell_no) into before_rows from polish_job_pieces p where job_id = pj;
  select data, version into x, v from work_drafts where kind = 'polish' and ref_id = pj;
  pj2 := pg_temp.wave(s_sup, s_las, p_sup, c1, 11, 33); perform pg_temp.as_(s_pol); w := polish_job_json(pj2);
  if w->>'joins' = (select job_no from polish_jobs where id = pj) and pg_temp.n(pj) = 19 then passed := passed + 1; else failed := failed || ('W2 ' || w::text); end if;

  -- W3 accepted: one card of 30; every row, note and typed number of wave 1 as it was
  r := pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2));
  if r->>'status' = 'applied' and pg_temp.n(pj) = 30 and pg_temp.n(pj2) = 0
     and (select string_agg(to_jsonb(p)::text, '|' order by cell_no) from polish_job_pieces p where job_id = pj and cell_no <= 19) = before_rows
     and (select data = x and version = v from work_drafts where kind = 'polish' and ref_id = pj)
     and (select notes like 'careful · Joined %(+11 pcs)' from polish_jobs where id = pj)
     then passed := passed + 1; else failed := failed || ('W3 ' || r::text || pg_temp.n(pj)); end if;

  -- W4 each wave keeps its own pcs and ct, and the lot's ct is exactly their sum
  if pg_temp.waves(pj) = '1:19:' || w1ct::float8 || ' 2:11:' || (select ct::float8 from polish_waves where receipt_job_id = pj2)
     and polish_weight_in(pj) = (select sum(ct) from polish_waves where job_id = pj) and (select ct from polish_waves where receipt_job_id = pj2) > 0
     then passed := passed + 1; else failed := failed || ('W4 ' || coalesce(pg_temp.waves(pj), '-') || ' in ' || coalesce(polish_weight_in(pj)::text, '-')); end if;

  -- W5 applied twice: the same entry again, and a new accept of an accepted lot, change nothing
  env := jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', 'handover.confirm', 'payload', jsonb_build_object('id', pj2), 'device_time', now(), 'person_session_id', s_pol));
  perform pg_temp.as_(s_pol); r := sync_push(env); r2 := sync_push(env); txt := pg_temp.waves(pj);
  perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2)); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj)); perform polish_join(pj2, now()); perform polish_wave_note(pj, now());
  if pg_temp.n(pj) = 30 and pg_temp.waves(pj) = txt and polish_weight_in(pj) = (select sum(ct) from polish_waves where job_id = pj) and (select count(*) from polish_waves where job_id in (pj, pj2)) = 2
     then passed := passed + 1; else failed := failed || ('W5 ' || r::text || r2::text || pg_temp.waves(pj)); end if;

  -- W6 the phone's list: one card with both waves; all 30 go back in one packet and nothing is left out at polish
  perform pg_temp.as_(s_pol); w := polish_board(); select e into x from jsonb_array_elements(w->'open') e where e->>'id' = pj::text;
  if jsonb_array_length(x->'waves') = 2 and x#>>'{waves,0,pcs}' = '19' and x#>>'{waves,1,here}' = '11' and x#>>'{waves,0,by}' = 'TEST Day' and x#>>'{waves,0,ok_by}' = 'TEST Incharge' and not exists (select 1 from jsonb_array_elements(w->'open') e where e->>'id' = pj2::text)
     then passed := passed + 1; else failed := failed || ('W6 ' || coalesce(x::text, '-')); end if;
  r := pg_temp.out(s_pol, pj, 80, pg_temp.cells(pj), bid);
  if r->>'status' = 'applied' and pg_temp.out_left(bid) = 0 and (select count(*) from blocks b join batch_cells c on c.block_id = b.id where c.batch_id = bid and b.box_id is not null) = 30
     and (r#>>'{result,packets,0,pcs}')::int = 30 and pg_temp.waves(pj) = txt then passed := passed + 1; else failed := failed || ('W7 ' || r::text); end if;

  -- P1 some went back before the next wave: wave 1 still says 19 and its ct; the rest and wave 2 are one card
  c2 := pg_temp.start(s_sup, s_las, p_las, 'PE09', 2, 30); bid := (c2->>'batch')::uuid;
  pj := pg_temp.wave(s_sup, s_las, p_sup, c2, 19, 57); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj)); w1ct := polish_weight_in(pj);
  r := pg_temp.out(s_pol, pj, 14, array[1,2,3,4,5], bid);
  n := polish_weight_in(pj);
  pj2 := pg_temp.wave(s_sup, s_las, p_sup, c2, 11, 33); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2));
  perform pg_temp.as_(s_pol); x := polish_job_json(pj);
  if r->>'status' = 'applied' and pg_temp.n(pj) = 25 and pg_temp.waves(pj) = '1:19:' || w1ct::float8 || ' 2:11:' || (select ct::float8 from polish_waves where receipt_job_id = pj2)
     and x#>>'{waves,0,here}' = '14' and polish_weight_in(pj) = n + (select ct from polish_waves where receipt_job_id = pj2)
     then passed := passed + 1; else failed := failed || ('P1 ' || r::text || pg_temp.n(pj) || ' ' || coalesce(pg_temp.waves(pj), '-') || x::text); end if;
  r := pg_temp.out(s_pol, pj, 60, pg_temp.cells(pj), bid);
  if r->>'status' = 'applied' and pg_temp.out_left(bid) = 0 and (select count(*) from blocks b join batch_cells c on c.block_id = b.id where c.batch_id = bid and b.box_id is not null) = 30
     then passed := passed + 1; else failed := failed || ('P2 ' || r::text); end if;

  -- F1 wave 1 was back already: the next wave is a follow-up card, linked both ways; the closed one is not opened again
  c3 := pg_temp.start(s_sup, s_las, p_las, 'PE10', 3, 4); bid := (c3->>'batch')::uuid;
  pj := pg_temp.wave(s_sup, s_las, p_sup, c3, 2, 6); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj)); perform pg_temp.out(s_pol, pj, 5, array[1,2], bid);
  pj2 := pg_temp.wave(s_sup, s_las, p_sup, c3, 2, 6); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2));
  perform pg_temp.as_(s_pol); x := polish_job_json(pj2); w := polish_job_json(pj);
  if (select status = 'received' from polish_jobs where id = pj) and pg_temp.n(pj) = 2 and pg_temp.n(pj2) = 2 and x->>'follows' = w->>'job_no' and w->>'followed_by' = x->>'job_no' and (select follows_job_id = pj from polish_waves where receipt_job_id = pj2)
     then passed := passed + 1; else failed := failed || ('F1 ' || x::text || w::text); end if;

  -- N1 three waves on one card, numbered as they came
  c4 := pg_temp.start(s_sup, s_las, p_las, 'PE11', 4, 6); bid := (c4->>'batch')::uuid;
  pj := pg_temp.wave(s_sup, s_las, p_sup, c4, 3, 9); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj));
  pj2 := pg_temp.wave(s_sup, s_las, p_sup, c4, 2, 6); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2));
  j := pg_temp.wave(s_sup, s_las, p_sup, c4, 1, 3); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', j));
  if pg_temp.n(pj) = 6 and (select string_agg(wave_no || ':' || pcs, ' ' order by wave_no) from polish_waves where job_id = pj) = '1:3 2:2 3:1' then passed := passed + 1; else failed := failed || ('N1 ' || pg_temp.waves(pj)); end if;

  -- C1 the first wave is the card itself; the polish person cannot take a wave off
  r := pg_temp.send(s_pa, 'polish.cancel', jsonb_build_object('job_id', pj, 'wave', 1, 'reason', 'wrong'));
  r2 := pg_temp.send(s_pol, 'polish.cancel', jsonb_build_object('job_id', pj, 'wave', 2, 'reason', 'wrong'));
  if r->>'error' like 'FIRST_WAVE%' and r2->>'status' <> 'applied' and pg_temp.n(pj) = 6 then passed := passed + 1; else failed := failed || ('C1 ' || r::text || r2::text); end if;
  -- C2 wave 2 taken off by the Shift Incharge: its 2 pieces leave, the other waves and their ct stay
  n := polish_weight_in(pj); select ct into w1ct from polish_waves where job_id = pj and wave_no = 2;
  r := pg_temp.send(s_pa, 'polish.cancel', jsonb_build_object('job_id', pj, 'wave', 2, 'reason', 'sent by mistake'));
  if r->>'status' = 'applied' and pg_temp.n(pj) = 4 and polish_weight_in(pj) = n - w1ct and (select status = 'issued' from polish_jobs where id = pj)
     and (select status = 'cancelled' and pg_temp.n(id) = 2 from polish_jobs where id = pj2) and (select cancelled_at is not null and cancel_reason = 'sent by mistake' from polish_waves where receipt_job_id = pj2) and pg_temp.out_left(bid) = 4
     then passed := passed + 1; else failed := failed || ('C2 ' || r::text || pg_temp.n(pj)); end if;
  r := pg_temp.send(s_pa, 'polish.cancel', jsonb_build_object('job_id', pj, 'wave', 2, 'reason', 'again'));
  if r->>'status' = 'applied' and pg_temp.n(pj) = 4 and polish_weight_in(pj) = n - w1ct then passed := passed + 1; else failed := failed || ('C3 ' || r::text); end if;
  -- C4 a wave that partly went back cannot be taken off; the rest of the card still goes back whole
  perform pg_temp.out(s_pol, pj, 2, array[(select cell_no from polish_job_pieces where job_id = pj and piece_id = (select (pieces->0->>'id')::uuid from polish_waves where receipt_job_id = j))], bid);
  r := pg_temp.send(s_pa, 'polish.cancel', jsonb_build_object('job_id', pj, 'wave', 3, 'reason', 'late'));
  r2 := pg_temp.out(s_pol, pj, 8, pg_temp.cells(pj), bid);
  if r->>'error' like 'WAVE_PARTLY_SENT%' and r2->>'status' = 'applied' and pg_temp.out_left(bid) = 0 then passed := passed + 1; else failed := failed || ('C4 ' || r::text || r2::text); end if;

  -- S1 loose stock: two laser jobs out of one packet make one card; a number that was sent back is never given out again
  insert into storage_boxes(box_no, name, site_id, purpose, auto_fill) values ('PKT-90001', 'TEST source', masma, 'packet', false) returning id into pk;
  update blocks set box_id = pk where id = any(b[1:6]);
  j := gen_random_uuid(); perform pg_temp.issue(s_sup, s_las, j, 'block', b[1:3], '["Same Ht Facing"]', p_las);
  sid := gen_random_uuid(); perform pg_temp.issue(s_sup, s_las, sid, 'block', b[4:6], '["Same Ht Facing"]', p_las);
  pj := pg_temp.wave(s_sup, s_las, p_sup, jsonb_build_object('job', j), 3, 30); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj));
  r := pg_temp.out(s_pol, pj, 9, array[3], null);
  pj2 := pg_temp.wave(s_sup, s_las, p_sup, jsonb_build_object('job', sid), 3, 30); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2));
  if r->>'status' = 'applied' and pg_temp.cells(pj) = array[1,2,4,5,6] and (select string_agg(wave_no || ':' || pcs, ' ' order by wave_no) from polish_waves where job_id = pj) = '1:3 2:3'
     and polish_wave_json(pj)->'source' = '{"total":6,"received":6}'::jsonb /* loose stock: the pieces of its laser jobs, the one sent back too */ then passed := passed + 1; else failed := failed || ('S1 ' || r::text || pg_temp.cells(pj)::text); end if;
  -- S2 another laser job with nothing in common is another card
  j := gen_random_uuid(); perform pg_temp.issue(s_sup, s_las, j, 'block', b[7:8], '["Same Ht Facing"]', p_las);
  pj2 := pg_temp.wave(s_sup, s_las, p_sup, jsonb_build_object('job', j), 2, 20); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2));
  if pg_temp.n(pj2) = 2 and pg_temp.n(pj) = 5 and (select merged_into is null and deleted_at is null from polish_jobs where id = pj2) then passed := passed + 1; else failed := failed || ('S2 ' || pg_temp.n(pj2)); end if;

  -- S3 a wave of loose stock taken off: its pieces are back where they were, none left at polish
  ids := array(select (e->>'id')::uuid from polish_waves w, jsonb_array_elements(w.pieces) e where w.job_id = pj and w.wave_no = 2);
  set constraints all immediate;   -- "back to its packet" runs at the end of a save: this test never commits
  r := pg_temp.send(s_pa, 'polish.cancel', jsonb_build_object('job_id', pj, 'wave', 2, 'reason', 'sent by mistake'));
  if r->>'status' = 'applied' and pg_temp.cells(pj) = array[1,2] and (select count(*) from blocks where id = any(ids) and status <> 'at_polish' and box_id is not null) = 3
     and not exists (select 1 from polish_job_pieces p join polish_jobs y on y.id = p.job_id where p.piece_id = any(ids) and y.status = 'issued' and y.deleted_at is null)
     then passed := passed + 1; else failed := failed || ('S3 ' || r::text || pg_temp.cells(pj)::text || (select string_agg(status || ':' || coalesce(box_id::text, '-'), ',') from blocks where id = any(ids))); end if;

  -- Q1 what has arrived and where the rest is, wave by wave: at the laser, held there, waiting for the approval, waiting to join
  c4 := pg_temp.start(s_sup, s_las, p_las, 'PE12', 5, 30); bid := (c4->>'batch')::uuid;
  pj := pg_temp.wave(s_sup, s_las, p_sup, c4, 9, 27); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj)); perform pg_temp.as_(s_pol); x := polish_job_json(pj);
  if x->'source' = '{"total":30,"received":9,"at_laser":21}'::jsonb and x#>'{waves,0,ids}' is null then passed := passed + 1; else failed := failed || ('Q1 ' || coalesce((x->'source')::text, '-')); end if;
  -- Q2 the next 11: sent and not released yet, then released and not accepted yet, then on the card
  kk := array(select i.id from laser_job_inputs i where i.job_id = (c4->>'job')::uuid and i.status = 'pending' order by piece_no limit 11);
  a1 := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', c4->>'job', 'dest', 'polish', 'approver', p_sup, 'photos', pg_temp.photo(),
    'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'blocks_total', 33, 'rows', (select jsonb_agg(jsonb_build_object('input_id', y, 'before', 3.0, 'height', 2.5)) from unnest(kk) y)))));
  perform pg_temp.as_(s_pol); x := polish_job_json(pj)->'source';
  a2 := pg_temp.send(s_sup, 'handover.confirm', jsonb_build_object('id', a1#>>'{result,gate_id}', 'side', 'growth')); pj2 := (a2#>>'{result,polish_job_id}')::uuid;
  perform pg_temp.as_(s_pol); w := polish_job_json(pj)->'source';
  perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2)); perform pg_temp.as_(s_pol); r := polish_job_json(pj);
  if x = '{"total":30,"received":9,"approval":11,"at_laser":10}'::jsonb and w = '{"total":30,"received":9,"waiting":11,"at_laser":10}'::jsonb and r->'source' = '{"total":30,"received":20,"at_laser":10}'::jsonb
     and jsonb_array_length(r#>'{waves,0,ids}') = 9 and jsonb_array_length(r#>'{waves,1,ids}') = 11
     and (select count(*) from polish_job_pieces where job_id = pj and r#>'{waves,1,ids}' ? piece_id::text) = 11
     then passed := passed + 1; else failed := failed || ('Q2 ' || x::text || w::text || coalesce((r->'source')::text, '-')); end if;
  -- Q3 the last 10: 8 come, 2 are held at the laser: nothing more is coming
  kk := array(select i.id from laser_job_inputs i where i.job_id = (c4->>'job')::uuid and i.status = 'pending' order by piece_no);
  a1 := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', c4->>'job', 'dest', 'polish', 'approver', p_sup, 'photos', pg_temp.photo(),
    'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'blocks_total', 24, 'rows', (select jsonb_agg(case when u.o <= 2 then jsonb_build_object('input_id', u.y, 'hold', true, 'reason', 'chip', 'weight', 3)
      else jsonb_build_object('input_id', u.y, 'before', 3.0, 'height', 2.5) end) from unnest(kk) with ordinality u(y, o))))));
  a2 := pg_temp.send(s_sup, 'handover.confirm', jsonb_build_object('id', a1#>>'{result,gate_id}', 'side', 'growth')); pj2 := (a2#>>'{result,polish_job_id}')::uuid;
  perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2)); perform pg_temp.as_(s_pol); x := polish_job_json(pj)->'source';
  if x = '{"total":30,"received":28,"held":2}'::jsonb then passed := passed + 1; else failed := failed || ('Q3 ' || a1::text || coalesce(x::text, '-')); end if;
  -- Q4 a follow-up card counts what came on the closed one; a closed card carries no count
  c4 := pg_temp.start(s_sup, s_las, p_las, 'PE13', 6, 5); bid := (c4->>'batch')::uuid;
  pj := pg_temp.wave(s_sup, s_las, p_sup, c4, 2, 6); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj)); perform pg_temp.out(s_pol, pj, 5, array[1,2], bid);
  pj2 := pg_temp.wave(s_sup, s_las, p_sup, c4, 2, 6); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2)); perform pg_temp.as_(s_pol); x := polish_job_json(pj2)->'source'; w := polish_job_json(pj);
  if x = '{"total":5,"received":4,"earlier":2,"at_laser":1}'::jsonb and not w ? 'source' then passed := passed + 1; else failed := failed || ('Q4 ' || coalesce(x::text, '-') || coalesce((w->'source')::text, '')); end if;

  -- U1 an unweighed wave is taken off: the ct is that of the waves that stay, never 0
  c4 := pg_temp.start(s_sup, s_las, p_las, 'PE14', 7, 6); bid := (c4->>'batch')::uuid;
  pj := pg_temp.wave(s_sup, s_las, p_sup, c4, 3, 9); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj));
  pj2 := pg_temp.wave(s_sup, s_las, p_sup, c4, 2, 6); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2));
  update polish_waves set ct = null where receipt_job_id = pj2; update polish_jobs set weight_in = null where id = pj;
  r := pg_temp.send(s_pa, 'polish.cancel', jsonb_build_object('job_id', pj, 'wave', 2, 'reason', 'sent by mistake'));
  if r->>'status' = 'applied' and (select weight_in = (select ct from polish_waves where job_id = pj and wave_no = 1) and weight_in > 0 from polish_jobs where id = pj)
     then passed := passed + 1; else failed := failed || ('U1 ' || r::text || coalesce((select weight_in::text from polish_jobs where id = pj), 'null')); end if;
  -- U2 a wave that stays is not weighed: the card's ct is not known, not 0; after a part went back, the part's ct stays off
  pj2 := pg_temp.wave(s_sup, s_las, p_sup, c4, 1, 3); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2));
  update polish_waves set ct = null where job_id = pj and wave_no = 1; update polish_jobs set weight_in = null where id = pj;
  r := pg_temp.send(s_pa, 'polish.cancel', jsonb_build_object('job_id', pj, 'wave', 3, 'reason', 'sent by mistake'));
  txt := coalesce((select weight_in::text from polish_jobs where id = pj), 'null');
  c4 := pg_temp.start(s_sup, s_las, p_las, 'PE15', 8, 6); bid := (c4->>'batch')::uuid;
  pj := pg_temp.wave(s_sup, s_las, p_sup, c4, 4, 12); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj)); w1ct := polish_weight_in(pj);
  perform pg_temp.out(s_pol, pj, 2, array[1], bid); n := w1ct - polish_weight_in(pj);
  pj2 := pg_temp.wave(s_sup, s_las, p_sup, c4, 2, 6); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2));
  r2 := pg_temp.send(s_pa, 'polish.cancel', jsonb_build_object('job_id', pj, 'wave', 2, 'reason', 'sent by mistake'));
  if r->>'status' = 'applied' and txt = 'null' and r2->>'status' = 'applied' and n > 0 and (select weight_in from polish_jobs where id = pj) = w1ct - n
     then passed := passed + 1; else failed := failed || ('U2 ' || r::text || txt || r2::text || n::text); end if;

  -- R1 nothing of it can be called or read from outside
  if (select bool_and(not has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute')) from pg_proc where proname in ('polish_join', 'polish_same_source', 'polish_laser_of', 'polish_join_target', 'polish_wave_note', 'polish_wave_cancel', 'polish_wave_source', 'polish_wave_json'))
     and not has_table_privilege('authenticated', 'polish_waves', 'select') and not has_table_privilege('anon', 'polish_waves', 'select') then passed := passed + 1; else failed := failed || 'R1'::text; end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
