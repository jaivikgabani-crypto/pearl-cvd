-- 0179: laser lots sent in parts, seeds from slices, the approval before polish, packets with a letter, drafts, Final to the laser, the paged history.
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

  -- ── a chocolate of 4 sent in two parts. A1 the target is on the board
  c1 := pg_temp.lot(s_sup, 'PE07', 1, 'chocolate'); bid := (c1->>'batch')::uuid; j := gen_random_uuid(); inp := gen_random_uuid();
  r := pg_temp.send(s_sup, 'laser.issue', jsonb_build_object('job_id', j, 'operation', 'facing', 'person_id', p_las, 'processes', '["Separate","Same Ht Facing"]'::jsonb, 'target_um', 2500, 'slices_per', 4, 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'chocolate', 'piece_id', c1->>'choc', 'input_id', inp))), '3 hours');
  perform pg_temp.send(s_las, 'handover.confirm', jsonb_build_object('id', j), '2 hours'); x := pg_temp.job(s_las, j);
  if r->>'status' = 'applied' and (x->>'target_um')::int = 2500 and (x->>'slices_per')::int = 4 then passed := passed + 1; else failed := failed || ('A1 ' || r::text); end if;
  -- A1b a scan shows the target too
  perform pg_temp.as_(s_sup); x := open_job('chocolate', (c1->>'choc')::uuid); if (x->>'target_um')::int = 2500 and (x->>'slices_per')::int = 4 then passed := passed + 1; else failed := failed || ('A1b ' || coalesce(x::text, '-')); end if;
  -- A2 two of the four go to polish: every piece has its number, two wait on the job, the packet is -A
  sid := gen_random_uuid(); px := jsonb_build_object('send_id', sid, 'job_id', j, 'dest', 'polish', 'approver', p_sup, 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'input_id', inp, 'layout_version', pg_temp.lv(bid), 'blocks_total', 46,
    'rows', '[{"cell_no":1,"before":3.0,"height":2.5},{"cell_no":2,"before":3.1,"height":2.503}]'::jsonb)));
  a := array[pg_temp.send(s_las, 'laser.send', px #- '{work,0,blocks_total}'), pg_temp.send(s_las, 'laser.send', jsonb_set(px, '{work,0,blocks_total}', '120')), pg_temp.send(s_las, 'laser.send', jsonb_set(px, '{work,0,rows,0,cell_no}', '9')),
             pg_temp.send(s_las, 'laser.send', jsonb_set(px, '{work,0,rows,0,height}', '3.4')), pg_temp.send(s_las, 'laser.send', jsonb_set(px, '{work,0,rows,0,height}', '0.0025')), pg_temp.send(s_las, 'laser.send', px || jsonb_build_object('approver', p_op))];
  if a[1]->>'error' like 'TOTAL_WEIGHT_REQUIRED%' and a[2]->>'error' like 'WEIGHT_CANNOT_GROW%' and a[3]->>'error' like 'UNKNOWN_CELL%' and a[4]->>'error' like 'HEIGHT_CANNOT_GROW%' and a[5]->>'error' like 'UNIT_MISTAKE%' and a[6]->>'error' like 'APPROVER_REQUIRED%'
     and (select status from chocolates where id = (c1->>'choc')::uuid) = 'at_laser' then passed := passed + 1; else failed := failed || ('A2 ' || a::text); end if;
  a1 := pg_temp.send(s_las, 'laser.send', px); gt := (a1#>>'{result,gate_id}')::uuid; x := pg_temp.job(s_las, j);
  if a1->>'status' = 'applied' and (a1#>>'{result,left}')::int = 2 and a1#>>'{result,packets,0,no}' like 'PKT-%-A' and (a1#>>'{result,packets,0,ct}')::numeric = 46 and (a1#>>'{result,packets,0,pcs}')::int = 2
     and (select string_agg(e->>'cell_no', ',' order by e->>'cell_no') from jsonb_array_elements(x->'inputs') e where e->>'status' = 'pending') = '3,4' and (select count(*) from batch_cells where batch_id = bid and block_id is not null) = 4
     and (select count(*) from blocks where id in (select piece_id from laser_job_inputs where job_id = j and status = 'pending') and status = 'at_laser') = 2 and round(batch_weight_now(bid), 1) between 96 and 98.5 then passed := passed + 1; else failed := failed || ('A2b ' || a1::text || batch_weight_now(bid)); end if;
  -- A3 the gate: polish has nothing yet; the sender, the lab, polish and the owner cannot release it; the side is asked; another Shift Incharge covers
  x := pg_temp.card(s_sup, gt); it := pg_temp.card(s_sup2, gt);
  if (x->>'mine')::boolean and (it->>'mine')::boolean and x->>'gate' = 'polish' and not exists (select 1 from polish_jobs where batch_id = bid) and (x#>>'{send,weight}')::numeric = 46 and not (pg_temp.card(s_las, gt)->>'mine')::boolean and not (pg_temp.card(s_pol, gt)->>'mine')::boolean then passed := passed + 1; else failed := failed || ('A3 ' || coalesce(x::text, '-')); end if;
  a := array[pg_temp.send(s_las, 'handover.confirm', jsonb_build_object('id', gt, 'side', 'growth')), pg_temp.send(s_op, 'handover.confirm', jsonb_build_object('id', gt, 'side', 'growth')), pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', gt, 'side', 'growth')), pg_temp.send(s_own, 'handover.confirm', jsonb_build_object('id', gt, 'side', 'growth')),
             pg_temp.send(s_sup, 'handover.confirm', jsonb_build_object('id', gt)), pg_temp.send(s_adm, 'handover.override', jsonb_build_object('id', gt, 'reason', 'x')), pg_temp.send(s_sup, 'polish.issue', jsonb_build_object('job_id', gen_random_uuid(), 'batch_id', bid, 'side', 'growth', 'issued_to', p_pol, 'cells', '[1]'::jsonb, 'layout_version', pg_temp.lv(bid)))];
  if a[1]->>'error' like 'NOT_YOUR_OWN%' and a[2]->>'status' <> 'applied' and a[3]->>'status' <> 'applied' and a[4]->>'status' <> 'applied' and a[5]->>'error' like 'SIDE_REQUIRED%' and a[6]->>'error' like 'APPROVE_IT%' and a[7]->>'error' like 'NOT_APPROVED%'
     and (select status from handovers where id = gt) = 'pending_receipt' then passed := passed + 1; else failed := failed || ('A3b ' || a::text); end if;
  r := pg_temp.send(s_sup2, 'handover.confirm', jsonb_build_object('id', gt, 'side', 'both')); pj := (r#>>'{result,polish_job_id}')::uuid;
  if r->>'status' = 'applied' and (select done_by = p_sup2 and to_person = p_sup from handovers where id = gt) and (select side = 'both' and issued_to = p_pol from polish_jobs where id = pj) and polish_weight_in(pj) = 46 and (select approved_by from laser_sends where id = sid) = p_sup2
     and (pg_temp.card(s_pol, pj)->>'mine')::boolean then passed := passed + 1; else failed := failed || ('A3c ' || r::text || coalesce(polish_weight_in(pj)::text, '-')); end if;
  -- A4 the machine does not start while two pieces are at the laser
  begin perform batch_return_guard(bid); exception when others then null; end;
  if (select batch_id from laser_jobs where id = j) = bid and (select status from laser_jobs where id = j) = 'partly_received' then passed := passed + 1; else failed := failed || 'A4'::text; end if;
  -- A5 the other two: never more than the chocolate weighed (100 - 46); packet -B; the batch weighs both parts, the loss does not come off twice
  kk := array(select i.id from laser_job_inputs i where i.job_id = j and i.status = 'pending' order by piece_no); sid := gen_random_uuid();
  px := jsonb_build_object('send_id', sid, 'job_id', j, 'dest', 'polish', 'approver', p_sup, 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'blocks_total', 45, 'rows', jsonb_build_array(jsonb_build_object('input_id', kk[1], 'before', 3.2, 'height', 2.5), jsonb_build_object('input_id', kk[2], 'before', 3.2, 'height', 2.5)))));
  r := pg_temp.send(s_las, 'laser.send', jsonb_set(px, '{work,0,blocks_total}', '55')); a2 := pg_temp.send(s_las, 'laser.send', px); gt := (a2#>>'{result,gate_id}')::uuid;
  if r->>'error' like 'WEIGHT_CANNOT_GROW%' and a2->>'status' = 'applied' and a2#>>'{result,packets,0,no}' = replace(a1#>>'{result,packets,0,no}', '-A', '-B') and batch_weight_now(bid) = 91 and (floor_batch_json(bid)->>'weight_now')::numeric = 91
     and (select status = 'received' and abs(loss_weight - 9) < 0.01 from laser_jobs where id = j) then passed := passed + 1; else failed := failed || ('A5 ' || r::text || a2::text || batch_weight_now(bid)); end if;
  -- A6 one is held at the approval: its own ct is asked, the packet weighs the rest, the Lab Office gets the held piece
  k_ := null; k_ := (select block_id from batch_cells where batch_id = bid and cell_no = 4);
  r := pg_temp.send(s_sup, 'handover.confirm', jsonb_build_object('id', gt, 'side', 'growth', 'holds', jsonb_build_array(jsonb_build_object('id', k_, 'reason', 'Crack'))));
  a3 := pg_temp.send(s_sup, 'handover.confirm', jsonb_build_object('id', gt, 'side', 'growth', 'holds', jsonb_build_array(jsonb_build_object('id', k_, 'reason', 'Crack', 'weight', 22)))); pj2 := (a3#>>'{result,polish_job_id}')::uuid;
  if r->>'error' like 'WEIGHT_REQUIRED%' and a3->>'status' = 'applied' and polish_weight_in(pj2) = 23 and batch_weight_now(bid) = 69 and pg_temp.ct((a2#>>'{result,packets,0,id}')::uuid) = '23 f 0' and (select weight from blocks where id = k_) = 22 and (select held_at_cycle is not null from batch_cells where block_id = k_)
     and (select to_person = p_adm and status = 'pending_receipt' and gate is null and jsonb_array_length(pieces) = 1 from handovers where id = md5(gt || '-held')::uuid) and (pg_temp.card(s_pol, pj2)#>>'{send,weight}')::numeric = 23 then passed := passed + 1; else failed := failed || ('A6 ' || r::text || a3::text || concat_ws(' ', polish_weight_in(pj2), batch_weight_now(bid), pg_temp.ct((a2#>>'{result,packets,0,id}')::uuid))); end if;

  -- ── polish. B1 a part comes back: its own packet -C with the ct polish weighed (never added); the last one -D; "4 → 2 + 2 → 1 + 1"
  perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj)); perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj2));
  x := jsonb_build_object('send_id', gen_random_uuid(), 'job_id', pj, 'total_weight', 22.5, 'photos', pg_temp.photo(), 'cells', '[1]'::jsonb, 'layout_version', pg_temp.lv(bid), 'rows', '[{"cell_no":1,"before":2.5,"after":2.49}]'::jsonb);
  a := array[pg_temp.send(s_pol, 'polish.send', jsonb_set(x, '{rows,0,before}', '32.4')), pg_temp.send(s_pol, 'polish.send', jsonb_set(x, '{rows,0,after}', '0.00249')), pg_temp.send(s_pol, 'polish.send', jsonb_set(x, '{rows,0,after}', '2.6'))];
  if a[1]->>'error' like 'UNIT_MISTAKE%' and a[2]->>'error' like 'UNIT_MISTAKE%' and a[3]->>'error' like 'HEIGHT_CANNOT_GROW%' then passed := passed + 1; else failed := failed || ('B1 ' || a::text); end if;
  a4 := pg_temp.send(s_pol, 'polish.send', x); a5 := pg_temp.send(s_pol, 'polish.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', pj, 'total_weight', 22, 'photos', pg_temp.photo(), 'layout_version', pg_temp.lv(bid), 'rows', '[{"cell_no":2,"before":2.503,"after":2.49}]'::jsonb));
  if a4#>>'{result,packets,0,no}' like '%-C' and a5#>>'{result,packets,0,no}' like '%-D' and (a4#>>'{result,packets,0,ct}')::numeric = 22.5 and (a5#>>'{result,packets,0,ct}')::numeric = 22 and a4#>>'{result,packets,0,parent}' like '%-A'
     and (select jsonb_agg((select string_agg(e->>'pcs', '+' order by e->>'no') from jsonb_array_elements(l) e)) from jsonb_array_elements(packet_lineage((a5#>>'{result,packets,0,id}')::uuid)) l) = '["4", "2+2", "1+1"]' then passed := passed + 1; else failed := failed || ('B2 ' || a4::text || a5::text || coalesce(packet_lineage((a5#>>'{result,packets,0,id}')::uuid)::text, '-')); end if;
  -- B2b the polish job page: the packet its pieces came in, with only the pieces of this job
  perform pg_temp.as_(s_pol); x := packet_card(p_job => pj2);
  if jsonb_array_length(x) = 1 and x#>>'{0,no}' = a2#>>'{result,packets,0,no}' and jsonb_typeof(x#>'{0,line}') = 'array' then passed := passed + 1; else failed := failed || ('B2b ' || coalesce(x::text, '-')); end if;
  -- B3 a label of a part is found by a scan and by the packet number
  perform pg_temp.as_(s_sup);
  if scan_lookup(a4#>>'{result,packets,0,no}')->>'type' = 'packet' and scan_lookup('PK PE07-X C1 ' || (a4#>>'{result,packets,0,no}'))->>'no' = a4#>>'{result,packets,0,no}' and packet_card(array[(a4#>>'{result,packets,0,id}')::uuid])#>>'{0,ct}' = '22.5000' then passed := passed + 1; else failed := failed || ('B3 ' || coalesce(scan_lookup(a4#>>'{result,packets,0,no}')::text, '-')); end if;

  -- ── slices. C1 a block of 4 mm into three seeds: kerf, nothing left of the block, a packet of seeds
  j := gen_random_uuid(); inp := pg_temp.issue(s_sup, s_las, j, 'block', array[b[1]], '["Slice","Same Ht Facing"]', p_las); sid := gen_random_uuid();
  px := jsonb_build_object('send_id', sid, 'job_id', j, 'dest', 'lab', 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'seeds_total', 8, 'rows', jsonb_build_array(jsonb_build_object('input_id', inp, 'before', 4, 'slices', '[{"before":0.75,"height":0.7},{"before":0.75,"height":0.7},{"before":0.76,"height":0.7}]'::jsonb)))));
  a := array[pg_temp.send(s_las, 'laser.send', jsonb_set(px, '{work,0,rows,0,slices,0,before}', '2.6')), pg_temp.send(s_las, 'laser.send', px #- '{work,0,rows,0,before}'), pg_temp.send(s_las, 'laser.send', px #- '{work,0,seeds_total}'), pg_temp.send(s_las, 'laser.send', px #- '{work,0,rows,0,slices}')];
  r := pg_temp.send(s_las, 'laser.send', px);
  if a[1]->>'error' like 'KERF%' and a[2]->>'error' like 'HEIGHT_REQUIRED%' and a[3]->>'error' like 'TOTAL_WEIGHT_REQUIRED (weigh all seeds%' and a[4]->>'error' like 'AT_LEAST_ONE_SLICE%' and r->>'status' = 'applied' and (select status from blocks where id = b[1]) = 'consumed'
     and (select count(*) from seeds where from_block_id = b[1] and status = 'available' and height = 0.7 and box_id is not null) = 3 and r#>>'{result,packets,0,holds}' = 'seeds' and (r#>>'{result,packets,0,ct}')::numeric = 8 and r#>>'{result,packets,0,no}' ~ '^PKT-\d+$' then passed := passed + 1; else failed := failed || ('C1 ' || a::text || r::text); end if;
  -- C2 "main block remains": the block and the seeds, two packets -A / -B
  j := gen_random_uuid(); inp := pg_temp.issue(s_sup, s_las, j, 'block', array[b[2]], '["Slice"]', p_las);
  r := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'lab', 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'seeds_total', 2, 'blocks_total', 7, 'rows', jsonb_build_array(jsonb_build_object('input_id', inp, 'before', 4, 'height', 3, 'main_remains', true, 'slices', '[{"before":0.75,"height":0.7}]'::jsonb))))));
  if r->>'status' = 'applied' and jsonb_array_length(r#>'{result,packets}') = 2 and r#>>'{result,packets,0,no}' like '%-A' and r#>>'{result,packets,0,holds}' = 'blocks' and r#>>'{result,packets,1,no}' like '%-B' and (r#>>'{result,packets,1,ct}')::numeric = 2 and (select status = 'available' and height = 3 from blocks where id = b[2]) then passed := passed + 1; else failed := failed || ('C2 ' || r::text); end if;
  -- C2b (0183) only Slice issued: the slices were faced by their own loss, the block that stays was not; with Facing issued it is
  a := '{}'; for txt in select unnest(array['["Slice"]', '["Slice","Same Ht Facing"]']) loop
    insert into blocks(block_no, barcode, site_id, weight, length, width, height, status) values ('TEST/S/X' || cardinality(a), '399999800' || cardinality(a), masma, 10, 10, 10, 4, 'available') returning id into k_; j := gen_random_uuid(); inp := pg_temp.issue(s_sup, s_las, j, 'block', array[k_], txt::jsonb, p_las);
    px := jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'polish', 'approver', p_adm, 'to_polish', '["blocks","seeds"]'::jsonb, 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'seeds_total', 2, 'blocks_total', 7, 'rows', jsonb_build_array(jsonb_build_object('input_id', inp, 'before', 4, 'height', 3, 'main_remains', true, 'slices', '[{"before":0.75,"height":0.7}]'::jsonb)))));
    a := a || pg_temp.send(s_las, 'laser.send', px); if a[cardinality(a)]->>'status' <> 'applied' then a := a || pg_temp.send(s_las, 'laser.send', px || '{"to_polish":["seeds"]}'); end if; end loop;
  if cardinality(a) = 3 and a[1]->>'error' like 'FACED_ONLY%' and a[2]->>'status' = 'applied' and a[3]->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('C2b ' || a::text); end if;
  -- C2c (0183) only separated: one height each, no height before: the vault takes it, polish does not
  c2 := pg_temp.lot(s_sup, 'PE08', 7, 'chocolate'); bid := (c2->>'batch')::uuid; j := gen_random_uuid(); inp := pg_temp.issue(s_sup, s_las, j, 'chocolate', array[(c2->>'choc')::uuid], '["Side DLC","Separate"]', p_las);
  px := jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'lab', 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'input_id', inp, 'layout_version', pg_temp.lv(bid), 'blocks_total', 80, 'rows', (select jsonb_agg(jsonb_build_object('cell_no', y, 'before', null, 'height', 2.9)) from generate_series(1, 4) y))));
  a := array[pg_temp.send(s_las, 'laser.send', px || jsonb_build_object('dest', 'polish', 'approver', p_adm)), pg_temp.send(s_las, 'laser.send', px)];
  if a[1]->>'error' like 'FACED_ONLY%' and a[2]->>'status' = 'applied' and (select count(*) from laser_job_outputs where job_id = j and height = 2.9 and height_before is null) = 4 then passed := passed + 1; else failed := failed || ('C2c ' || a::text); end if;
  update machine_state set batch_id = null where batch_id = bid;
  -- C3 every block of a batch sliced: the batch is done, its seeds know it, nothing of it waits for a machine
  c2 := pg_temp.lot(s_sup, 'PE08', 2, 'chocolate'); bid := (c2->>'batch')::uuid; j := gen_random_uuid(); inp := pg_temp.issue(s_sup, s_las, j, 'chocolate', array[(c2->>'choc')::uuid], '["Separate","Slice"]', p_las);
  update machine_state set batch_id = null where batch_id = bid;
  r := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'lab', 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'input_id', inp, 'layout_version', pg_temp.lv(bid), 'seeds_total', 80,
    'rows', (select jsonb_agg(jsonb_build_object('cell_no', y, 'before', 3.0, 'slices', '[{"before":0.75,"height":0.7},{"before":0.75,"height":0.7}]'::jsonb)) from generate_series(1, 4) y)))));
  if r->>'status' = 'applied' and (select count(*) from seeds where from_batch_id = bid) = 8 and (select status from batches where id = bid) = 'completed' and (r#>>'{result,packets,0,pcs}')::int = 8 then passed := passed + 1; else failed := failed || ('C3 ' || r::text || (select status from batches where id = bid)); end if;
  perform pg_temp.as_(s_sup); x := piece_codes(array[r#>>'{result,packets,0,no}']);
  if x->(r#>>'{result,packets,0,no}')->>'batch_id' = bid::text then passed := passed + 1; else failed := failed || ('C4 ' || x::text); end if;

  -- ── D1 Seed Remove: blocks -A and seeds -B, each with one ct; the batch weighs its blocks; the seeds to polish too when asked
  c3 := pg_temp.lot(s_sup, 'PE09', 3, 'chocolate'); bid := (c3->>'batch')::uuid; j := gen_random_uuid(); inp := pg_temp.issue(s_sup, s_las, j, 'chocolate', array[(c3->>'choc')::uuid], '["Separate","Seed Remove","Same Ht Facing"]', p_las); sid := gen_random_uuid();
  px := jsonb_build_object('send_id', sid, 'job_id', j, 'dest', 'polish', 'photos', pg_temp.photo(), 'to_polish', '["blocks","seeds"]'::jsonb, 'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'input_id', inp, 'layout_version', pg_temp.lv(bid), 'blocks_total', 84, 'seeds_total', 4,
    'rows', (select jsonb_agg(jsonb_build_object('cell_no', y, 'before', 3.0, 'height', 2.2, 'seed', '{"before":0.8,"height":0.7}'::jsonb)) from generate_series(1, 4) y))));
  r := pg_temp.send(s_las, 'laser.send', px #- '{work,0,rows,2,seed}'); a1 := pg_temp.send(s_las, 'laser.send', px); gt := (a1#>>'{result,gate_id}')::uuid;
  if r->>'error' like 'SEED_REQUIRED%' and a1->>'status' = 'applied' and a1#>>'{result,packets,0,holds}' = 'blocks' and (a1#>>'{result,packets,0,ct}')::numeric = 84 and a1#>>'{result,packets,0,no}' like '%-A' and a1#>>'{result,packets,1,holds}' = 'seeds' and (a1#>>'{result,packets,1,ct}')::numeric = 4 and a1#>>'{result,packets,1,no}' like '%-B'
     and batch_weight_now(bid) = 84 and (select to_person from handovers where id = gt) = p_adm and (a1#>>'{result,to_polish}')::int = 8 then passed := passed + 1; else failed := failed || ('D1 ' || r::text || a1::text || batch_weight_now(bid)); end if;
  r := pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', gt, 'side', 'growth', 'total_ct', 0));   -- 0194: never to polish with 0 ct
  a2 := pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', gt, 'side', 'growth')); pj := (a2#>>'{result,polish_jobs,0}')::uuid; pj2 := (a2#>>'{result,polish_jobs,1}')::uuid;
  if r->>'error' like 'WEIGHT_REQUIRED%' and a2->>'status' = 'applied' and polish_weight_in(pj) = 84 and polish_weight_in(pj2) = 4 and (pg_temp.card(s_pol, pj)#>>'{send,weight}')::numeric = 84 and (pg_temp.card(s_pol, pj2)#>>'{send,weight}')::numeric = 4 then passed := passed + 1; else failed := failed || ('D2 ' || a2::text || concat_ws(' ', polish_weight_in(pj), polish_weight_in(pj2), pg_temp.card(s_pol, pj2)->>'send')); end if;
  -- D3 polish turns the blocks back: the laser has them again (not the approver), corrects the total, a new approval; the same limit as before
  r := pg_temp.send(s_pol, 'handover.reject', jsonb_build_object('id', pj, 'reason', 'ct')); select * into f from handovers where id = md5(pj || '-back')::uuid; sd := (select id from laser_job_outputs where send_id = sid and lot = 'blocks');
  px := jsonb_build_object('id', f.id, 'dest', 'polish', 'approver', p_sup, 'photos', pg_temp.photo(), 'fixes', jsonb_build_array(jsonb_build_object('output_id', sd, 'weight', 83)));
  a := array[pg_temp.send(s_las, 'laser.resend', jsonb_set(px, '{fixes,0,weight}', '97')), pg_temp.send(s_las, 'laser.resend', px)]; gt := (a[2]#>>'{result,gate_id}')::uuid;
  if f.status = 'rejected' and f.from_person = p_las and a[1]->>'error' like 'WEIGHT_CANNOT_GROW%' and a[2]->>'status' = 'applied' and batch_weight_now(bid) = 83 and (select status = 'pending_receipt' and gate = 'polish' and to_person = p_sup and jsonb_array_length(pieces) = 4 from handovers where id = gt)
     and pg_temp.ct((a1#>>'{result,packets,0,id}')::uuid) = '83 f 0' then passed := passed + 1; else failed := failed || ('D3 ' || r::text || a::text || batch_weight_now(bid)); end if;
  -- D4 the approver turns it back too: the laser sees it with the reason
  r := pg_temp.send(s_sup, 'handover.reject', jsonb_build_object('id', gt, 'reason', 'Photo unclear')); x := pg_temp.card(s_las, gt);
  if r->>'status' = 'applied' and x->>'status' = 'rejected' and x->>'reason' = 'Photo unclear' and x->'send' is not null then passed := passed + 1; else failed := failed || ('D4 ' || r::text || coalesce(x::text, '-')); end if;

  -- ── E1 a packet of 4 blocks in two parts: -A, then -B; it remembers what it was
  bp := gen_random_uuid(); r := pg_temp.send(s_adm, 'box.create', jsonb_build_object('box_id', bp, 'purpose', 'packet', 'block_ids', to_jsonb(b[3:6]))); txt := r#>>'{result,box_no}'; j := gen_random_uuid(); inp := pg_temp.issue(s_sup, s_las, j, 'block', b[3:6], '["Same Ht Facing"]', p_las);
  kk := array(select id from laser_job_inputs where job_id = j order by piece_no);
  a1 := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'lab', 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'blocks_total', 9, 'rows', jsonb_build_array(jsonb_build_object('input_id', kk[1], 'before', 4, 'height', 3.8))))));
  a2 := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'lab', 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'blocks_total', 28, 'rows', (select jsonb_agg(jsonb_build_object('input_id', y, 'before', 4, 'height', 3.8)) from unnest(kk[2:4]) y)))));
  if a1#>>'{result,packets,0,no}' = txt || '-A' and a2#>>'{result,packets,0,no}' = txt || '-B' and (a2#>>'{result,packets,0,ct}')::numeric = 28 and (select jsonb_agg((select string_agg(e->>'pcs', '+' order by e->>'no') from jsonb_array_elements(l) e)) from jsonb_array_elements(packet_lineage((a2#>>'{result,packets,0,id}')::uuid)) l) = '["4", "1+3"]' then passed := passed + 1; else failed := failed || ('E1 ' || a1::text || a2::text); end if;

  -- ── F1 Final blocks from their batch to the laser and back: still Final; one issued to the owner is refused
  c4 := pg_temp.lot(s_sup, 'PE10', 4, 'pieces'); bid := (c4->>'batch')::uuid;
  for f in select id from batch_cells where batch_id = bid and seed_id is not null loop perform seed_to_block(f.id, 3, 20, now(), 'in_batch', 'test', null); end loop;
  update cycles set is_final = true where id = (c4->>'cycle')::uuid; ids := array(select block_id from batch_cells where batch_id = bid order by cell_no); update blocks set status = 'finished' where id = any(ids); update blocks set status = 'issued' where id = ids[4]; update batches set status = 'completed' where id = bid;
  j := gen_random_uuid(); px := jsonb_build_object('job_id', j, 'operation', 'facing', 'person_id', p_las, 'batch_id', bid, 'processes', '["Same Ht Facing"]'::jsonb, 'total_ct', 60, 'layout_version', pg_temp.lv(bid), 'pieces', (select jsonb_agg(jsonb_build_object('piece_type', 'block', 'piece_id', y, 'input_id', gen_random_uuid())) from unnest(ids[1:3]) y));
  r := pg_temp.send(s_sup, 'laser.issue', px || jsonb_build_object('job_id', gen_random_uuid(), 'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'block', 'piece_id', ids[4], 'input_id', gen_random_uuid())))); a1 := pg_temp.send(s_sup, 'laser.issue', px, '3 hours');
  perform pg_temp.send(s_las, 'handover.confirm', jsonb_build_object('id', j), '2 hours'); kk := array(select id from laser_job_inputs where job_id = j order by piece_no);
  a2 := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'lab', 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'blocks_total', 38, 'rows', (select jsonb_agg(jsonb_build_object('input_id', y, 'before', 3, 'height', 2.9)) from unnest(kk[1:2]) y)))));
  a3 := pg_temp.send(s_adm, 'laser.cancel', jsonb_build_object('job_id', j, 'reason', 'not today'));
  if r->>'status' <> 'applied' and a1->>'status' = 'applied' and a2->>'status' = 'applied' and a3->>'status' = 'applied' and (select count(*) from blocks where id = any(ids[1:3]) and status = 'finished') = 3 and (select status from blocks where id = ids[4]) = 'issued' then passed := passed + 1; else failed := failed || ('F1 ' || r::text || a1::text || a2::text || a3::text || (select string_agg(status::text, ',') from blocks where id = any(ids))); end if;

  -- ── G drafts: two phones never overwrite each other; closed jobs, other roles; the Die No. is polish's own
  j := gen_random_uuid(); inp := pg_temp.issue(s_sup, s_las, j, 'block', array[b[7]], '["Same Ht Facing"]', p_las); perform pg_temp.as_(s_las);
  r := work_draft_save('laser', j, 0, '{"rows":{"1":"4"}}'); r2 := work_draft_save('laser', j, 0, '{"rows":{"1":"5"}}'); x := work_draft_save('laser', j, 1, '{"rows":{"1":"5"}}'); w := work_draft_get('laser', j);
  if (r->>'version')::int = 1 and not (r2->>'ok')::boolean and r2#>>'{data,rows,1}' = '4' and r2->>'by' = 'TEST Day' and (x->>'version')::int = 2 and w#>>'{data,rows,1}' = '5' and pg_temp.job(s_las, j)#>>'{draft,by}' = 'TEST Day' then passed := passed + 1; else failed := failed || ('G1 ' || r::text || r2::text || x::text || w::text); end if;
  perform pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'lab', 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('kind', 'lot', 'blocks_total', 9, 'rows', jsonb_build_array(jsonb_build_object('input_id', inp, 'before', 4, 'height', 3.8))))));
  a := '{}'; begin perform work_draft_save('laser', j, 2, '{}'); exception when others then a := a || to_jsonb(sqlerrm); end; perform pg_temp.as_(s_op); begin perform work_draft_get('polish', pj2); exception when others then a := a || to_jsonb(sqlerrm); end;
  if a[1]#>>'{}' like 'JOB_CLOSED%' and a[2]#>>'{}' like 'NOT_ALLOWED%' and (select data is null and version = 3 from work_drafts where ref_id = j) then passed := passed + 1; else failed := failed || ('G2 ' || a::text); end if;
  perform pg_temp.as_(s_pol); r := work_draft_save('polish', pj2, 0, '{"after":{"1":"650"},"dia":{"1":"7"}}'); perform pg_temp.as_(s_adm); x := work_draft_get('polish', pj2); r2 := work_draft_save('polish', pj2, 1, '{"after":{"1":"651"}}'); perform pg_temp.as_(s_pol); w := work_draft_get('polish', pj2);
  if not x->'data' ? 'dia' and (r2->>'ok')::boolean and w#>>'{data,dia,1}' = '7' and w#>>'{data,after,1}' = '651' then passed := passed + 1; else failed := failed || ('G3 ' || x::text || w::text); end if;

  -- ── H history: pages without a hole or a double; each station its own; found by packet number
  set constraints all immediate; perform pg_temp.as_(s_adm); r := issue_history('all', null, null, 100); txt := '';
  x := issue_history('all', null, null, 5); w := x->'rows'; n := 1;
  while (x->>'more')::boolean and n < 40 loop x := issue_history('all', (x#>>'{next,at}')::timestamptz, x#>>'{next,id}', 5); w := w || (x->'rows'); n := n + 1; exit when jsonb_array_length(w) >= 100; end loop;
  if jsonb_array_length(r->'rows') > 20 and (select jsonb_agg(e->>'id') from (select e from jsonb_array_elements(w) with ordinality y(e, o) order by o limit jsonb_array_length(r->'rows')) z) = (select jsonb_agg(e->>'id') from jsonb_array_elements(r->'rows') e) and jsonb_array_length(w) = (select count(distinct e->>'id') from jsonb_array_elements(w) e) then passed := passed + 1; else failed := failed || ('H1 ' || jsonb_array_length(r->'rows') || ' ' || jsonb_array_length(w)); end if;
  x := issue_history('polish', null, null, 50, a4#>>'{result,packets,0,no}');
  if jsonb_array_length(x->'rows') >= 1 and exists (select 1 from jsonb_array_elements(x->'rows') e where e->>'kind' = 'polish_return' and e#>>'{packets,0,no}' = a4#>>'{result,packets,0,no}' and (e->>'ct')::numeric = 22.5 and e#>'{packets,0,line}' is not null) then passed := passed + 1; else failed := failed || ('H2 ' || x::text); end if;
  perform pg_temp.as_(s_las); x := issue_history('laser'); w := issue_history('all'); a := '{}'; begin perform issue_history('polish'); exception when others then a := a || to_jsonb(sqlerrm); end; begin perform issue_history('owner'); exception when others then a := a || to_jsonb(sqlerrm); end;
  if jsonb_array_length(x->'rows') > 3 and cardinality(a) = 2 and not exists (select 1 from jsonb_array_elements(w->'rows') e where e->>'kind' in ('polish', 'polish_return', 'owner', 'old')) then passed := passed + 1; else failed := failed || ('H3 ' || a::text); end if;

  -- H4 (0183) issues and receives apart: together they are the whole list, no row in both, every page full; a station keeps its own; a wrong direction is refused
  perform pg_temp.as_(s_adm); r := issue_history('all', null, null, 100); a := '{}';
  foreach txt in array array['out', 'in'] loop x := issue_history('all', null, null, 5, null, txt); w := x->'rows'; n := 1; while (x->>'more')::boolean and n < 40 loop if jsonb_array_length(x->'rows') <> 5 then failed := failed || ('H4 page ' || jsonb_array_length(x->'rows')); end if;
    x := issue_history('all', (x#>>'{next,at}')::timestamptz, x#>>'{next,id}', 5, null, txt); w := w || (x->'rows'); n := n + 1; end loop; a := a || w; end loop;
  if jsonb_array_length(a[1]) > 5 and jsonb_array_length(a[2]) > 5 and (jsonb_array_length(r->'rows') = 100 or jsonb_array_length(a[1]) + jsonb_array_length(a[2]) = jsonb_array_length(r->'rows')) and not exists (select 1 from jsonb_array_elements(a[1]) e where e->>'kind' in ('laser_return', 'polish_return', 'vault'))
     and not exists (select 1 from jsonb_array_elements(a[2]) e where e->>'kind' not in ('laser_return', 'polish_return', 'vault')) and not exists (select 1 from jsonb_array_elements(r->'rows') e where not exists (select 1 from jsonb_array_elements(a[1] || a[2]) y where y->>'id' = e->>'id')) then passed := passed + 1; else failed := failed || ('H4 ' || jsonb_array_length(a[1]) || ' + ' || jsonb_array_length(a[2]) || ' of ' || jsonb_array_length(r->'rows')); end if;
  x := issue_history('polish', null, null, 50, null, 'in'); w := issue_history('laser', null, null, 50, null, 'in'); a := '{}'; begin perform issue_history('all', null, null, 5, null, 'both'); exception when others then a := a || to_jsonb(sqlerrm); end; perform pg_temp.as_(s_las); begin perform issue_history('polish', null, null, 5, null, 'in'); exception when others then a := a || to_jsonb(sqlerrm); end;
  if jsonb_array_length(x->'rows') > 0 and not exists (select 1 from jsonb_array_elements(x->'rows') e where e->>'kind' <> 'polish_return') and exists (select 1 from jsonb_array_elements(w->'rows') e where e->>'gate' = 'polish') and a[1]#>>'{}' like 'UNKNOWN_DIRECTION%' and a[2]#>>'{}' like 'NOT_ALLOWED%'
     and exists (select 1 from jsonb_array_elements(issue_history('laser', null, null, 100, null, 'out')->'rows') e where e->>'what' like '%Slice%') then passed := passed + 1; else failed := failed || ('H5 ' || a::text || x::text); end if;

  -- ── I the inside is closed
  if not has_table_privilege('authenticated', 'work_drafts', 'select') and (select relrowsecurity from pg_class where relname = 'work_drafts') and (select bool_and(not has_function_privilege('authenticated', oid, 'execute')) from pg_proc where proname in ('laser_release', 'laser_lot', 'packet_for', 'laser_send_go', 'history_row', 'draft_job', 'gate_approver', 'weigh_lot_out', 'polish_pack', 'laser_pack'))
     and (select bool_and(has_function_privilege('authenticated', oid, 'execute') and not has_function_privilege('anon', oid, 'execute')) from pg_proc where proname in ('issue_history', 'work_draft_get', 'work_draft_save', 'packet_card')) then passed := passed + 1; else failed := failed || 'I1'::text; end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
