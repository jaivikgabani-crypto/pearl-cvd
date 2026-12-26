-- Dummy accounts and data of the SANDBOX (docs/sandbox.md). Run by scripts/sandbox_reset.mjs only, on an empty rebuild.
-- Everything goes through the app's own save function (sync_push), so records look and behave like real ones.
-- Every name says TEST, every number starts in a range the live app will not reach, so a stray sandbox sticker scanned
-- in the live app finds nothing. No real person, party or lot belongs here.
do $seed$
declare
  masma uuid := (select id from sites where code = 'MASMA');
  p_own uuid; p_adm uuid; p_sup uuid; p_opr uuid; p_las uuid; p_pol uuid; dev uuid; floor_dev uuid; party uuid; vendor uuid;
  s_adm uuid := gen_random_uuid(); s_sup uuid := gen_random_uuid(); s_opr uuid := gen_random_uuid(); s_las uuid := gen_random_uuid(); s_pol uuid := gen_random_uuid();
  office_user uuid := current_setting('sandbox.office_user')::uuid; floor_user uuid := current_setting('sandbox.floor_user')::uuid;
  pin text := crypt('1111', gen_salt('bf', 10));
  bx1 uuid; bx2 uuid; pk_b uuid := gen_random_uuid(); pk_s uuid := gen_random_uuid(); pk_m uuid := gen_random_uuid(); pk_p uuid := gen_random_uuid(); pk_w uuid := gen_random_uuid();
  run1 jsonb; run2 jsonb; run3 jsonb; wait4 jsonb; c8 jsonb; c9 jsonb; c10 jsonb; c11 jsonb; c12 jsonb; c13 jsonb; c14 jsonb; c15 jsonb; c16 jsonb;
  bl uuid[]; sd uuid[]; r jsonb; j uuid; m uuid; part uuid; i int;
