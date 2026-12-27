-- 0175 + 0176: the fixes of the audit of 25-12-2026: purchase prices, boxes, the moly guard, live weight, packet label, Seed Remove target, editing an open job, scan at laser, seed height.
-- Aborts at the end (nothing kept); message "TESTS n passed, m failed: ...".
do $$
declare
  masma uuid := (select id from sites where code = 'MASMA'); u uuid := gen_random_uuid(); dev uuid;
  p_las uuid; p_sup uuid; p_adm uuid; p_own uuid; p_pol uuid; p_op uuid;
  s_las uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_adm uuid := gen_random_uuid(); s_own uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid(); s_op uuid := gen_random_uuid();
  c1 jsonb; c2 jsonb; b uuid[]; hold uuid; party uuid; j uuid; inp uuid; sid uuid; r jsonb; x jsonb; y jsonb; h handovers; bat uuid; pj uuid; pj2 uuid; pj3 uuid; k uuid; n numeric; a jsonb[]; s2 uuid; rt jsonb; ct numeric;
  pur uuid; ch uuid; ch2 uuid; bx3 uuid; bx4 uuid; sd uuid; m1 uuid := (select id from machines where code = 'PE07'); cy uuid; bt2 uuid := gen_random_uuid(); oid uuid := gen_random_uuid(); txt text;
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

  -- a person's own reads, as the phone does them
  create or replace function pg_temp.me(s uuid) returns void language sql as $f$ select set_config('request.headers', json_build_object('x-person-session', s)::text, true) $f$;

  -- A1 purchase prices: the data API gives them to nobody, the call only to an Admin or the Owner; the other columns stay readable
  insert into purchases(purchase_no, purchase_code, site_id, purchase_date, kind, price_ct, total_value, weight_ct) values ('TEST/PUR/1', 'TEST1', masma, current_date, 'seed', 50, 126.5, 2.53) returning id into pur;
  perform pg_temp.me(s_op); set local role authenticated; txt := '';
  begin perform price_ct from purchases where id = pur; txt := txt || 'price_ct '; exception when insufficient_privilege then null; end;
  begin perform total_value from purchases where id = pur; txt := txt || 'total_value '; exception when insufficient_privilege then null; end;
  begin perform * from purchases where id = pur; txt := txt || 'star '; exception when insufficient_privilege then null; end;
  if (select weight_ct from purchases where id = pur) is distinct from 2.53 then txt := txt || 'weight '; end if;
  for x in select to_jsonb(v) from unnest(array[s_op, s_sup, s_las, s_pol]) v loop
    perform pg_temp.me((x #>> '{}')::uuid);
    begin perform purchase_prices(); txt := txt || 'call '; exception when others then if sqlerrm not like 'NOT_ALLOWED%' then txt := txt || sqlerrm; end if; end;
  end loop;
  for x in select to_jsonb(v) from unnest(array[s_adm, s_own]) v loop perform pg_temp.me((x #>> '{}')::uuid); if (purchase_prices()->pur::text->>'total_value')::numeric is distinct from 126.5 then txt := txt || 'admin/owner '; end if; end loop;
  reset role;
  if txt = '' then passed := passed + 1; else failed := failed || ('A1 ' || txt); end if;
  -- A2 the owner only looks: no purchase from that sign-in either
  perform pg_temp.me(s_own); set local role authenticated;
  begin perform create_purchase(jsonb_build_object('kind', 'seed', 'site_id', masma, 'purchase_date', current_date, 'seeds', '[]'::jsonb)); txt := 'made'; exception when others then txt := sqlerrm; end; reset role;
  if txt like 'OWNER_READ_ONLY%' then passed := passed + 1; else failed := failed || ('A2 ' || txt); end if;

  -- A3 BOX-3 and BOX-4: separated blocks and seeds, never a whole chocolate; "Take out" takes a seed too
  insert into chocolates(chocolate_no, barcode, site_id, weight, height, status) values ('CH_99501', 'CH_99501', masma, 20, 3, 'available') returning id into ch;
  insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status) values ('TEST/A/1', '1999990501', masma, 1.2, 10, 10, 0.5, 'available') returning id into sd;
  select id into bx3 from storage_boxes where box_no = 'BOX-3' and site_id = masma; select id into bx4 from storage_boxes where box_no = 'BOX-4' and site_id = masma;
  a := array[pg_temp.send(s_adm, 'box.put', jsonb_build_object('box_id', bx3, 'chocolate_ids', jsonb_build_array(ch))), pg_temp.send(s_adm, 'box.put', jsonb_build_object('box_id', bx4, 'chocolate_ids', jsonb_build_array(ch))),
             pg_temp.send(s_adm, 'box.put', jsonb_build_object('box_id', bx3, 'block_ids', jsonb_build_array(b[1]), 'seed_ids', jsonb_build_array(sd)))];
  if a[1]->>'error' like 'NO_WHOLE_CHOCOLATE%' and a[2]->>'error' like 'NO_WHOLE_CHOCOLATE%' and (select box_id from chocolates where id = ch) is distinct from bx3 and (select box_id from chocolates where id = ch) is distinct from bx4 and a[3]->>'status' = 'applied'
     and (select box_id from seeds where id = sd) = bx3 and (select box_id from blocks where id = b[1]) = bx3 then passed := passed + 1; else failed := failed || ('A3 ' || a::text); end if;
  r := pg_temp.send(s_adm, 'box.take', jsonb_build_object('seed_ids', jsonb_build_array(sd), 'block_ids', jsonb_build_array(b[1])));
  if r->>'status' = 'applied' and (r->'result'->>'taken')::int = 2 and (select box_id is null and status = 'available' from seeds where id = sd) and (select box_id is null from blocks where id = b[1]) then passed := passed + 1; else failed := failed || ('A3b ' || r::text); end if;
  a := array[pg_temp.send(s_adm, 'box.put', jsonb_build_object('box_id', hold, 'seed_ids', jsonb_build_array(sd))), pg_temp.send(s_adm, 'box.put', jsonb_build_object('box_id', hold, 'chocolate_ids', jsonb_build_array(ch)))];
  if a[1]->>'error' like 'SEEDS_GO_IN_A_PACKET%' and a[2]->>'status' = 'applied' then passed := passed + 1; else failed := failed || ('A3c ' || a::text); end if;   -- the laser box as before

  -- A4 a lot from the machine to the laser: the Seed Remove target of the plan stands on the label, the job, the card and the scan
  c1 := pg_temp.choc(s_adm, 'PE07', 1); bat := (c1->>'batch')::uuid; cy := (c1->>'cycle')::uuid; ch := (c1->>'choc')::uuid;
  if (select holder_size from batches where id = bat) = 80 then passed := passed + 1; else failed := failed || ('A4 holder ' || (c1->'log')::text); end if;
  a := array[pg_temp.send(s_op, 'cycle.laser_plan', jsonb_build_object('cycle_id', cy, 'processes', '["Separate","Seed Remove"]'::jsonb, 'sr_target_um', 20, 'remark', 'x')),
             pg_temp.send(s_op, 'cycle.laser_plan', jsonb_build_object('cycle_id', cy, 'processes', '["Separate","Same Ht Facing","Seed Remove"]'::jsonb, 'sr_target_um', 500, 'remark', 'thin side up'))];
  perform pg_temp.me(s_op); x := packet_slip(cy);
  if a[1]->>'error' like 'SR_TARGET%' and a[2]->>'status' = 'applied' and x->>'kind' = 'chocolate' and x->>'no' = (select chocolate_no from chocolates where id = ch) and (x->>'height')::numeric = 3.1 and (x->>'ct')::numeric = 100
     and (x->>'sr_target_um')::int = 500 and x->>'remark' = 'thin side up' and not (x->>'issued')::boolean and x->'seed'->>'um' = '800' then passed := passed + 1; else failed := failed || ('A5 ' || a::text || x::text); end if;
  j := gen_random_uuid(); inp := pg_temp.issue(s_sup, s_las, j, 'chocolate', array[ch], '["Separate","Same Ht Facing","Seed Remove"]', p_las);
  perform pg_temp.me(s_las); y := open_job('chocolate', ch); x := (select e from jsonb_array_elements(laser_snapshot()->'jobs') e where e->>'id' = j::text);
  if (select sr_target_um from laser_jobs where id = j) = 500 and y->>'dept' = 'laser' and y->>'id' = j::text and (y->>'sr_target_um')::int = 500 and y->'accepted'->>'by' = 'TEST Day' and y->>'by' = 'TEST Incharge' and (x is null or (x->>'sr_target_um')::int = 500)
     and open_job('batch', bat)->>'id' is not distinct from (case when (select batch_id from laser_jobs where id = j) = bat then j::text end) then passed := passed + 1; else failed := failed || ('A6 ' || coalesce(y::text, 'null') || coalesce(x::text, 'null')); end if;
  -- A7 the plan is locked while the lot is at the laser
  r := pg_temp.send(s_op, 'cycle.laser_plan', jsonb_build_object('cycle_id', cy, 'processes', '["Separate"]'::jsonb));
  if r->>'error' like 'LASER_ALREADY_ISSUED%' and (packet_slip(cy)->>'issued')::boolean then passed := passed + 1; else failed := failed || ('A7 ' || r::text); end if;

  -- A8 an Admin corrects the open job in place, with a reason; nobody else; it is logged with only what changed
  x := jsonb_build_object('override_id', oid, 'dept', 'laser', 'job_id', j, 'reason', 'target was wrong', 'signed_by', p_adm, 'set', '{"processes":["Seed Remove","Separate"],"sr_target_um":600,"notes":"by hand"}'::jsonb);
  a := array[pg_temp.send(s_sup, 'job.edit', x || jsonb_build_object('override_id', gen_random_uuid(), 'signed_by', p_sup)), pg_temp.send(s_las, 'job.edit', x || jsonb_build_object('override_id', gen_random_uuid(), 'signed_by', p_las)),
             pg_temp.send(s_own, 'job.edit', x || jsonb_build_object('override_id', gen_random_uuid(), 'signed_by', p_own)), pg_temp.send(s_sup, 'job.edit', x || jsonb_build_object('override_id', gen_random_uuid())),
             pg_temp.send(s_adm, 'job.edit', x || jsonb_build_object('override_id', gen_random_uuid(), 'reason', ' ')), pg_temp.send(s_adm, 'job.edit', jsonb_set(x, '{set}', '{"processes":[]}') || jsonb_build_object('override_id', gen_random_uuid())),
             pg_temp.send(s_adm, 'job.edit', jsonb_set(x, '{set}', '{"processes":["Seed Remove","Same Ht Facing","Separate"],"sr_target_um":500}') || jsonb_build_object('override_id', gen_random_uuid()))];
  if a[1]->>'error' like 'ADMIN_ONLY%' and a[2]->>'error' like 'ADMIN_ONLY%' and a[3]->>'status' <> 'applied' and a[4]->>'error' like 'ADMIN_ONLY%' and a[5]->>'error' like 'REASON_REQUIRED%' and a[6]->>'error' like 'PROCESS_REQUIRED%' and a[7]->>'error' like 'FIX_NOTHING%'
     and (select sr_target_um = 500 and cardinality(processes) = 3 from laser_jobs where id = j) and not exists (select 1 from admin_overrides where field = 'job_details' and entity_id = j) then passed := passed + 1; else failed := failed || ('A8 ' || a::text); end if;
  r := pg_temp.send(s_adm, 'job.edit', x); y := pg_temp.send(s_adm, 'job.edit', x);
  if r->>'status' = 'applied' and (y->'result'->>'already')::boolean and (select sr_target_um = 600 and notes = 'by hand' and processes @> '{Separate,"Seed Remove"}' and cardinality(processes) = 2 and status = 'issued' from laser_jobs where id = j)
     and (select kind = 'laser_entry' and reason = 'target was wrong' and person_id = p_adm and (new_value->>'sr_target_um')::int = 600 and (old_value->>'sr_target_um')::int = 500 from admin_overrides where id = oid)
     then passed := passed + 1; else failed := failed || ('A9 ' || r::text || y::text || coalesce((select to_jsonb(o)::text from admin_overrides o where id = oid), '-')); end if;

  -- A10 back from the laser and to polish: what the lot weighs and how high it is NOW, on the Batch page and on the label (2.5 mm, 90 ct after the laser; 85 ct after polish)
  sid := gen_random_uuid();
  r := pg_temp.send_pol(s_las, s_sup, jsonb_build_object('send_id', sid, 'job_id', j, 'dest', 'polish', 'to_person', p_pol, 'side', 'growth', 'photos', pg_temp.photo(),
    'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'separate', 'layout_version', pg_temp.lv(bat), 'rows', pg_temp.rows3('{"weight":30,"seed":{"weight":1,"before":0.8,"height":0.6}}')))));
  pj := (r->'result'->>'polish_job_id')::uuid;
  if pj is null then   -- not faced on this job any more (the edit above took Same Ht Facing off): the Admin puts it back, then it can go
    r := pg_temp.send(s_adm, 'job.edit', jsonb_build_object('override_id', gen_random_uuid(), 'dept', 'laser', 'job_id', j, 'reason', 'faced too', 'signed_by', p_adm, 'set', '{"processes":["Separate","Same Ht Facing","Seed Remove"]}'::jsonb));
    r := pg_temp.send_pol(s_las, s_sup, jsonb_build_object('send_id', sid, 'job_id', j, 'dest', 'polish', 'to_person', p_pol, 'side', 'growth', 'photos', pg_temp.photo(),
      'work', jsonb_build_array(jsonb_build_object('input_id', inp, 'kind', 'separate', 'layout_version', pg_temp.lv(bat), 'rows', pg_temp.rows3('{"weight":30,"seed":{"weight":1,"before":0.8,"height":0.6}}')))));
    pj := (r->'result'->>'polish_job_id')::uuid;
  end if;
  k := (select block_id from batch_cells where batch_id = bat and cell_no = 1); perform pg_temp.me(s_pol); y := open_job('block', k); x := open_job('batch', bat);
  if pj is not null and y->>'dept' = 'polish' and y->>'id' = pj::text and x->>'id' = pj::text and (y->>'pcs')::int = 3 and y->>'side' = 'growth' then passed := passed + 1; else failed := failed || ('A10 ' || r::text || coalesce(y::text, 'null')); end if;
  -- A11 the side and the remark of an open polish job
  r := pg_temp.send(s_adm, 'job.edit', jsonb_build_object('override_id', gen_random_uuid(), 'dept', 'polish', 'job_id', pj, 'reason', 'both sides', 'signed_by', p_adm, 'set', '{"side":"both","notes":"slow"}'::jsonb));
  y := pg_temp.send(s_adm, 'job.edit', jsonb_build_object('override_id', gen_random_uuid(), 'dept', 'laser', 'job_id', j, 'reason', 'late', 'signed_by', p_adm, 'set', '{"notes":"z"}'::jsonb));
  if r->>'status' = 'applied' and (select side = 'both' and sides = 2 and notes = 'slow' from polish_jobs where id = pj) and (select bool_and(side = 'both' and sides = 2) from polish_job_pieces where job_id = pj) and y->>'error' like 'JOB_CLOSED%'
     then passed := passed + 1; else failed := failed || ('A11 ' || r::text || y::text); end if;
  r := pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', pj), '50 minutes'); s2 := gen_random_uuid();
  y := pg_temp.send(s_pol, 'polish.send', jsonb_build_object('send_id', s2, 'job_id', pj, 'layout_version', pg_temp.lv(bat), 'total_weight', 85, 'photos', pg_temp.photo(), 'rows', '[{"cell_no":1,"after":2.40},{"cell_no":2,"after":2.41},{"cell_no":3,"after":2.42}]'::jsonb), '40 minutes');
  perform pg_temp.send(s_adm, 'handover.confirm', jsonb_build_object('id', s2), '30 minutes');
  perform pg_temp.me(s_op); x := batch_detail(bat); a := array[packet_slip(cy), packet_slip(null, bat)];
  if batch_weight_now(bat) = 85 and polish_weight_in(pj) = 90 and (x->>'weight_now')::numeric = 85 and (select (e->>'height')::numeric from jsonb_array_elements(x->'pieces') e where e->>'cell_no' = '1') = 2.40
     and (floor_batch_json(bat)->>'weight_now')::numeric = 85 then passed := passed + 1; else failed := failed || ('A12 ' || y::text || batch_weight_now(bat) || ' in ' || polish_weight_in(pj) || ' ' || (x->'pieces')::text); end if;
  if a[1] = a[2] and a[1]->>'kind' = 'packet' and a[1]->>'no' = (select batch_no from batches where id = bat) and (a[1]->>'ct')::numeric = 85 and (a[1]->>'height')::numeric > 2 and (a[1]->>'pcs')::int = 3 and (a[1]->>'issued')::boolean and open_job('batch', bat) is null
     then passed := passed + 1; else failed := failed || ('A13 ' || a::text); end if;

  -- A14 the height of the seed: cycle 1 of the batch, also through a block put back into another batch; nothing is shown for blocks of 4 mm or "seeds" of 3 mm
  insert into batches(id, batch_no, site_id, seed_size, holder_size, loaded_at, status, total_pieces) values (bt2, 'P99601', masma, 10, 80, now(), 'loaded', 1);
  insert into batch_cells(batch_id, cell_no, "row", col, piece_type, block_id, start_height) values (bt2, 1, 1, 1, 'block', b[2], 4);
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, status, avg_batch_height) values (gen_random_uuid(), bt2, m1, masma, 1, 'NOV91-26', 'batch', now() - interval '2 days', now(), 'completed', 4);
  perform pg_temp.me(s_las); x := seed_starts(array[bat, k, bt2, ch]); txt := '';
  if x->bat::text->>'um' is distinct from '800' or x->k::text->>'mm' is distinct from '0.800' or x->ch::text->>'um' is distinct from '800' then txt := txt || 'own '; end if;
  if x ? bt2::text then txt := txt || 'blocks '; end if;
  insert into batch_history_links(batch_id, from_batch_id, site_id, at) values (bt2, bat, masma, now());
  if seed_starts(array[bt2])->bt2::text->>'um' is distinct from '800' then txt := txt || 'linked '; end if;
  update cycle_cell_heights set start_height = 3 where cycle_id = cy; update cycles set avg_batch_height = 3 where id = cy;
  if seed_starts(array[bat]) ? bat::text then txt := txt || 'thick '; end if;
  insert into sheet_cycles(site_id, batch_id, cycle_no, start_at, h_in) values (masma, bat, 1, now() - interval '400 days', 0.70);
  if seed_starts(array[bat])->bat::text->>'um' is distinct from '700' then txt := txt || 'sheet '; end if;
  if txt = '' then passed := passed + 1; else failed := failed || ('A14 ' || txt || x::text || coalesce(seed_starts(array[bat, bt2])::text, '')); end if;

  -- A15 no start without a real holder: a moly without a Ø (0 mm) is refused, and a Ø that is not the moly's; nothing is left behind
  c2 := pg_temp.choc(s_adm, 'PE09', 2); bat := (c2->>'batch')::uuid; hold := gen_random_uuid();
  insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status) values (hold, m1, masma, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '9 hours', now() - interval '8 hours', 'completed');
  update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = hold where machine_id = m1;
  update moly_types set diameter = 0 where id in (select mo.moly_type_id from batch_molies bm join molies mo on mo.id = bm.moly_id where bm.batch_id = bat); update batches set holder_size = null where id = bat; j := gen_random_uuid();
  x := jsonb_build_object('cycle_id', j, 'machine_id', m1, 'batch_id', bat, 'start_at', now() - interval '1 hour', 'photos', pg_temp.photo());
  a := array[pg_temp.send(s_op, 'cycle.start', x, '1 hour'), pg_temp.send(s_op, 'cycle.start', x || '{"holder_size":80}', '1 hour')];
  update moly_types set diameter = 77 where id in (select mo.moly_type_id from batch_molies bm join molies mo on mo.id = bm.moly_id where bm.batch_id = bat);
  a := a || pg_temp.send(s_op, 'cycle.start', x || '{"holder_size":5}', '1 hour');
  if a[1]->>'error' like 'MOLY_NO_DIAMETER%' and a[2]->>'error' like 'MOLY_NO_DIAMETER%' and a[3]->>'error' like 'HOLDER_IS_NOT_THE_MOLY%' and not exists (select 1 from cycles where id = j) and (select state from machine_state where machine_id = m1) = 'available'
     then passed := passed + 1; else failed := failed || ('A15 ' || a::text); end if;
  r := pg_temp.send(s_op, 'cycle.start', x, '1 hour');   -- an old phone that sends no Ø: the moly's own is written
  if r->>'status' = 'applied' and (select holder_size from batches where id = bat) = 77 then passed := passed + 1; else failed := failed || ('A16 ' || r::text); end if;

  -- A17 Correct layout on a batch whose saved Ø is unknown or smaller than its pieces (PE04, P1153): the Ø picked on the form counts; without one it is asked for
  update batches set holder_size = 5, seed_size = null where id = bat;
  x := jsonb_build_object('batch_id', bat, 'layout_version', pg_temp.lv(bat), 'layout', '{"rows":[3],"size":10}'::jsonb, 'cells', (select jsonb_agg(jsonb_build_object('cell_id', id, 'row', 1, 'col', cell_no, 'x', (cell_no - 2) * 10.5, 'y', 0)) from batch_cells where batch_id = bat));
  a := array[pg_temp.send(s_adm, 'layout.correct', x), pg_temp.send(s_adm, 'layout.correct', x || '{"holder_size":77}')];
  if a[1]->>'error' like 'HOLDER_SIZE_REQUIRED%' and a[2]->>'status' = 'applied' and (select holder_size = 77 and layout is not null from batches where id = bat) then passed := passed + 1; else failed := failed || ('A17 ' || a::text); end if;

  -- A18 an issue that was cancelled is no issue: the plan can be changed again
  ch2 := (pg_temp.choc(s_adm, 'PE10', 3)->>'choc')::uuid; cy := (select origin_cycle_id from chocolates where id = ch2); j := gen_random_uuid(); inp := pg_temp.issue(s_adm, s_las, j, 'chocolate', array[ch2], '["Separate"]', p_las);
  r := pg_temp.send(s_adm, 'laser.cancel', jsonb_build_object('job_id', j, 'reason', 'by mistake', 'signed_by', p_adm)); y := pg_temp.send(s_op, 'cycle.laser_plan', jsonb_build_object('cycle_id', cy, 'processes', '["Seed Remove"]'::jsonb, 'sr_target_um', 550));
  perform pg_temp.me(s_op); if y->>'status' = 'applied' and not (packet_slip(cy)->>'issued')::boolean and packet_slip(cy)->>'sr_target_um' = '550' and open_job('chocolate', ch2) is null then passed := passed + 1; else failed := failed || ('A18 ' || r::text || y::text); end if;

  -- A19 no new helper opens without a sign-in, and the inner ones not at all
  select string_agg(p.oid::regprocedure::text, ', ') into txt from pg_proc p where p.pronamespace = 'public'::regnamespace and (
    (p.proname in ('purchase_prices', 'box_pieces_only', 'packet_slip', 'open_job', 'seed_starts', 'batch_weight_now', 'box_misfit', 'chocolate_is_final', 'chocolate_laser_pending', 'handover_wait_text', 'number_taken', 'challan_lookup', 'cylinder_board',
      'kodllin_transfer_history', 'machine_parts_list', 'maintenance_board', 'my_handovers', 'owner_insights', 'part_history', 'process_challan') and has_function_privilege('anon', p.oid, 'execute'))
    or (p.proname in ('job_edit', 'sr_um', 'cycle_lasered', 'seed_start_batch', 'seed_leave_box') and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))));
  if txt is null then passed := passed + 1; else failed := failed || ('A19 ' || txt); end if;

  raise exception 'TESTS % passed, % failed: %', passed, coalesce(array_length(failed, 1), 0), array_to_string(failed, ' | ');
end $$;
