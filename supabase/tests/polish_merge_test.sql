-- 0188: the laser sends part of a job ahead to polish and the rest later: one open polish job, one send, one packet.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  p_sup2 uuid; s_sup2 uuid := gen_random_uuid(); c4 jsonb; gt uuid; it jsonb; px jsonb; kk uuid[]; a1 jsonb; a2 jsonb; a3 jsonb; a4 jsonb; a5 jsonb; bp uuid; k_ uuid;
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
    select pg_temp.send(s, 'polish.issue', jsonb_build_object('job_id', j, 'batch_id', bat, 'side', 'growth', 'issued_to', pol, 'layout_version', (select layout_version from batches where id = bat), 'cells', cells)) $f$;
  create or replace function pg_temp.back(s uuid, j uuid, ct numeric, cells int[]) returns jsonb language sql as $f$
    select pg_temp.send(s, 'polish.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'total_weight', ct, 'photos', pg_temp.photo(), 'cells', to_jsonb(cells), 'rows', (select jsonb_agg(jsonb_build_object('cell_no', c, 'before', 2.503, 'after', 2.497)) from unnest(cells) c))) $f$;
  create or replace function pg_temp.ct(box uuid) returns text language sql as $f$ select concat_ws(' ', x.ct::float8, x.about, x.missing) from pieces_ct(array(select id from blocks where box_id = box)) x $f$;

  -- who asks: the session of this person for a direct call
  create or replace function pg_temp.as_(s uuid) returns void language plpgsql as $f$ begin perform set_config('request.headers', json_build_object('x-person-session', s)::text, true); end $f$;
  create or replace function pg_temp.card(s uuid, i uuid) returns jsonb language plpgsql as $f$ begin perform pg_temp.as_(s); return (select e from jsonb_array_elements(my_handovers()->'pending') e where e->>'id' = i::text); end $f$;
  create or replace function pg_temp.job(s uuid, i uuid) returns jsonb language plpgsql as $f$ begin perform pg_temp.as_(s); return (select e from jsonb_array_elements(laser_snapshot()->'pending') e where e->>'id' = i::text); end $f$;
  create or replace function pg_temp.lv(b uuid) returns int language sql as $f$ select layout_version from batches where id = b $f$;

  -- a chocolate of 4: separate + facing, sent to polish in two halves; returns the job ids before the second is accepted
  create or replace function pg_temp.two(s_sup uuid, s_las uuid, s_pol uuid, p_sup uuid, p_las uuid, mac text, tag int, side2 text default 'growth') returns jsonb language plpgsql as $f$
  declare c jsonb := pg_temp.lot(s_sup, mac, tag, 'chocolate'); bid uuid := (c->>'batch')::uuid; j uuid := gen_random_uuid(); inp uuid := gen_random_uuid(); r jsonb; a1 jsonb; a2 jsonb; pj uuid; pj2 uuid; kk uuid[]; begin
    r := pg_temp.send(s_sup, 'laser.issue', jsonb_build_object('job_id', j, 'operation', 'facing', 'person_id', p_las, 'processes', '["Separate","Same Ht Facing"]'::jsonb, 'target_um', 2500, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'chocolate', 'piece_id', c->>'choc', 'input_id', inp))), '3 hours');
    perform pg_temp.send(s_las, 'handover.confirm', jsonb_build_object('id', j), '2 hours');
    a1 := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'polish', 'approver', p_sup, 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'input_id', inp, 'layout_version', pg_temp.lv(bid), 'blocks_total', 46, 'rows', '[{"cell_no":1,"before":3.0,"height":2.5},{"cell_no":2,"before":3.1,"height":2.503}]'::jsonb))));
    r := pg_temp.send(s_sup, 'handover.confirm', jsonb_build_object('id', a1#>>'{result,gate_id}', 'side', 'growth')); pj := (r#>>'{result,polish_job_id}')::uuid;
    perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj));
    kk := array(select i.id from laser_job_inputs i where i.job_id = j and i.status = 'pending' order by piece_no);
    a2 := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'polish', 'approver', p_sup, 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'blocks_total', 45, 'rows', jsonb_build_array(jsonb_build_object('input_id', kk[1], 'before', 3.2, 'height', 2.5), jsonb_build_object('input_id', kk[2], 'before', 3.2, 'height', 2.5))))));
    r := pg_temp.send(s_sup, 'handover.confirm', jsonb_build_object('id', a2#>>'{result,gate_id}', 'side', side2)); pj2 := (r#>>'{result,polish_job_id}')::uuid;
    if pj is null or pj2 is null then raise exception 'two: % %', a2, r; end if;
    return jsonb_build_object('batch', bid, 'pj', pj, 'pj2', pj2); end $f$;
  create or replace function pg_temp.n(j uuid) returns int language sql as $f$ select count(*)::int from polish_job_pieces where job_id = j $f$;
  create or replace function pg_temp.out(s uuid, j uuid, ct numeric, cells int[], bat uuid) returns jsonb language sql as $f$
    select pg_temp.send(s, 'polish.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'total_weight', ct, 'photos', pg_temp.photo(), 'cells', to_jsonb(cells), 'layout_version', case when bat is null then null else pg_temp.lv(bat) end,
      'rows', (select jsonb_agg(jsonb_build_object('cell_no', cell_no, 'before', height_before, 'after', height_before - 0.01)) from polish_job_pieces where job_id = j and cell_no = any(cells)))) $f$;

  -- J1 the second lot joins the open job: one job, 4 pieces, the two ct added; the typed work stays, the total and photo of the draft go
  c1 := pg_temp.lot(s_sup, 'PE08', 9, 'loaded');   -- (warm up the batch trigger)
  c1 := pg_temp.two(s_sup, s_las, s_pol, p_sup, p_las, 'PE07', 1); pj := (c1->>'pj')::uuid; pj2 := (c1->>'pj2')::uuid; bid := (c1->>'batch')::uuid;
  insert into work_drafts(site_id, kind, ref_id, data) values (masma, 'polish', pj, '{"after":{"1":"2.49"},"pre":{"1":"2.5"},"dia":{"1":"D7"},"total":"45","photos":[{"id":"x"}]}');
  r := pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2));
  select data into x from work_drafts where kind = 'polish' and ref_id = pj;
  if r->>'status' = 'applied' and pg_temp.n(pj) = 4 and pg_temp.n(pj2) = 0 and (select merged_into = pj and deleted_at is not null from polish_jobs where id = pj2) and polish_weight_in(pj) = 91
     and x->'after'->>'1' = '2.49' and x->'dia'->>'1' = 'D7' and x->'pre'->>'1' = '2.5' and not x ?| array['total', 'photos'] and (select version from work_drafts where kind = 'polish' and ref_id = pj) = 2 then passed := passed + 1; else failed := failed || ('J1 ' || r::text || pg_temp.n(pj) || ' ' || coalesce(x::text, '-')); end if;
  -- J2 the list at polish shows one job
  perform pg_temp.as_(s_pol); w := polish_board();
  if (w->'open')::text like '%' || pj::text || '%' and (w->'open')::text not like '%' || pj2::text || '%' then passed := passed + 1; else failed := failed || 'J2 board'::text; end if;
  -- J3 the same receipt again changes nothing
  r := pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2)); r2 := pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj));
  if pg_temp.n(pj) = 4 and polish_weight_in(pj) = 91 and (select count(*) from polish_jobs where batch_id = bid and deleted_at is null) = 1 and (select length(notes) - length(replace(notes, 'Joined', '')) from polish_jobs where id = pj) = 6 then passed := passed + 1; else failed := failed || ('J3 ' || r::text || r2::text); end if;
  -- J4 the history: two receipts of 2 pieces each with their own ct; the second says which job it joined
  perform pg_temp.as_(s_adm); w := issue_history('polish', null, null, 100);
  select e into x from jsonb_array_elements(w->'rows') e where e->>'id' = pj::text; select e into r2 from jsonb_array_elements(w->'rows') e where e->>'id' = pj2::text;
  if (x->>'pcs')::int = 2 and (r2->>'pcs')::int = 2 and (x->>'ct')::numeric = 46 and (r2->>'ct')::numeric = 45 and r2->>'joined' = (select job_no from polish_jobs where id = pj) and jsonb_array_length(x->'lines') = 2 and jsonb_array_length(r2->'lines') = 2 then passed := passed + 1; else failed := failed || ('J4 ' || coalesce(x::text, '-') || coalesce(r2::text, '-')); end if;
  -- J5 all 4 back at once: one new packet with all of them, not a letter of the first one
  r := pg_temp.out(s_pol, pj, 88, array[1,2,3,4], bid);
  if r->>'status' = 'applied' and jsonb_array_length(r#>'{result,packets}') = 1 and (r#>>'{result,packets,0,pcs}')::int = 4 and r#>>'{result,packets,0,no}' ~ '^PKT-[0-9]+$' and r#>>'{result,packets,0,no}' <> 'PKT-1'
     and (select count(distinct box_id) from blocks b join batch_cells c on c.block_id = b.id where c.batch_id = bid) = 1 then passed := passed + 1; else failed := failed || ('J5 ' || r::text); end if;

  -- J6 "only some" after a join: the part is no second receipt, the rest goes back as one packet
  c2 := pg_temp.two(s_sup, s_las, s_pol, p_sup, p_las, 'PE09', 2); pj := (c2->>'pj')::uuid; pj2 := (c2->>'pj2')::uuid; bid := (c2->>'batch')::uuid;
  perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2));
  r := pg_temp.out(s_pol, pj, 22, array[1], bid);
  perform pg_temp.as_(s_adm); w := issue_history('polish', null, null, 100);
  if r->>'status' = 'applied' and pg_temp.n(pj) = 3 and (r#>>'{result,packets,0,pcs}')::int = 1
     and (select sum((e->>'pcs')::int) from jsonb_array_elements(w->'rows') e where e->>'kind' = 'polish' and e->>'id' in (select id::text from polish_jobs where batch_id = bid)) = 4 then passed := passed + 1; else failed := failed || ('J6 ' || r::text || pg_temp.n(pj)); end if;
  r := pg_temp.out(s_pol, pj, 66, array[2,3,4], bid);
  if r->>'status' = 'applied' and jsonb_array_length(r#>'{result,packets}') = 1 and (r#>>'{result,packets,0,pcs}')::int = 3 then passed := passed + 1; else failed := failed || ('J7 ' || r::text); end if;

  -- J8 another side is another job
  c3 := pg_temp.two(s_sup, s_las, s_pol, p_sup, p_las, 'PE10', 3, 'seed'); pj := (c3->>'pj')::uuid; pj2 := (c3->>'pj2')::uuid;
  r := pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2));
  if pg_temp.n(pj) = 2 and pg_temp.n(pj2) = 2 and (select merged_into is null and deleted_at is null from polish_jobs where id = pj2) then passed := passed + 1; else failed := failed || ('J8 ' || r::text); end if;
  -- J9 the first job already went: the later lot is its own job
  c4 := pg_temp.two(s_sup, s_las, s_pol, p_sup, p_las, 'PE11', 4); pj := (c4->>'pj')::uuid; pj2 := (c4->>'pj2')::uuid; bid := (c4->>'batch')::uuid;
  r := pg_temp.out(s_pol, pj, 44, array[1,2], bid); r2 := pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2));
  if r->>'status' = 'applied' and r2->>'status' = 'applied' and pg_temp.n(pj2) = 2 and (select merged_into is null from polish_jobs where id = pj2) then passed := passed + 1; else failed := failed || ('J9 ' || r::text || r2::text); end if;

  -- J11 loose stock blocks (no batch): the joined pieces are numbered on, the first ones keep theirs
  j := gen_random_uuid(); inp := pg_temp.issue(s_sup, s_las, j, 'block', b[1:4], '["Same Ht Facing"]', p_las); a := '{}';
  kk := array(select i.id from laser_job_inputs i where i.job_id = j order by piece_no);
  for n in 0..1 loop
    r := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'polish', 'approver', p_sup, 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'blocks_total', 20, 'rows', jsonb_build_array(jsonb_build_object('input_id', kk[(2 * n + 1)::int], 'before', 4, 'height', 3.5), jsonb_build_object('input_id', kk[(2 * n + 2)::int], 'before', 4, 'height', 3.5))))));
    r2 := pg_temp.send(s_sup, 'handover.confirm', jsonb_build_object('id', r#>>'{result,gate_id}', 'side', 'growth')); pj2 := (r2#>>'{result,polish_job_id}')::uuid;
    if pj2 is null then raise exception 'J11: % %', r, r2; end if;
    if n = 0 then pj := pj2; end if;
    perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2));
  end loop;
  if pg_temp.n(pj) = 4 and (select string_agg(cell_no::text, ',' order by cell_no) from polish_job_pieces where job_id = pj) = '1,2,3,4' and (select merged_into = pj from polish_jobs where id = pj2) then passed := passed + 1; else failed := failed || ('J11 ' || pg_temp.n(pj)); end if;

  -- J10 nothing of it can be called from outside
  if (select bool_and(not has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute')) from pg_proc where proname in ('polish_join', 'polish_receipt_keep')) then passed := passed + 1; else failed := failed || 'J10'::text; end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
