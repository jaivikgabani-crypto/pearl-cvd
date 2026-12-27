-- One-off, live Neon, 27-12-2026 (owner), as Deenanath. CUTOVER_BACKLOG. Not a migration; it refuses to run twice.
-- PE23: new batch P1168 DEC02-26 (26 fresh seeds), 4 prep steps signed under P1084 go to it. PE28: P1039 OCT01-26 restored with cycles 1-3, ready for
-- cycle 4, 2 prep steps signed under P1136 go to it. Everything is checked before COMMIT; any surprise raises and nothing is kept.
-- APPLIED live 27-12-2026 12:05 IST from another session. Owner's fix: C1 ended 14-10 at 04:21 PM (was 04:21 AM); CH_1040 consumed (0 ct) approved. Copy of cc9d1a2 with that time corrected.
BEGIN;
DO $do$
declare
  who constant uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; pe23 constant uuid := '22d2503d-5202-440a-a257-4a52c74312fd'; pe28 constant uuid := 'a76ade02-1f88-4343-9661-7627a5fc392f';
  p1084 constant uuid := 'dfc85cc3-5d30-4bea-b1e0-db52d6294fb0'; p1136 constant uuid := '41648d24-35b7-4b84-ad1f-e3c61067583a'; p1039 constant uuid := '94c1227a-8c9c-47cc-8721-1739eabf6f12';
  c3 constant uuid := '6b77a2c9-671d-41ba-897a-2b5f11bb4b40'; choc constant uuid := '900a3781-2f5a-54d8-a7fb-d22112b26118'; del constant timestamptz := '2026-12-20 15:00:56.04372+00';
  st23 constant uuid[] := array['733c8405-1080-4a50-b7d7-808c1c613cec', '6b6d2065-508b-4d80-9632-9f159749d55b', '670187b5-30b7-4bda-a3f9-22c1344fcb1d']::uuid[];
  lk23 constant uuid := 'f791d16a-d2ff-4867-b86a-bb2c0dec29bf'; st28 constant uuid[] := array['c54da255-f1e6-4a79-a9ca-11308a7fa697', 'f4c8c631-2faf-419e-864b-ccae7f236841']::uuid[];
  h39 constant numeric[] := array[2.48,2.42,2.43,2.45, 2.43,2.38,2.34,2.29,2.38,2.43, 2.44,2.34,2.27,2.24,2.34,2.42, 2.43,2.38,2.29,2.31,2.38,2.43, 2.45,2.38,2.38,2.38,2.48];
  s68 constant numeric[] := array[[9.49,9.44,0.80,1.29],[9.46,9.31,0.77,1.34],[9.58,9.43,0.75,1.35],[9.42,9.27,0.75,1.27],
    [9.56,8.97,0.64,1.03],[9.83,9.48,0.58,1.02],[9.84,9.66,0.58,1.12],[9.72,9.70,0.59,1.13],[9.61,9.44,0.60,1.12],[10.13,9.84,0.63,1.23],
    [10.37,10.28,0.59,1.26],[9.61,8.76,0.59,0.96],[9.81,9.63,0.56,0.92],[9.94,9.88,0.54,1.10],[9.83,9.62,0.59,1.12],[10.01,10.00,0.64,1.27],
    [9.98,9.75,0.66,1.19],[10.03,9.79,0.60,1.20],[8.23,8.19,0.60,0.87],[9.61,9.34,0.58,1.05],[10.11,9.73,0.59,1.14],[9.63,9.71,0.62,1.08],
    [9.44,9.28,0.75,1.26],[8.88,8.86,0.70,1.10],[9.31,8.87,0.74,1.17],[9.56,9.42,0.79,1.41]];
  main uuid; site uuid; nb uuid := gen_random_uuid(); no text; sd uuid; sn bigint; i int; r int; k int; n int; cells jsonb := '[]'; h0 text; h1 text; j jsonb; bl uuid[];
  same constant text := $q$select md5(concat_ws('|',
    (select string_agg(md5(to_jsonb(x)::text), '' order by id) from cycles x where batch_id in ($1, $2) or batch_id in (select id from batches where batch_no in ('P1144', 'P1146'))),
    (select string_agg(md5(to_jsonb(x)::text), '' order by id) from batches x where id in ($1, $2) or batch_no in ('P1144', 'P1146')),
    (select string_agg(md5(to_jsonb(x)::text), '' order by id) from chocolates x where chocolate_no in ('CH_1116', 'CH_1117') or batch_id in (select id from batches where batch_no in ('P1144', 'P1146'))),
    (select string_agg(md5(to_jsonb(x)::text), '' order by id) from batch_cells x where batch_id in ($1, $2) or batch_id in (select id from batches where batch_no in ('P1144', 'P1146'))),
    (select string_agg(md5(to_jsonb(x)::text), '' order by id) from cycle_stages x where batch_id in ($1, $2) and cycle_id is not null),
    (select string_agg(md5(to_jsonb(x)::text), '' order by id) from cycle_leak_tests x where batch_id in ($1, $2) and cycle_id is not null),
    (select string_agg(md5(to_jsonb(x)::text), '' order by id) from laser_jobs x where job_no = 'LJ/0050'),
    (select string_agg(md5(to_jsonb(x)::text), '' order by id) from machine_state x join machines m on m.id = x.machine_id),
    (select md5(string_agg(md5(to_jsonb(x)::text), '' order by id)) from seeds x where created_at < now()),
    (select string_agg(md5(to_jsonb(x)::text), '' order by id) from recipes x)))$q$;