begin
  -- numbers: far above the live ones (narrow formats keep 4 or 5 digits). Box numbers stay low: BOX-1 … BOX-4 are fixed.
  insert into number_sequences(kind, scope, last_value)
    select k, '', v from (values ('batch_no', 90000), ('chocolate_no', 90000), ('barcode_seed', 900000), ('barcode_block', 900000), ('barcode_chocolate', 900000),
      ('packet_no', 9000), ('purchase_no', 9000), ('laser_job', 9000), ('polish_job', 9000), ('dept_transfer', 9000), ('cylinder_refill', 9000), ('owner_issue', 9000), ('maintenance', 9000), ('repair', 9000)) x(k, v)
    on conflict (kind, scope) do update set last_value = excluded.last_value;
  insert into number_sequences(kind, scope, last_value) select 'moly_no', code, 9000 from moly_types on conflict (kind, scope) do update set last_value = excluded.last_value;

  insert into people(name, role, home_site_id, is_owner, pin_hash) values ('Test Owner', 'admin', masma, true, pin) returning id into p_own;
  insert into people(name, role, home_site_id, pin_hash) values ('Test Admin', 'admin', masma, pin) returning id into p_adm;
  insert into people(name, role, home_site_id, pin_hash) values ('Test Supervisor', 'supervisor', masma, pin) returning id into p_sup;
  insert into people(name, role, home_site_id, pin_hash) values ('Test Operator', 'operator', masma, pin) returning id into p_opr;
  insert into people(name, role, home_site_id, pin_hash) values ('Test Laser', 'laser', masma, pin) returning id into p_las;
  insert into people(name, role, home_site_id, pin_hash) values ('Test Polish', 'polish', masma, pin) returning id into p_pol;
  update people set active = false where id not in (p_own, p_adm, p_sup, p_opr, p_las, p_pol);
  insert into person_sites(person_id, site_id) select id, masma from people where id in (p_own, p_adm, p_sup, p_opr, p_las, p_pol) on conflict do nothing;

  -- two device logins: `floor` is a shared phone (no owner, no admin), `office` lets everyone sign in
  insert into devices(auth_user_id, site_id, label, kind, mode, area, roles) values (floor_user, masma, 'Sandbox floor phone', 'phone', 'shared', 'lab', array['supervisor', 'operator', 'laser', 'polish']) returning id into floor_dev;
  insert into devices(auth_user_id, site_id, label, kind) values (office_user, masma, 'Sandbox office (all accounts)', 'office_pc') returning id into dev;

  insert into parties(name, kind) values ('TEST Laser Party', 'laser_party') returning id into party;
  insert into parties(name, kind) values ('TEST Repair Vendor', 'vendor') returning id into vendor;
  insert into storage_boxes(box_no, name, site_id, purpose, auto_fill) values ('BOX-1', 'Hold for laser', masma, 'laser', true), ('BOX-2', 'Seeds', masma, 'any', false), ('BOX-3', 'Rejection', masma, 'any', false), ('BOX-4', 'OK', masma, 'any', false)
    on conflict (box_no) do nothing;
  insert into number_sequences(kind, scope, last_value) values ('box_no', '', 10) on conflict (kind, scope) do update set last_value = greatest(number_sequences.last_value, 10);
  select id into bx1 from storage_boxes where box_no = 'BOX-1'; select id into bx2 from storage_boxes where box_no = 'BOX-2';
  insert into box_placement_start(one, started_at) values (true, now() - interval '60 days') on conflict (one) do update set started_at = excluded.started_at;

  -- sessions the seed signs its saves with (ended at the bottom)
  insert into person_sessions(id, person_id, device_id, started_at, expires_at)
    select y.s, y.p, dev, now() - interval '400 hours', now() + interval '1 hour' from (values (s_adm, p_adm), (s_sup, p_sup), (s_opr, p_opr), (s_las, p_las), (s_pol, p_pol)) y(s, p);
  perform set_config('request.jwt.claims', json_build_object('sub', office_user, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', office_user::text, true);

  create or replace function pg_temp.send(s uuid, kd text, p jsonb, ago interval default '0') returns jsonb language plpgsql as $f$
  declare o jsonb; begin
    perform set_config('request.headers', json_build_object('x-person-session', s)::text, true);
    o := sync_push(jsonb_build_array(jsonb_build_object('client_id', gen_random_uuid(), 'kind', kd, 'payload', p, 'device_time', now() - ago, 'person_session_id', s)))->0;
    if o->>'status' <> 'applied' then raise exception 'seed: % was refused: %', kd, o->>'error'; end if;
    return o; end $f$;
  create or replace function pg_temp.photo() returns jsonb language sql as $f$ select jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'path', 'SANDBOX/' || gen_random_uuid() || '.jpg')) $f$;
  create or replace function pg_temp.checked(m uuid) returns void language plpgsql as $f$
  declare rid uuid := gen_random_uuid(); begin
    insert into checklist_runs(id, machine_id, site_id, template_id, started_at, completed_at, status)
      select rid, m, site_id, (select id from checklist_templates where name = 'Machine Cleaning' limit 1), now() - interval '320 hours', now() - interval '319 hours', 'completed' from machines where id = m;
    update machine_state set state = 'available', batch_id = null, cycle_id = null, checklist_run_id = rid where machine_id = m;
  end $f$;
  -- a new batch of `n` seeds in machine `code`. how: running | chocolate | pieces | final
  create or replace function pg_temp.lot(s uuid, code text, n int, how text, started interval, ended interval default '0') returns jsonb language plpgsql as $f$
  declare m uuid := (select id from machines x where x.code = lot.code); site uuid := (select site_id from machines x where x.code = lot.code); seeds_ uuid[]; bat uuid := gen_random_uuid(); cyc uuid := gen_random_uuid(); moly uuid;
  begin
    with y as (insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status)
      select 'S' || v.no, '1' || lpad(v.no::text, 9, '0'), site, 1.20, 10, 10, 0.80, 'available' from (select next_number('barcode_seed') no from generate_series(1, n)) v returning id, seed_no)
      select array_agg(id order by seed_no) into seeds_ from y;
    perform pg_temp.checked(m);
    insert into molies(moly_no, moly_type_id, site_id, status) select 'TEST-M' || nextval_.v, t.id, site, 'available' from (select next_number('moly_no', 'TEST') v) nextval_, lateral (select id from moly_types where diameter = 80 and deleted_at is null order by moly_types.code limit 1) t returning id into moly;
    perform pg_temp.send(s, 'batch.load', jsonb_build_object('batch_id', bat, 'machine_id', m, 'seed_size', 10, 'holder_size', 80, 'moly_ids', jsonb_build_array(moly),
      'cells', (select jsonb_agg(jsonb_build_object('cell_no', g, 'row', 2 + (g - 1) / 4, 'col', 2 + (g - 1) % 4, 'piece_type', 'seed', 'piece_id', seeds_[g])) from generate_series(1, n) g)), started + interval '1 hour');
    if not exists (select 1 from batch_molies where batch_id = bat) then insert into batch_molies(batch_id, moly_id, position) values (bat, moly, 1); end if;
    perform pg_temp.send(s, 'cycle.start', jsonb_build_object('cycle_id', cyc, 'machine_id', m, 'start_at', now() - started, 'photos', pg_temp.photo()), started);
    if how <> 'running' then
      perform pg_temp.send(s, 'cycle.end', jsonb_build_object('cycle_id', cyc, 'end_at', now() - ended, 'reason_id', (select id from closure_reasons where name = 'Duration Completed'), 'free_machine', true,
        'heights', (select jsonb_agg(jsonb_build_object('cell_no', g, 'final', 3.0 + g * 0.05)) from generate_series(1, n) g), 'is_final', how = 'final', 'photos', pg_temp.photo())
        || case when how = 'final' then jsonb_build_object('final_approved_by', (select id from people where name = 'Test Admin')) else '{}'::jsonb end
        || case when how in ('pieces', 'final') then jsonb_build_object('result', 'pieces', 'pieces_weight', 20 * n) else jsonb_build_object('chocolate', jsonb_build_object('weight', 25 * n, 'length', 70, 'width', 70, 'height', 3.1)) end, ended);
    end if;
    return jsonb_build_object('machine', m, 'batch', bat, 'cycle', cyc, 'choc', (select output_chocolate_id from cycles where id = cyc));
  end $f$;

  -- ── machines: PE01–PE03 running, PE04 shut down and waiting for its Result, PE05 ready to load, PE06 and PE07 in maintenance
  run1 := pg_temp.lot(s_sup, 'PE01', 9, 'running', '52 hours');
  run2 := pg_temp.lot(s_sup, 'PE02', 12, 'running', '110 hours');
  run3 := pg_temp.lot(s_sup, 'PE03', 8, 'running', '9 hours');
  for i in 1..6 loop
    foreach r in array array[run1, run2, run3] loop
      if (r = run3 and i > 3) then continue; end if;
      perform pg_temp.send(s_opr, 'reading.add', jsonb_build_object('reading_id', gen_random_uuid(), 'machine_id', r->>'machine', 'moly_temp', 880 + i * 2, 'm_torr', 120 + i, 'power', 4.2, 'ref_power', 0.2, 'moly_h', 12.5,
        'record_type', 'hourly', 'photos', case when i = 1 then pg_temp.photo() else '[]'::jsonb end), make_interval(hours => i));
    end loop;
  end loop;
  select id into m from recipes where deleted_at is null and id is distinct from (select recipe_id from batches where id = (run1->>'batch')::uuid) order by 1 limit 1;
  if m is not null then perform pg_temp.send(s_adm, 'recipe.change', jsonb_build_object('change_id', gen_random_uuid(), 'machine_id', run1->>'machine', 'recipe_id', m, 'note', 'TEST parameter change'), '30 minutes'); end if;
  perform pg_temp.send(s_opr, 'defect.report', jsonb_build_object('report_id', gen_random_uuid(), 'machine_id', run2->>'machine', 'note', 'TEST defect: dots at one corner', 'cells', '[1,2]'::jsonb, 'layout_version', 0, 'photos', pg_temp.photo()), '20 minutes');

  wait4 := pg_temp.lot(s_sup, 'PE04', 9, 'running', '150 hours');
  perform pg_temp.send(s_sup, 'cycle.shutdown', jsonb_build_object('cycle_id', wait4->>'cycle', 'note', 'TEST shut down, open for the Result', 'photos', pg_temp.photo()), '2 minutes');
  perform pg_temp.checked((select id from machines where code = 'PE05'));

  foreach r in array array['{"c":"PE06","why":"TEST pump noise"}'::jsonb, '{"c":"PE07","why":"TEST magnetron sent out"}'::jsonb] loop
    select id into m from machines where code = r->>'c';
    update machine_state set state = 'available', batch_id = null, cycle_id = null where machine_id = m;
    perform pg_temp.send(s_opr, 'maintenance.start', jsonb_build_object('maintenance_id', gen_random_uuid(), 'machine_id', m, 'reason_code', 'other', 'reason', r->>'why'), '26 hours');
    perform pg_temp.send(s_opr, 'maintenance.log', jsonb_build_object('id', gen_random_uuid(), 'machine_id', m, 'work', 'TEST opened and checked', 'blocker', 'Waiting for part', 'expected_at', now() + interval '2 days', 'photos', pg_temp.photo()), '24 hours');
  end loop;
  select id into m from machines where code = 'PE07';
  insert into machine_parts(site_id, machine_id, slot, manufacturer, model, serial, status, since) values (masma, m, 'Magnetron', 'TEST Make', 'T-1', 'TEST-MG-07', 'fitted', now() - interval '90 days') returning id into part;
  perform pg_temp.send(s_adm, 'repair.send', jsonb_build_object('repair_id', gen_random_uuid(), 'v', 2, 'machine_id', m, 'party_id', vendor, 'taken_by', 'TEST Driver', 'vehicle_no', 'TEST-0000',
    'lines', jsonb_build_array(jsonb_build_object('part_id', part, 'part_name', 'Magnetron', 'qty', 1, 'problem', 'TEST no output'))), '20 hours');

  -- ── results. PE08: in BOX-1 and confirmed. PE09: chocolate waiting "To put in box". PE10: loose pieces waiting.
  c8 := pg_temp.lot(s_sup, 'PE08', 4, 'chocolate', '290 hours', '100 hours');
  perform pg_temp.send(s_adm, 'box.confirm', jsonb_build_object('lots', jsonb_build_array(jsonb_build_object('key', 'chocolate:' || (c8->>'choc'), 'box_id', bx1))), '90 hours');
  c9 := pg_temp.lot(s_sup, 'PE09', 4, 'chocolate', '280 hours', '6 hours');
  c10 := pg_temp.lot(s_sup, 'PE10', 6, 'pieces', '270 hours', '5 hours');
  c16 := pg_temp.lot(s_sup, 'PE16', 4, 'chocolate', '265 hours', '60 hours');
  perform pg_temp.send(s_adm, 'box.confirm', jsonb_build_object('lots', jsonb_build_array(jsonb_build_object('key', 'chocolate:' || (c16->>'choc'), 'box_id', bx2))), '55 hours');
  -- PE11: separate pieces, two held (REJECT, OK) and one held but not decided
  c11 := pg_temp.lot(s_sup, 'PE11', 6, 'pieces', '260 hours', '30 hours');
  for i in 1..2 loop
    perform pg_temp.send(s_sup, 'batch.pieces', jsonb_build_object('op', 'hold', 'batch_id', c11->>'batch', 'cell_id', (select id from batch_cells where batch_id = (c11->>'batch')::uuid and cell_no = i),
      'reason', (array['REJECT · TEST crack', 'OK · TEST thin'])[i]), make_interval(hours => 29 - i));
  end loop;
  -- PE15: one piece held without a verdict (left out when the batch went in for its 2nd cycle), still to be decided
  c15 := pg_temp.lot(s_sup, 'PE15', 6, 'pieces', '255 hours', '190 hours');
  perform pg_temp.checked((c15->>'machine')::uuid);
  j := gen_random_uuid();
  perform pg_temp.send(s_sup, 'cycle.start', jsonb_build_object('cycle_id', j, 'machine_id', c15->>'machine', 'batch_id', c15->>'batch', 'start_at', now() - interval '180 hours', 'photos', pg_temp.photo(),
    'hold', jsonb_build_array(jsonb_build_object('cell_no', 1, 'reason', 'TEST low height, to be checked'))), '180 hours');
  perform pg_temp.send(s_sup, 'cycle.end', jsonb_build_object('cycle_id', j, 'end_at', now() - interval '40 hours', 'reason_id', (select id from closure_reasons where name = 'Duration Completed'), 'free_machine', true,
    'heights', (select jsonb_agg(jsonb_build_object('cell_no', g, 'final', 4.0 + g * 0.05)) from generate_series(2, 6) g), 'is_final', false, 'result', 'pieces', 'pieces_weight', 130, 'photos', pg_temp.photo()), '40 hours');

  -- ── loose seeds and blocks, and packets: blocks, seeds, mixed, one for the laser, one for polish
  with y as (insert into blocks(block_no, barcode, site_id, weight, length, width, height, status)
    select 'B' || v.no, '3' || lpad(v.no::text, 9, '0'), masma, 8.5, 10, 10, 3.2, 'available' from (select next_number('barcode_block') no from generate_series(1, 20)) v returning id, block_no)
    select array_agg(id order by block_no) into bl from y;
  with y as (insert into seeds(seed_no, barcode, site_id, weight, length, width, height, status)
    select 'S' || v.no, '1' || lpad(v.no::text, 9, '0'), masma, 1.1, 9, 9, 0.6, 'available' from (select next_number('barcode_seed') no from generate_series(1, 16)) v returning id, seed_no)
    select array_agg(id order by seed_no) into sd from y;
  perform pg_temp.send(s_sup, 'box.create', jsonb_build_object('box_id', pk_b, 'purpose', 'packet', 'name', 'TEST blocks', 'block_ids', to_jsonb(bl[1:4])), '50 hours');
  perform pg_temp.send(s_sup, 'box.create', jsonb_build_object('box_id', pk_s, 'purpose', 'packet', 'name', 'TEST seeds', 'seed_ids', to_jsonb(sd[1:6])), '50 hours');
  perform pg_temp.send(s_sup, 'box.create', jsonb_build_object('box_id', pk_m, 'purpose', 'packet', 'name', 'TEST mixed', 'block_ids', to_jsonb(bl[5:6]), 'seed_ids', to_jsonb(sd[7:9])), '50 hours');
  perform pg_temp.send(s_sup, 'box.create', jsonb_build_object('box_id', pk_w, 'purpose', 'packet', 'name', 'TEST laser work', 'block_ids', to_jsonb(bl[7:10])), '50 hours');
  perform pg_temp.send(s_sup, 'box.create', jsonb_build_object('box_id', pk_p, 'purpose', 'packet', 'name', 'TEST polish work', 'block_ids', to_jsonb(bl[11:14]), 'seed_ids', to_jsonb(sd[10:12])), '50 hours');

  -- ── laser: a chocolate (Separate + Seed Remove) and a packet (Same Ht Facing) being worked; one more of each waiting to be received
  c12 := pg_temp.lot(s_sup, 'PE12', 4, 'chocolate', '250 hours', '80 hours');
  c13 := pg_temp.lot(s_sup, 'PE13', 4, 'chocolate', '240 hours', '70 hours');
  for i in 1..2 loop
    j := gen_random_uuid();
    perform pg_temp.send(s_sup, 'laser.issue', jsonb_build_object('job_id', j, 'operation', 'facing', 'person_id', p_las, 'taken_by', p_las, 'processes', '["Separate","Seed Remove"]'::jsonb,
      'pieces', jsonb_build_array(jsonb_build_object('piece_type', 'chocolate', 'piece_id', case i when 1 then c12->>'choc' else c13->>'choc' end, 'input_id', gen_random_uuid()))), make_interval(hours => 8 - i));
    if i = 1 then perform pg_temp.send(s_las, 'handover.confirm', jsonb_build_object('id', j), '6 hours'); end if;
    j := gen_random_uuid();
    perform pg_temp.send(s_sup, 'laser.issue', jsonb_build_object('job_id', j, 'operation', 'facing', 'person_id', p_las, 'taken_by', p_las, 'processes', '["Same Ht Facing"]'::jsonb,
      'pieces', (select jsonb_agg(jsonb_build_object('piece_type', 'block', 'piece_id', x, 'input_id', gen_random_uuid())) from unnest(case i when 1 then bl[7:8] else bl[9:10] end) x)), make_interval(hours => 5 - i));
    if i = 1 then perform pg_temp.send(s_las, 'handover.confirm', jsonb_build_object('id', j), '3 hours'); end if;
  end loop;

  -- ── polish: blocks + seeds of a packet, one job being worked and one waiting to be received
  for i in 1..2 loop
    j := gen_random_uuid();
    perform pg_temp.send(s_sup, 'polish.issue', jsonb_build_object('job_id', j, 'side', 'growth', 'issued_to', p_pol, 'pieces',
      (select jsonb_agg(x) from (select jsonb_build_object('piece_type', 'block', 'piece_id', y) x from unnest(case i when 1 then bl[11:12] else bl[13:14] end) y
        union all select jsonb_build_object('piece_type', 'seed', 'piece_id', y) from unnest(case i when 1 then sd[10:11] else sd[12:12] end) y) z)), make_interval(hours => 4 - i));
    if i = 1 then perform pg_temp.send(s_pol, 'handover.confirm', jsonb_build_object('id', j), '90 minutes'); end if;
  end loop;

  -- ── final pieces: PE14's last cycle
  c14 := pg_temp.lot(s_sup, 'PE14', 4, 'final', '230 hours', '48 hours');

  update person_sessions set expires_at = now() where id in (s_adm, s_sup, s_opr, s_las, s_pol);
end $seed$;
