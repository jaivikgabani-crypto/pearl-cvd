-- 0178: pieces weighed together keep that weight (packet, box, label, polish), heights to the µm, the polish lock per piece, "To put in box" without what is at work.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid;
  p_las uuid; p_sup uuid; p_adm uuid; p_own uuid; p_pol uuid; p_op uuid; party uuid; b uuid[];
  s_las uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid(); s_op uuid := gen_random_uuid();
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
  insert into people(name, role, home_site_id) values ('TEST Admin', 'admin', masma) returning id into p_adm;
  insert into people(name, role, home_site_id, is_owner) values ('TEST Owner', 'admin', masma, true) returning id into p_own;
  insert into people(name, role, home_site_id) values ('TEST Polish', 'polish', masma) returning id into p_pol;
  insert into people(name, role, home_site_id) values ('TEST Lab', 'operator', masma) returning id into p_op;
  insert into parties(name, kind) values ('TEST Outside', 'laser_party') returning id into party;
  insert into person_sessions(id, person_id, device_id, started_at, expires_at)
    select y.s, y.p, dev, now() - interval '400 hours', now() + interval '1 hour' from (values (s_las, p_las), (s_sup, p_sup), (s_adm, p_adm), (s_own, p_own), (s_pol, p_pol), (s_op, p_op)) y(s, p);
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
  create or replace function pg_temp.lot(s uuid, m_code text, tag int, res text, at_ interval default '0') returns jsonb language plpgsql as $f$
  declare m uuid := (select id from machines where code = m_code); site uuid := (select id from sites where code = 'MASMA'); sd uuid[]; bat uuid := gen_random_uuid(); cyc uuid := gen_random_uuid(); rid uuid := gen_random_uuid(); e jsonb; o jsonb := '[]';
  begin
    with y as (insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) select 'TEST/W/' || tag || '/' || g, '19998' || tag || '000' || g, site, 1.2, 10, 10, 0.8, 'available' from generate_series(1, 4) g returning id, seed_no)
      select array_agg(id order by seed_no) into sd from y;
    insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status)
      values (rid, m, site, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '300 hours', now() - interval '299 hours', 'completed');
    update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = m;
    e := pg_temp.send(s, 'batch.load', jsonb_build_object('batch_id', bat, 'machine_id', m, 'seed_size', 10, 'holder_size', 80, 'cells', (select jsonb_agg(jsonb_build_object('cell_no', g, 'row', 4, 'col', g, 'piece_type', 'seed', 'piece_id', sd[g])) from generate_series(1, 4) g)), '298 hours'); o := o || e;
    if res = 'loaded' then return jsonb_build_object('batch', bat, 'seeds', to_jsonb(sd), 'log', o); end if;
    e := pg_temp.send(s, 'cycle.start', jsonb_build_object('cycle_id', cyc, 'machine_id', m, 'start_at', now() - interval '297 hours', 'photos', pg_temp.photo()), '297 hours'); o := o || e;
    e := pg_temp.send(s, 'cycle.end', jsonb_build_object('cycle_id', cyc, 'end_at', now() - interval '100 hours', 'reason_id', (select id from closure_reasons where name = 'Duration Completed'), 'free_machine', true,
      'heights', '[{"cell_no":1,"final":3.0},{"cell_no":2,"final":3.1},{"cell_no":3,"final":3.2},{"cell_no":4,"final":3.2}]'::jsonb, 'is_final', false, 'photos', pg_temp.photo())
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
    select pg_temp.send(s, 'polish.issue', jsonb_build_object('job_id', j, 'batch_id', bat, 'side', 'growth', 'issued_to', pol, 'layout_version', (select layout_version from batches where id = bat), 'cells', cells)
      || case when jsonb_array_length(cells) > 0 then jsonb_build_object('total_ct', 22.5 * jsonb_array_length(cells)) else '{}'::jsonb end) $f$;   -- 0193: the entering ct of a part
  create or replace function pg_temp.back(s uuid, j uuid, ct numeric, cells int[]) returns jsonb language sql as $f$
    select pg_temp.send(s, 'polish.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'total_weight', ct, 'photos', pg_temp.photo(), 'cells', to_jsonb(cells), 'rows', (select jsonb_agg(jsonb_build_object('cell_no', c, 'before', 2.503, 'after', 2.497)) from unnest(cells) c))) $f$;
  create or replace function pg_temp.ct(box uuid) returns text language sql as $f$ select concat_ws(' ', x.ct::float8, x.about, x.missing) from pieces_ct(array(select id from blocks where box_id = box)) x $f$;

  -- W1 the laser weighed 4 pieces together: the packet weighs that, no piece gets a made-up ct of its own; box and "to put in box" say the same
  a := array[pg_temp.sep(s_sup, s_las, s_adm, 'PE07', 1, p_las)]; pk := (a[1]->>'packet')::uuid; bid := (a[1]->>'batch')::uuid; w := pg_temp.wait(s_adm); x := pg_temp.line('packet:' || pk);
  r := (select e from jsonb_array_elements(box_board()) e where e->>'id' = pk::text);
  if pg_temp.ct(pk) = '90 f 0' and (x->>'ct')::numeric = 90 and not (x->>'about')::boolean and not exists (select 1 from blocks where box_id = pk and weight is not null)
     and (r#>>'{items,0,lot,ct}')::numeric = 90 and (r#>>'{items,0,lot,pcs}')::int = 4 and (r#>>'{items,0,lot,part}')::numeric = 22.5 then passed := passed + 1; else failed := failed || ('W1 ' || pg_temp.ct(pk) || x::text); end if;
  -- W2 the µm is kept
  if (select array_agg(distinct height) from blocks where box_id = pk) = '{2.503}' and (select max(height) from laser_job_outputs where send_id = (a[1]->>'send')::uuid) = 2.503 then passed := passed + 1; else failed := failed || 'W2'::text; end if;
  -- W3 a corrected total is the new total; the same pieces, the same share
  update laser_job_outputs set weight = 88 where input_id = (a[1]->>'input')::uuid and piece_type = 'chocolate'; txt := pg_temp.ct(pk); update laser_job_outputs set weight = 90 where input_id = (a[1]->>'input')::uuid and piece_type = 'chocolate';
  if txt = '88 f 0' and pg_temp.ct(pk) = '90 f 0' then passed := passed + 1; else failed := failed || ('W3 ' || txt); end if;
  -- W4 half of the batch to polish: its ct is known, the other half still waits for its box as "about"
  pj := gen_random_uuid(); pj2 := gen_random_uuid(); r := pg_temp.polish(s_sup, pj, bid, '[1,2]', p_pol); n := polish_weight_in(pj); w := pg_temp.wait(s_adm); x := pg_temp.line('packet:' || pk);
  if r->>'status' = 'applied' and n = 45 and (x->>'pcs')::int = 2 and (x->>'ct')::numeric = 45 and (x->>'about')::boolean then passed := passed + 1; else failed := failed || ('W4 ' || r::text || coalesce(n::text, '-') || coalesce(x::text, '-')); end if;
  -- W5 the lock is on the piece: a piece twice, or "all pieces" of a phone with an old list, is refused by name; the other half goes, and the packet leaves the list
  a := a || pg_temp.polish(s_sup, gen_random_uuid(), bid, '[2,3]', p_pol) || pg_temp.polish(s_sup, gen_random_uuid(), bid, '[]', p_pol) || pg_temp.polish(s_sup, pj2, bid, '[3,4]', p_pol); w := pg_temp.wait(s_adm);
  if a[2]->>'error' like 'ALREADY_AT_POLISH (piece 2 of%' and a[3]->>'error' like 'ALREADY_AT_POLISH (piece 1, 2 of%' and a[4]->>'status' = 'applied' and pg_temp.line('packet:' || pk) is null then passed := passed + 1; else failed := failed || ('W5 ' || a[2:4]::text); end if;
  -- W6 polish weighs each half when it comes back: loss per half, and the packet weighs both
  r := pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj)); r := pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2)); r := pg_temp.back(s_pol, pj, 44.5, '{1,2}'); txt := pg_temp.ct(pk); r2 := pg_temp.back(s_pol, pj2, 44, '{3,4}');
  -- 0179: each half is its own packet (-A, -B) with the ct polish weighed
  if r#>>'{result,weight_in}' = '45.0000' and r2#>>'{result,weight_in}' = '45.0000' and txt = '45 t 0' and pg_temp.ct((r#>>'{result,packets,0,id}')::uuid) = '44.5 f 0' and r2#>>'{result,packets,0,no}' like '%-B' and pg_temp.ct((r2#>>'{result,packets,0,id}')::uuid) = '44 f 0' and not exists (select 1 from blocks where box_id = pk) then passed := passed + 1; else failed := failed || ('W6 ' || r::text || r2::text || txt || pg_temp.ct(pk)); end if;
  -- W7 one piece weighed on its own: its ct counts, the rest of its lot is "about"
  update blocks set weight = 22 where id = (select block_id from batch_cells where batch_id = bid and cell_no = 1);
  if pg_temp.ct((r#>>'{result,packets,0,id}')::uuid) = '44.25 t 0' then passed := passed + 1; else failed := failed || ('W7 ' || pg_temp.ct((r#>>'{result,packets,0,id}')::uuid)); end if;
  -- W8 acid boiling holds only the polished pieces
  a := array[pg_temp.sep(s_sup, s_las, s_adm, 'PE08', 2, p_las)]; bid := (a[1]->>'batch')::uuid; pj := gen_random_uuid(); r := pg_temp.polish(s_sup, pj, bid, '[1]', p_pol); r := pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj));
  r := pg_temp.back(s_pol, pj, 22, '{1}'); r := pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', r#>>'{result,send_id}')); r := pg_temp.polish(s_sup, gen_random_uuid(), bid, '[1,2]', p_pol); r2 := pg_temp.polish(s_sup, gen_random_uuid(), bid, '[2]', p_pol);
  if r->>'error' like 'ACID_BOILING_PENDING%' and r2->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('W8 ' || r::text || r2::text); end if;
  -- W9 pieces at the laser are not sent to polish
  a := array[pg_temp.sep(s_sup, s_las, s_adm, 'PE09', 3, p_las)]; bid := (a[1]->>'batch')::uuid; pk := (a[1]->>'packet')::uuid; ids := array(select block_id from batch_cells where batch_id = bid order by cell_no); update blocks set weight = 20 where id = ids[1];
  j := gen_random_uuid(); r := pg_temp.send(s_sup, 'laser.issue', jsonb_build_object('job_id', j, 'operation', 'facing', 'person_id', p_las, 'processes', '["Same Ht Facing"]'::jsonb, 'taken_by', p_las, 'batch_id', bid, 'layout_version', (select layout_version from batches where id = bid),
    'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', ids[1], 'input_id', gen_random_uuid()))));
  r2 := pg_temp.polish(s_sup, gen_random_uuid(), bid, '[1,2]', p_pol);
  if r->>'status' = 'applied' and r2->>'error' like 'AT_LASER (piece 1 of%' and pg_temp.ct(pk) = '87.5 t 0' then passed := passed + 1; else failed := failed || ('W9 ' || r::text || r2::text || pg_temp.ct(pk)); end if;
  -- W10 finished blocks (after the final cycle): ct in, and the polish floor adds up to it
  a := array[pg_temp.sep(s_sup, s_las, s_adm, 'PE10', 4, p_las, true)]; pk := (a[1]->>'packet')::uuid; pj := gen_random_uuid(); ids := array(select id from blocks where box_id = pk);
  r := pg_temp.send(s_sup, 'polish.issue', jsonb_build_object('job_id', pj, 'side', 'growth', 'issued_to', p_pol, 'pieces', (select jsonb_agg(jsonb_build_object('piece_type', 'block', 'piece_id', y)) from unnest(ids) y)));
  if r->>'status' = 'applied' and polish_weight_in(pj) = 90 and (select sum(piece_ct('block', y)) from unnest(ids) y) = 90 then passed := passed + 1; else failed := failed || ('W10 ' || r::text || coalesce(polish_weight_in(pj)::text, '-')); end if;
  -- W11 a cycle that ended as separate pieces, weighed together; the next growth ends that weight, a corrected result moves it
  c1 := pg_temp.lot(s_sup, 'PE11', 5, 'pieces'); bid := (c1->>'batch')::uuid; ids := array(select block_id from batch_cells where batch_id = bid); txt := (select concat_ws(' ', ct::float8, about, missing) from pieces_ct(ids));
  update cycles set output_weight = 82 where id = (c1->>'cycle')::uuid; txt := txt || '|' || (select ct::float8 from pieces_ct(ids));
  update cycles set status = 'running' where id = (c1->>'cycle')::uuid; update cycles set status = 'completed' where id = (c1->>'cycle')::uuid; txt := txt || '|' || (select coalesce(ct::text, '-') || missing from pieces_ct(ids));
  if txt = '80 f 0|82|-4' then passed := passed + 1; else failed := failed || ('W11 ' || txt); end if;
  -- W13 pieces of which only some had a share before (PJ/0025: 12 of 16 from the cycle, 4 held): every piece gets one
  ids := array(select id from blocks where id = any(b) order by block_no limit 4); update blocks set weight = null where id = any(ids);
  perform weigh_lot('cycle', gen_random_uuid(), masma, now(), 30, ids[1:3]); perform weigh_lot('polish', gen_random_uuid(), masma, now(), 38, ids);
  if (select concat_ws(' ', ct::float8, about, missing) from pieces_ct(ids)) = '38 f 0' and (select count(*) from weighed_lot_pieces where piece_id = any(ids) and is_current and part > 0) = 4 then passed := passed + 1; else failed := failed || 'W13'::text; end if;
  -- W14 a whole separated batch to polish (PJ/0028): the laser's loss is in the batch's ct already, it does not come off twice; the floor list says the same
  a := array[pg_temp.sep(s_sup, s_las, s_adm, 'PE12', 6, p_las)]; bid := (a[1]->>'batch')::uuid; update laser_jobs set batch_id = bid where id = (select job_id from laser_job_inputs where id = (a[1]->>'input')::uuid);   -- as a phone that issues from the batch
  pj := gen_random_uuid(); r := pg_temp.polish(s_sup, pj, bid, '[1,2,3,4]', p_pol);
  if r->>'status' = 'applied' and polish_weight_in(pj) = 90 and batch_weight_now(bid) = 90 and (floor_batch_json(bid)->>'weight_now')::numeric = 90 then passed := passed + 1; else failed := failed || ('W14 ' || r::text || concat_ws(' ', polish_weight_in(pj), batch_weight_now(bid), floor_batch_json(bid)->>'weight_now')); end if;
  -- W15 a cycle that still has the ct from before the laser (100): the loss comes off once, as before (P1080)
  update cycles set output_weight = 100 where id = (select origin_cycle_id from chocolates where id = (select piece_id from laser_job_inputs where id = (a[1]->>'input')::uuid));
  if batch_weight_now(bid) = 90 and (floor_batch_json(bid)->>'weight_now')::numeric = 90 then passed := passed + 1; else failed := failed || ('W15 ' || concat_ws(' ', batch_weight_now(bid), floor_batch_json(bid)->>'weight_now')); end if;
  -- W16 (0193) part of a batch with no ct of its own: blank, 0, a minus, or none sent is refused for laser and polish, and nothing is made; the entered ct is kept
  a := array[pg_temp.sep(s_sup, s_las, s_adm, 'PE13', 7, p_las)]; bid := (a[1]->>'batch')::uuid; ids := array(select block_id from batch_cells where batch_id = bid order by cell_no);
  j := gen_random_uuid(); x := jsonb_build_object('job_id', j, 'operation', 'facing', 'person_id', p_las, 'processes', '["Same Ht Facing"]'::jsonb, 'taken_by', p_las, 'batch_id', bid, 'layout_version', (select layout_version from batches where id = bid),
    'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', ids[1], 'input_id', gen_random_uuid())));
  pj := gen_random_uuid(); w := jsonb_build_object('job_id', pj, 'batch_id', bid, 'side', 'growth', 'issued_to', p_pol, 'layout_version', (select layout_version from batches where id = bid), 'cells', '[2,3]'::jsonb);
  txt := '';
  for f in select * from unnest(array['{}', '{"total_ct":""}', '{"total_ct":0}', '{"total_ct":-1}', '{"total_ct":null}', '{"total_ct":"abc"}']::jsonb[]) v(c) loop
    r := pg_temp.send(s_sup, 'laser.issue', x || f.c); r2 := pg_temp.send(s_sup, 'polish.issue', w || f.c);
    if r->>'error' like 'WEIGHT_REQUIRED%' and r2->>'error' like 'WEIGHT_REQUIRED%' then txt := txt || '+'; else txt := txt || f.c::text || r::text || r2::text; end if;
  end loop;
  if txt = '++++++' and not exists (select 1 from laser_jobs where id = j) and not exists (select 1 from polish_jobs where id = pj) then passed := passed + 1; else failed := failed || ('W16 ' || txt); end if;
  r := pg_temp.send(s_sup, 'laser.issue', x || '{"total_ct":"21.5"}'); r2 := pg_temp.send(s_sup, 'polish.issue', w || '{"total_ct":44}');
  if r->>'status' = 'applied' and (select input_weight from laser_jobs where id = j) = 21.5 and (select issue_weight from laser_job_inputs where job_id = j) = 21.5 and r2->>'status' = 'applied' and polish_weight_in(pj) = 44 then passed := passed + 1; else failed := failed || ('W17 ' || r::text || r2::text); end if;
  -- W12 nobody reads or writes it around the functions
  if not has_table_privilege('authenticated', 'weighed_lots', 'select') and not has_table_privilege('authenticated', 'weighed_lot_pieces', 'update') and not has_table_privilege('anon', 'weighed_lots', 'select')
     and not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname in ('pieces_ct', 'weigh_lot', 'weigh_lot_fix', 'weigh_cycle', 'piece_lot', 'polish_ct_known', 'piece_at_work') and has_function_privilege('authenticated', oid, 'execute'))
     and (select bool_and(relrowsecurity) from pg_class where relname in ('weighed_lots', 'weighed_lot_pieces')) then passed := passed + 1; else failed := failed || 'W12'::text; end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