begin
  set local lock_timeout = '10s';
  perform set_config('app.sync_person_id', who::text, true); perform set_config('app.event_note', 'CUTOVER_BACKLOG 27-12-2026', true);
  -- before: exactly what was looked at
  perform 1 from machine_state where machine_id in (pe23, pe28) for update;
  if not exists (select 1 from people where id = who and active) or (select count(*) from machine_state where machine_id in (pe23, pe28) and state = 'available' and batch_id is null and cycle_id is null) <> 2 then raise exception 'PE23 / PE28 are not both available and free'; end if;
  if exists (select 1 from batches where batch_no = 'P1168' or ident_machine_id = pe23 and ident_run = 'DEC02-26' and deleted_at is null) then raise exception 'P1168 or PE23 DEC02-26 exists already'; end if;
  if not exists (select 1 from batches where id = p1039 and batch_no = 'P1039' and deleted_at = del) then raise exception 'P1039 is not as it was deleted on 20-12-2026'; end if;
  if (select count(*) from cycle_stages where id = any(st23) and batch_id = p1084 and machine_id = pe23 and cycle_id is null and deleted_at is null) <> 3
     or not exists (select 1 from cycle_leak_tests where id = lk23 and batch_id = p1084 and machine_id = pe23 and cycle_id is null and phase = 'pre' and start_torr = 0.015 and end_torr = 0.025 and deleted_at is null)
     or (select count(*) from cycle_stages where id = any(st28) and batch_id = p1136 and machine_id = pe28 and cycle_id is null and deleted_at is null) <> 2 then raise exception 'the prep steps are not as expected'; end if;
  select id into strict main from recipes where name = 'Main Run' and deleted_at is null; select site_id into site from batches where id = p1084;
  execute same into h0 using p1084, p1136;

  -- PART 1: P1168 for PE23
  no := 'P' || next_number('batch_no'); if no <> 'P1168' then raise exception 'the next batch number is %, not P1168', no; end if;
  insert into batches(id, batch_no, machine_id, site_id, recipe_id, start_type, moly_stacking_text, seed_size, holder_size, notes, total_pieces, total_weight, loaded_at, status, seed_make, ident_machine_id, ident_run, layout, layout_version)
  values (nb, no, pe23, site, main, 'batch', '80*4(F) & 64*4*0.5(G45)', 10, 80, 'CUTOVER_BACKLOG: Sheet recipe M-1 (using default Main Run); H2 500 sccm; Sheet seed source PE25 SEP 01-26 (10 pcs) + PE26 DEC 02-26 (16 pcs) — created as fresh seed rows without mutating P1144/P1146; PLR 0.0150 -> 0.0250 (30 min, 0.33 mTorr/min); Gopal, SP, Sd.',
          26, 30.035, now(), 'loaded', 'MSV', pe23, 'DEC02-26', '{"off": [], "rows": [4, 6, 6, 6, 4], "size": 10}', 1);
  i := 0;
  for r in 1..5 loop for k in 1..(array[4,6,6,6,4])[r] loop
    i := i + 1; sn := next_number('barcode_seed');
    insert into seeds(seed_no, barcode, site_id, size_band_id, length, width, height, weight, status) values ('S' || sn, '1' || lpad(sn::text, 9, '0'), site, band_for_height(s68[i][3]), s68[i][1], s68[i][2], s68[i][3], s68[i][4], 'available') returning id into sd;
    insert into batch_cells(batch_id, cell_no, "row", col, piece_type, seed_id, start_weight, start_length, start_width, start_height, x_mm, y_mm)
    values (nb, i, r, k, 'seed', sd, s68[i][4], s68[i][1], s68[i][2], s68[i][3], (k - ((array[4,6,6,6,4])[r] + 1) / 2.0) * 10.5, (r - 3) * 10.5);
    update seeds set status = 'in_batch' where id = sd;
  end loop; end loop;
  update cycle_stages set batch_id = nb where id = any(st23); update cycle_leak_tests set batch_id = nb where id = lk23;

  -- PART 2: P1039 for PE28, cycle 4
  select array_agg(block_id) into bl from batch_cells where batch_id = p1039 and deleted_at is null and held_at_cycle is null;
  if cardinality(bl) <> 27 or (select count(*) from blocks where id = any(bl) and deleted_at = del and status = 'in_batch') <> 27
     or exists (select 1 from batch_cells where block_id = any(bl) and batch_id <> p1039 and deleted_at is null) then raise exception 'the 27 blocks of P1039 are not as expected'; end if;
  update batches set deleted_at = null, status = 'growing', machine_id = pe28, recipe_id = main, seed_make = 'MSV', holder_size = 80, total_pieces = 27, total_weight = 89.185, moly_stacking_text = '4mm Flat 80Ø',
         notes = concat_ws(' · ', nullif(notes, ''), 'CUTOVER_BACKLOG: C4 ready (89.185 ct / 2.38 mm post-laser/polish); W. Belt; Inclusion + Split Crack + Dust Already; Moly 4mm Flat 80Ø; Microscope Sd') where id = p1039;
  update chocolates set deleted_at = null, status = 'consumed', current_weight = 0 where id = choc and batch_id = p1039;   -- it was still 'available' under the delete
  update cycles set deleted_at = null, cycle_no = 3, start_at = '2026-10-25 03:49:00+05:30', end_at = '2026-11-04 02:06:00+05:30', run_hours = 237.7, weight_entering = 61.705, output_weight = 112.665, net_weight = 50.96,
         avg_batch_height = 1.55, avg_growth = 2.69, net_height = 1.14, avg_growth_rate = round(1140 / 237.7, 2), output_type = 'pieces', end_remark = 'CUTOVER_BACKLOG: C3 Auto Shut; 3 pcs Hold; Moly 4mm Flat 80Ø + 4/0.5(45) 60Ø' where id = c3 and batch_id = p1039;
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, end_at, end_entered_at, status, is_final, run_hours, weight_entering, output_weight, net_weight, avg_batch_height, avg_growth, net_height, avg_growth_rate, output_type, end_remark)
  select gen_random_uuid(), p1039, pe28, site, v.no, 'OCT01-26', 'batch', v.a, now(), v.b, now(), 'completed', false, v.h, v.w0, v.w1, v.w1 - v.w0, v.h0, v.h1, v.h1 - v.h0, round((v.h1 - v.h0) * 1000 / v.h, 2), 'pieces', v.t
    from (values (1, timestamptz '2026-10-12 07:28:00+05:30', timestamptz '2026-10-14 16:21:00+05:30', 57.00, 38.135, 52.760, 0.81, 1.08, 'CUTOVER_BACKLOG: C1 Main Run; 30 pcs; Moly 4mm Flat 80Ø + 4/0.5(50) 60Ø; Gopal / Sd'),
                 (2, timestamptz '2026-10-15 05:25:00+05:30', timestamptz '2026-10-21 03:36:00+05:30', 141.88, 52.760, 91.810, 1.08, 1.88, 'CUTOVER_BACKLOG: C2 Over Voltage Auto shut; 30 pcs; Moly Ø80x4 + Ø60x4x0.5(50); GP')) v(no, a, b, h, w0, w1, h0, h1, t);
  update blocks b set deleted_at = null, height = h39[bc.cell_no], size_band_id = coalesce(band_for_height(h39[bc.cell_no]), size_band_id) from batch_cells bc where bc.batch_id = p1039 and bc.block_id = b.id and b.id = any(bl);
  -- the rows and the heights of cycle 4, the way the app keeps them: the layout, and one "Same batch" record
  i := 0;
  for r in 1..5 loop for k in 1..(array[4,6,6,6,5])[r] loop i := i + 1;
    cells := cells || jsonb_build_object('cell_id', (select id from batch_cells where batch_id = p1039 and cell_no = i), 'row', r, 'col', k, 'x', (k - ((array[4,6,6,6,5])[r] + 1) / 2.0) * 10.5, 'y', (r - 3) * 10.5);
  end loop; end loop;
  perform batch_layout_set(p1039, jsonb_build_object('layout', '{"off": [], "rows": [4, 6, 6, 6, 5], "size": 10}'::jsonb, 'holder_size', 80, 'cells', cells), 'CUTOVER_BACKLOG: re-packed for cycle 4', true);
  insert into batch_continuations(id, batch_id, after_cycle, total_weight, heights, hold, photos, at, person_id, created_by, updated_by)
  values (gen_random_uuid(), p1039, 3, 89.185, (select jsonb_object_agg(g::text, h39[g]) from generate_series(1, 27) g), '[]', '[]', now(), who, who, who);
  update cycle_stages set batch_id = p1039 where id = any(st28);

  -- after: what the app will read
  if (select count(*) from machine_state where machine_id in (pe23, pe28) and state = 'available' and batch_id is null and cycle_id is null) <> 2 then raise exception 'CHECK machines'; end if;
  j := floor_batch_json(nb);
  if j->>'status' <> 'loaded' or j->>'recipe' <> 'Main Run' or (j->>'cycles_done')::int <> 0 or j->'last_cycle' <> 'null' or (j->>'history_last') is not null or jsonb_array_length(j->'cells') <> 26 or (j->>'weight_now')::numeric <> 30.035
     or (select round(avg((e->>'start_height')::numeric), 4) <> 0.6473 or sum((e->>'start_height')::numeric) <> 16.83 or sum((e->>'start_weight')::numeric) <> 30.000 from jsonb_array_elements(j->'cells') e) then raise exception 'CHECK P1168 %', j - 'cells'; end if;
  if (select count(*) from cycle_stages where batch_id = nb and cycle_id is null) <> 3 or (select count(*) from cycle_leak_tests where batch_id = nb and cycle_id is null) <> 1
     or (select count(*) from photos where entity_id = any(st23) and deleted_at is null) <> 1 then raise exception 'CHECK P1168 prep'; end if;
  j := floor_batch_json(p1039);
  if j->>'status' <> 'growing' or j->>'recipe' <> 'Main Run' or (j->>'cycles_done')::int <> 3 or (j#>>'{last_cycle,cycle_no}')::int <> 3 or j#>>'{last_cycle,output}' <> 'pieces' or (j#>>'{last_cycle,is_final}')::boolean
     or j#>>'{last_cycle,machine}' <> 'PE28' or j#>>'{last_cycle,chocolate,status}' <> 'consumed' or j#>>'{route,at}' <> 'lab' or (j#>>'{route,acid}') is not null or jsonb_array_length(j->'cells') <> 27 or batch_weight_now(p1039) <> 89.185
     or (j#>>'{continued,weight}')::numeric is distinct from 89.185 or (select count(*) <> 27 or sum(value::numeric) <> 64.37 or round(avg(value::numeric), 4) <> 2.3841 from jsonb_each_text(j->'now_heights'))
     or (select string_agg(q.c::text, '-' order by q."row") from (select "row", count(*) c from batch_cells where batch_id = p1039 group by 1) q) <> '4-6-6-6-5'
     or (select array_agg(cycle_no order by start_at) from cycles where batch_id = p1039 and status = 'completed' and deleted_at is null) <> array[1, 2, 3] then raise exception 'CHECK P1039 %', j - 'cells'; end if;
  if (select count(*) from cycle_stages where batch_id = p1039 and cycle_id is null) <> 2 or (select count(*) from photos where entity_id = any(st28) and deleted_at is null) <> 3 then raise exception 'CHECK P1039 prep'; end if;
  execute same into h1 using p1084, p1136;
  if h0 is distinct from h1 or (select count(*) from recipes) <> 5 then raise exception 'CHECK something that must stay was changed'; end if;
end $do$;
COMMIT;
