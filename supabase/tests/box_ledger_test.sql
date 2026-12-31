-- 0190: rigid box rules, the IN / OUT ledger, take-out with a reason, Physical Check sign-off.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid;
  p_las uuid; p_sup uuid; p_adm uuid; p_own uuid; p_pol uuid; p_op uuid; party uuid; b uuid[];
  s_las uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid(); s_op uuid := gen_random_uuid();
  bx1 uuid; bx3 uuid; bx4 uuid; c1 jsonb; c2 jsonb; c3 jsonb; p1 jsonb; r jsonb; r2 jsonb; w jsonb; a jsonb[]; j uuid; pk uuid; pk2 uuid; t0 timestamptz; sd uuid; ids uuid[]; txt text; f record;
  bx2 uuid; bx5 uuid; c4 jsonb; j2 uuid; inp uuid;
  passed int := 0; failed text[] := '{}'; pks uuid; pkn uuid; l record; n int; lot jsonb; sds uuid[];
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
  insert into storage_boxes(box_no, name, site_id, purpose, auto_fill, box_role) values ('BOX-1', 'Hold for Laser', masma, 'laser', true, 'hold_laser'), ('BOX-2', 'Laser Box', masma, 'laser', false, 'laser'), ('BOX-3', 'Rejection Box', masma, 'any', false, 'reject'),
    ('BOX-4', 'OK Box', masma, 'any', false, 'ok'), ('BOX-5', 'Loading Box', masma, 'any', false, 'loading') on conflict (box_no) do nothing;
  bx1 := vault_box(masma, 'hold_laser'); bx2 := vault_box(masma, 'laser'); bx3 := vault_box(masma, 'reject'); bx4 := vault_box(masma, 'ok'); bx5 := vault_box(masma, 'loading');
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

  create or replace function pg_temp.as_(s uuid) returns void language plpgsql as $f$ begin perform set_config('request.headers', json_build_object('x-person-session', s)::text, true); end $f$;
  create or replace function pg_temp.place(s uuid, lots jsonb, bx uuid, by_ uuid) returns jsonb language sql as $f$ select pg_temp.send(s, 'box.place', jsonb_strip_nulls(jsonb_build_object('lots', lots, 'box_id', bx, 'signed_by', by_))) $f$;
  create or replace function pg_temp.one(t text, i text) returns jsonb language sql as $f$ select jsonb_build_array(jsonb_build_object('type', t, 'id', i)) $f$;

  create or replace function pg_temp.put(s uuid, bx uuid, key text, ids uuid[], by_ uuid) returns jsonb language sql as $f$ select pg_temp.send(s, 'box.put', jsonb_build_object('box_id', bx, key, to_jsonb(ids), 'signed_by', by_)) $f$;
  create or replace function pg_temp.seeds(tag int, k int) returns uuid[] language sql as $f$
    with y as (insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) select 'TEST/L/' || tag || '/' || g, '29998' || tag || '000' || g, (select id from sites where code = 'MASMA'), 1.2, 10, 10, 0.8, 'available' from generate_series(1, k) g returning id, seed_no)
    select array_agg(id order by seed_no) from y $f$;

  -- L1 new stock: a packet goes into OK and Loading, never into Rejection; every move is a ledger line signed by the Admin
  pk := gen_random_uuid(); perform pg_temp.send(s_sup, 'box.create', jsonb_build_object('box_id', pk, 'purpose', 'packet', 'name', 'new', 'block_ids', to_jsonb(b[1:2])));
  a := array[pg_temp.place(s_adm, pg_temp.one('packet', pk::text), bx3, null), pg_temp.place(s_adm, pg_temp.one('packet', pk::text), bx4, null), pg_temp.place(s_adm, pg_temp.one('packet', pk::text), bx5, null)];
  if a[1]->>'error' like 'BOX_RULE%new stock%' and a[2]->>'status' = 'applied' and a[3]->>'status' = 'applied'
     and (select string_agg(action || ':' || pcs, ',' order by id) from box_ledger where lot_id = pk) = 'IN:2,MOVE:2' and (select bool_and(signed_by = p_adm) from box_ledger where lot_id = pk)
     and (select to_vault_id from box_ledger where lot_id = pk order by id desc limit 1) = bx5 then passed := passed + 1; else failed := failed || ('L1 ' || a::text); end if;

  -- L2 confirming a lot where it already lies writes a CONFIRM line
  c1 := pg_temp.lot(s_sup, 'PE07', 1, 'chocolate'); r := pg_temp.send(s_adm, 'box.confirm', pg_temp.ask('chocolate:' || (c1->>'choc'), bx1));
  if r->>'status' = 'applied' and exists (select 1 from box_ledger where lot_id = (c1->>'choc')::uuid and action = 'CONFIRM' and to_vault_id = bx1 and signed_by = p_adm)
     and exists (select 1 from box_ledger where lot_id = (c1->>'choc')::uuid and action in ('IN', 'RETURN_VAULT') and to_box_id = bx1) then passed := passed + 1; else failed := failed || ('L2 ' || r::text); end if;

  -- L3 issued to the laser: out of the box by itself, recalled: back in, both written
  j := gen_random_uuid(); perform pg_temp.issue(s_sup, s_las, j, 'chocolate', array[(c1->>'choc')::uuid], '["Separate"]', p_las);
  r := pg_temp.send(s_adm, 'laser.cancel', jsonb_build_object('job_id', j, 'reason', 'not today')); set constraints all immediate; set constraints all deferred;
  if r->>'status' = 'applied' and exists (select 1 from box_ledger where lot_id = (c1->>'choc')::uuid and action = 'ISSUE_LASER' and from_box_id = bx1 and to_box_id is null)
     and (select to_box_id from box_ledger where lot_id = (c1->>'choc')::uuid order by id desc limit 1) = bx2 then passed := passed + 1; else failed := failed || ('L3 ' || r::text || (select jsonb_agg(to_jsonb(x))::text from box_ledger x where lot_id = (c1->>'choc')::uuid)); end if;

  -- L4 grown pieces that were not lasered: the laser boxes and, since 0197, the Loading Box
  c2 := pg_temp.lot(s_sup, 'PE08', 2, 'pieces'); ids := array(select block_id from batch_cells where batch_id = (c2->>'batch')::uuid and block_id is not null order by cell_no);
  pks := gen_random_uuid(); r := pg_temp.send(s_sup, 'box.create', jsonb_build_object('box_id', pks, 'purpose', 'packet', 'name', 'grown', 'block_ids', to_jsonb(ids)));
  a := array[pg_temp.place(s_adm, pg_temp.one('packet', pks::text), bx5, null), pg_temp.place(s_adm, pg_temp.one('packet', pks::text), bx4, null), pg_temp.place(s_adm, pg_temp.one('packet', pks::text), bx3, null), pg_temp.place(s_adm, pg_temp.one('packet', pks::text), bx1, null)];
  if cardinality(ids) = 4 and box_piece_state(ids[1]) = 'needs_laser' and a[1]->>'status' = 'applied' and a[2]->>'error' like 'BOX_RULE%' and a[3]->>'error' like 'BOX_RULE%' and a[4]->>'status' = 'applied'
     then passed := passed + 1; else failed := failed || ('L4 ' || box_piece_state(ids[1]) || a::text); end if;

  -- L5 nothing goes into a batch straight out of a laser box
  sds := pg_temp.seeds(9, 1);
  pkn := gen_random_uuid(); perform pg_temp.send(s_sup, 'box.create', jsonb_build_object('box_id', pkn, 'purpose', 'packet', 'name', 'hold', 'seed_ids', to_jsonb(sds))); perform pg_temp.place(s_adm, pg_temp.one('packet', pkn::text), bx1, null);
  r := pg_temp.lot(s_sup, 'PE09', 3, 'loaded'); update machine_state set state = 'available', batch_id = null where machine_id = (select id from machines where code = 'PE09');
  lot := jsonb_build_object('batch_id', gen_random_uuid(), 'machine_id', (select id from machines where code = 'PE09'), 'seed_size', 10, 'holder_size', 80,
           'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 4, 'col', 1, 'piece_type', 'seed', 'piece_id', sds[1])));
  r := pg_temp.send(s_sup, 'batch.load', lot);
  if r->>'error' like 'BOX_RULE%before it goes into a batch%' and (select box_id from seeds where id = sds[1]) = pkn then passed := passed + 1; else failed := failed || ('L5 ' || r::text); end if;

  -- L6 a rejected piece: Rejection Box only, stays rejected when released to stock, and loads only as a confirmed trial run
  c3 := pg_temp.lot(s_sup, 'PE10', 4, 'loaded'); sd := ((c3->'seeds')->>0)::uuid;
  r := pg_temp.send(s_sup, 'batch.pieces', jsonb_build_object('op', 'hold', 'batch_id', c3->>'batch', 'cell_id', (select id from batch_cells where batch_id = (c3->>'batch')::uuid and cell_no = 1), 'reason', 'REJECT · chip'));
  pkn := gen_random_uuid(); r2 := pg_temp.send(s_sup, 'box.create', jsonb_build_object('box_id', pkn, 'purpose', 'packet', 'name', 'rej', 'seed_ids', jsonb_build_array(sd)));
  a := array[pg_temp.place(s_adm, pg_temp.one('packet', pkn::text), bx5, null), pg_temp.place(s_adm, pg_temp.one('packet', pkn::text), bx1, null), pg_temp.place(s_adm, pg_temp.one('packet', pkn::text), bx3, null),
             pg_temp.send(s_adm, 'hold.release', jsonb_build_object('cell_id', (select id from batch_cells where batch_id = (c3->>'batch')::uuid and seed_id = sd), 'to', 'stock'))];
  if r->>'status' = 'applied' and r2->>'status' = 'applied' and a[1]->>'error' like 'BOX_RULE%rejected%' and a[2]->>'error' like 'BOX_RULE%' and a[3]->>'status' = 'applied' and a[4]->>'status' = 'applied' and box_piece_state(sd) = 'reject'
     then passed := passed + 1; else failed := failed || ('L6 ' || r::text || r2::text || a::text || box_piece_state(sd)); end if;
  update machine_state set state = 'available', batch_id = null where machine_id = (select id from machines where code = 'PE09');
  lot := jsonb_build_object('batch_id', gen_random_uuid(), 'machine_id', (select id from machines where code = 'PE09'), 'seed_size', 10, 'holder_size', 80,
           'cells', jsonb_build_array(jsonb_build_object('cell_no', 1, 'row', 4, 'col', 1, 'piece_type', 'seed', 'piece_id', sd)));
  a := array[pg_temp.send(s_sup, 'batch.load', lot), pg_temp.send(s_sup, 'batch.load', lot || '{"trial_from_reject": true}')];
  if a[1]->>'error' like 'BOX_RULE%confirmed trial run%' and a[2]->>'status' = 'applied' and (select is_trial and from_reject from batches where id = (lot->>'batch_id')::uuid)
     and exists (select 1 from box_ledger where lot_id = sd and action = 'LOAD_BATCH' and from_vault_id = bx3) then passed := passed + 1; else failed := failed || ('L7 ' || a::text); end if;

  -- L8 out of a box into no box: an Admin and a reason
  a := array[pg_temp.send(s_sup, 'box.take', jsonb_build_object('block_ids', jsonb_build_array(ids[2]))), pg_temp.send(s_sup, 'box.take', jsonb_build_object('block_ids', jsonb_build_array(ids[2]), 'signed_by', p_adm)),
             pg_temp.send(s_sup, 'box.take', jsonb_build_object('block_ids', jsonb_build_array(ids[2]), 'signed_by', p_adm, 'reason', 'Lab inspection')),
             pg_temp.send(s_sup, 'box.edit', jsonb_build_object('box_id', pks, 'in_box_id', null))];
  if a[1]->>'error' like 'ADMIN_ONLY%' and a[2]->>'error' like 'REASON_REQUIRED%' and a[3]->>'status' = 'applied' and a[4]->>'error' like 'ADMIN_ONLY%'
     and exists (select 1 from box_ledger where lot_id = ids[2] and action = 'TAKE_OUT' and reason = 'Lab inspection' and signed_by = p_adm and from_vault_id = bx1) then passed := passed + 1; else failed := failed || ('L8 ' || a::text); end if;

  -- L9 laser work: separated only = rough (laser, OK and, since 0197, Loading Box); faced = ready (Loading, not the laser boxes)
  c4 := pg_temp.lot(s_sup, 'PE12', 5, 'chocolate'); j := gen_random_uuid(); inp := pg_temp.issue(s_sup, s_las, j, 'chocolate', array[(c4->>'choc')::uuid], '["Separate"]', p_las);
  r := pg_temp.send(s_las, 'laser.send', jsonb_build_object('send_id', gen_random_uuid(), 'job_id', j, 'dest', 'lab', 'photos', pg_temp.photo(), 'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'separate',
      'layout_version', (select layout_version from batches where id = (c4->>'batch')::uuid), 'total_weight', 90, 'rows', (select jsonb_agg(jsonb_build_object('cell_no', g, 'height', 2.503)) from generate_series(1, 4) g)))));
  select block_id into sd from batch_cells where batch_id = (c4->>'batch')::uuid and cell_no = 1;
  if r->>'status' = 'applied' and box_piece_state(sd) = 'rough' and box_rule_why('loading', 'block', sd) is null and box_rule_why('laser', 'block', sd) is null
     and box_rule_why('ok', 'block', sd) is null then passed := passed + 1; else failed := failed || ('L9 ' || r::text || coalesce(box_piece_state(sd), '-')); end if;
  update laser_job_outputs set height_before = height + 0.3 where piece_id = sd;
  if box_piece_state(sd) = 'ready' and box_rule_why('loading', 'block', sd) is null and box_rule_why('hold_laser', 'block', sd) is null and box_rule_why('laser', 'block', sd) is not null and box_rule_why('reject', 'block', sd) is not null then passed := passed + 1; else failed := failed || ('L10 ' || box_piece_state(sd)); end if;

  -- L11 nothing is silent: for every lot, the last line says where it is now
  set constraints all immediate; set constraints all deferred;
  select count(*) into n from (select distinct on (lot_id) lot_id, lot_kind, to_box_id from box_ledger where action <> 'CONFIRM' order by lot_id, id desc) z
   where z.to_box_id is distinct from case z.lot_kind when 'chocolate' then (select box_id from chocolates where id = z.lot_id) when 'block' then (select box_id from blocks where id = z.lot_id)
           when 'seed' then (select box_id from seeds where id = z.lot_id) else (select in_box_id from storage_boxes where id = z.lot_id) end;
  if n = 0 and not exists (select 1 from (select id, box_id from chocolates union all select id, box_id from blocks union all select id, box_id from seeds) y
       where y.box_id is not null and y.id in (select lot_id from box_ledger) and (select to_box_id from box_ledger x where x.lot_id = y.id order by x.id desc limit 1) is distinct from y.box_id)
     then passed := passed + 1; else failed := failed || ('L11 ' || n); end if;

  -- L12 the ledger cannot be changed, and no phone reads or writes the tables themselves
  txt := '';
  begin update box_ledger set reason = 'x'; txt := txt || 'update '; exception when others then null; end;
  begin delete from box_ledger; txt := txt || 'delete '; exception when others then null; end;
  perform pg_temp.as_(s_adm); set local role authenticated;
  begin perform 1 from box_ledger; txt := txt || 'read '; exception when insufficient_privilege then null; end;
  begin insert into box_checks(box_id, checked_by, matched_count, missing_count, unexpected_count) values (bx1, p_adm, 0, 0, 0); txt := txt || 'write '; exception when insufficient_privilege then null; end;
  begin perform box_check('{}', now()); txt := txt || 'check '; exception when insufficient_privilege then null; end;
  if jsonb_array_length(box_ledger_list(bx1)) = 0 then txt := txt || 'list-empty '; end if;
  reset role;
  if txt = '' then passed := passed + 1; else failed := failed || ('L12 ' || txt); end if;

  -- L13 Physical Check sign-off: an Admin only, the owner only looks; the board shows the last one
  lot := jsonb_build_object('box_id', bx1, 'matched', 3, 'missing', 1, 'unexpected', 0);
  a := array[pg_temp.send(s_sup, 'box.check', lot), pg_temp.send(s_own, 'box.check', lot), pg_temp.send(s_sup, 'box.check', lot || jsonb_build_object('signed_by', p_adm))];
  perform pg_temp.as_(s_adm);
  if a[1]->>'error' like 'ADMIN_ONLY%' and a[2]->>'error' like 'OWNER_READ_ONLY%' and a[3]->>'status' = 'applied'
     and (select e->'last_check'->>'missing' = '1' and e->'last_check'->>'by' = 'TEST Admin' from jsonb_array_elements(box_board()) e where e->>'id' = bx1::text)
     then passed := passed + 1; else failed := failed || ('L13 ' || a::text); end if;

  -- L14 what lies in no box is told: the block taken out in L8, not one that is in a box
  perform pg_temp.as_(s_adm); perform pg_temp.send(s_sup, 'box.take', jsonb_build_object('block_ids', jsonb_build_array(sd), 'signed_by', p_adm, 'reason', 'Correction')); perform pg_temp.as_(s_adm);
  lot := box_outside();
  if (lot->>'pieces')::int >= 0 and jsonb_typeof(lot->'rows') = 'array'
     and not exists (select 1 from jsonb_array_elements(lot->'rows') e join blocks k on k.id = (e->>'id')::uuid where k.box_id is not null)
     and exists (select 1 from jsonb_array_elements(lot->'rows') e where e->>'id' = ids[2]::text) = (select box_id is null and last_box_id is not null and status = 'available' from blocks where id = ids[2])
     then passed := passed + 1; else failed := failed || ('L14 ' || lot::text); end if;

  -- L15 (0196) a piece says when it last came out of a cycle: grown = that end; never grown = nothing; held before the cycle = nothing
  perform pg_temp.as_(s_adm);
  txt := '';
  if piece_ended(ids[1]) is distinct from (select end_at from cycles where id = (c2->>'cycle')::uuid) then txt := txt || 'grown '; end if;
  if piece_ended(b[9]) is not null then txt := txt || 'never '; end if;
  if (select count(*) from jsonb_array_elements(box_board()) e, jsonb_array_elements(e->'items') i where i->>'type' = 'block' and not i ? 'ended') > 0 then txt := txt || 'board '; end if;
  update batch_cells set held_at_cycle = 1 where block_id = ids[1] and batch_id = (c2->>'batch')::uuid;
  if piece_ended(ids[1]) is not null then txt := txt || 'held '; end if;
  if txt = '' then passed := passed + 1; else failed := failed || ('L15 ' || txt); end if;

  perform pg_temp.as_(s_adm);
  -- L16 (0197) a separated block that is not faced or polished goes into the Loading Box and into a batch from there;
  -- a whole chocolate that was not lasered and a rejected separated block are still refused
  p1 := pg_temp.lot(s_sup, 'PE13', 6, 'pieces'); ids := array(select block_id from batch_cells where batch_id = (p1->>'batch')::uuid and block_id is not null order by cell_no);
  c3 := pg_temp.lot(s_sup, 'PE14', 7, 'chocolate');
  update batch_cells set held_at_cycle = 1, hold_reason = 'REJECT · chip' where block_id = ids[2] and batch_id = (p1->>'batch')::uuid;
  a := array[pg_temp.place(s_adm, pg_temp.one('block', ids[1]::text), bx5, null), pg_temp.place(s_adm, pg_temp.one('chocolate', c3->>'choc'), bx5, null),
             pg_temp.place(s_adm, pg_temp.one('block', ids[2]::text), bx5, null)];
  if box_piece_state(ids[1]) = 'needs_laser' and a[1]->>'status' = 'applied' and (select box_id from blocks where id = ids[1]) = bx5
     then passed := passed + 1; else failed := failed || ('L16a ' || a[1]::text); end if;
  if a[2]->>'error' like 'NO_WHOLE_CHOCOLATE%' and (select box_id from chocolates where id = (c3->>'choc')::uuid) is distinct from bx5
     then passed := passed + 1; else failed := failed || ('L16b ' || a[2]::text); end if;
  if a[3]->>'error' like 'BOX_RULE%rejected%' and (select box_id from blocks where id = ids[2]) is distinct from bx5
     then passed := passed + 1; else failed := failed || ('L16c ' || a[3]::text); end if;
  -- the separated blocks still belong to their batch: it grows again straight out of the Loading Box
  perform pg_temp.place(s_adm, pg_temp.one('block', ids[3]::text), bx5, null); perform pg_temp.place(s_adm, pg_temp.one('block', ids[4]::text), bx5, null);
  r := pg_temp.send(s_sup, 'batch.continue', jsonb_build_object('id', gen_random_uuid(), 'batch_id', p1->>'batch', 'layout_version', (select layout_version from batches where id = (p1->>'batch')::uuid),
         'total_weight', 60, 'photos', pg_temp.photo(), 'heights', '{"1":3,"3":3.2,"4":3.2}'::jsonb));
  if r->>'status' = 'applied' and (select count(*) from box_ledger where lot_id = any(array[ids[1], ids[3], ids[4]]) and action = 'LOAD_BATCH' and from_vault_id = bx5) = 3
     then passed := passed + 1; else failed := failed || ('L16d ' || r::text); end if;

  raise exception 'TESTS % passed, % failed: %', passed, cardinality(failed), array_to_string(failed, ' | ');
end $$;
