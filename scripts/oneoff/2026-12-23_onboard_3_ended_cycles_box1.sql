-- 23-12-2026: onboard 3 ended-cycle bags into BOX-1 (Hold for laser), as available chocolates ready to issue to laser.
--   PE13 DEC01-26  new batch, C3 ended 19-12 (36 pcs, 96.605 ct, 1.57 mm)
--   PE07 NOV02-26  P1056, C2 ended 19-12 (22 ran + 2 held, 121.275 ct, 3.12 mm)
--   PE10 MAY02-26  new batch, C11 ended 18-12 (7 pcs 20x20, 239.450 ct, 6.56 mm)
-- No laser jobs / handovers; running cycles, open jobs, P1107 / P1105 untouched. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  p1056 uuid := 'b0ac4c16-1e5c-4156-95eb-15141c2be954';
  pe13 uuid; pe07 uuid; pe10 uuid; b1 storage_boxes; ch1057 chocolates;
  -- PE13: centre-out layout of the 36 cells on the 10/80 grid (same as the archived floor-sheet copy)
  L13 int[] := array[4,4, 4,5, 5,4, 5,5, 3,4, 3,5, 4,3, 4,6, 5,3, 5,6, 6,4, 6,5, 3,3, 3,6, 6,3, 6,6, 2,4, 2,5,
                     4,2, 4,7, 5,2, 5,7, 7,4, 7,5, 2,3, 2,6, 3,2, 3,7, 6,2, 6,7, 7,3, 7,6, 1,4, 1,5, 2,2, 2,7];
  -- PE10: 2-3-2 on the 20/80 grid
  L10 int[] := array[1,2, 1,3, 2,1, 2,2, 2,3, 3,2, 3,3];
  bid uuid; cyid uuid; cid uuid; kid uuid; cellid uuid; sn bigint; i int; n int; w numeric; cno text;
  e13 timestamptz := '2026-12-19 12:00:00+05:30'; e07 timestamptz := '2026-12-19 12:00:00+05:30'; e10 timestamptz := '2026-12-18 12:00:00+05:30';
  s13 timestamptz; s07 timestamptz; msr int;
  running_before text; laser_before text; polish_before text;
begin
  s13 := e13 - interval '35 hours 2 minutes'; s07 := e07 - interval '33 hours 25 minutes';
  select id into pe13 from machines where code = 'PE13'; select id into pe07 from machines where code = 'PE07'; select id into pe10 from machines where code = 'PE10';
  select * into b1 from storage_boxes where box_no = 'BOX-1' and active;
  select * into ch1057 from chocolates where chocolate_no = 'CH_1057' and deleted_at is null;

  -- ── guards ──
  if pe13 is null or pe07 is null or pe10 is null or b1.id is null then raise exception 'machine or BOX-1 missing'; end if;
  if pe07 <> 'd5c9aa6c-2f57-4d0c-96d3-2a50e7525a9b' then raise exception 'PE07 id changed'; end if;
  if exists (select 1 from batches where deleted_at is null and ((ident_machine_id = pe13 and ident_run = 'DEC01-26') or (ident_machine_id = pe10 and ident_run = 'MAY02-26'))) then raise exception 'PE13 DEC01-26 or PE10 MAY02-26 already in the app'; end if;
  if (select status from batches where id = p1056 and deleted_at is null) is distinct from 'growing' then raise exception 'P1056 not growing'; end if;
  if (select count(*) from batch_cells where batch_id = p1056 and held_at_cycle is null and deleted_at is null) <> 24 then raise exception 'P1056 not 24 cells'; end if;
  if (select count(*) from cycles where batch_id = p1056 and deleted_at is null) <> 1 or not exists (select 1 from cycles where batch_id = p1056 and cycle_no = 1 and status = 'completed') then raise exception 'P1056 is not cycle 1 only'; end if;
  if ch1057.status is distinct from 'available' or ch1057.batch_id <> p1056 then raise exception 'CH_1057 not available on P1056'; end if;
  if exists (select 1 from laser_job_inputs where piece_id = ch1057.id and status = 'pending') or exists (select 1 from polish_jobs where batch_id = p1056 and status = 'issued') then raise exception 'P1056 has an open job'; end if;
  select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) into running_before from cycles c where c.status = 'running' and c.deleted_at is null;
  select md5(string_agg(to_jsonb(j)::text || coalesce((select string_agg(to_jsonb(li)::text, '' order by li.id) from laser_job_inputs li where li.job_id = j.id), ''), '' order by j.id)) into laser_before from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null;
  select md5(string_agg(to_jsonb(p)::text || coalesce((select string_agg(to_jsonb(x)::text, '' order by x.id) from polish_job_pieces x where x.job_id = p.id), ''), '' order by p.id)) into polish_before from polish_jobs p where p.status = 'issued' and p.deleted_at is null;
  select coalesce(max(sr), 0) into msr from box_manifest where box_id = b1.id and deleted_at is null and parent_id is null;
  perform set_config('app.event_note', 'CUTOVER_BACKLOG: ended-cycle bag tag onboarded 23-12-2026', true);

  -- ══ 1. PE13 DEC01-26: new batch, cycle 3 ══
  bid := gen_random_uuid(); cyid := gen_random_uuid(); cid := gen_random_uuid();
  insert into batches(id, batch_no, machine_id, site_id, start_type, seed_size, holder_size, notes, total_pieces, total_weight, loaded_at, status, former_nos, ident_machine_id, ident_run)
  values (bid, 'P' || next_number('batch_no'), null, site, 'batch', 10, 80,
          'CUTOVER_BACKLOG: onboarded from 19-12-26 ended-cycle bag tag; C3 ended (35:02 h, 96.605 ct, avg 1.57 mm); H.T Ok.', 36, 96.605, s13, 'growing', '[]'::jsonb, pe13, 'DEC01-26');
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, end_at, end_entered_at, shutdown_at, end_remark,
                     is_final, status, output_type, output_weight, avg_batch_height, run_hours, laser_plan, laser_remark)
  values (cyid, bid, pe13, site, 3, 'DEC01-26', 'batch', s13, now(), e13, now(), e13,
          'CUTOVER_BACKLOG: C1-C2 not logged; C3 bag tag 19-12-26; H.T Ok.; Laser: Side DLC, Separate, Same Ht Facing',
          false, 'completed', 'chocolate', 96.605, 1.57, 35.03, array['Side DLC','Separate','Same Ht Facing'], 'H.T Ok.');
  insert into cycle_segments(cycle_id, seq, kind, start_at, end_at, end_reason, note) values (cyid, 1, 'methane', s13, e13, 'shutdown', 'CUTOVER_BACKLOG: 35:02 h per bag tag');
  for i in 1..36 loop
    kid := gen_random_uuid(); cellid := gen_random_uuid(); sn := next_number('barcode_block');
    w := case when i = 36 then 2.700 else 2.683 end;
    insert into blocks(id, block_no, barcode, site_id, grow_count, seed_separated, status, height, weight)
    values (kid, 'B' || sn, '3' || lpad(sn::text, 9, '0'), site, 3, false, 'in_batch', 1.57, w);
    insert into batch_cells(id, batch_id, cell_no, row, col, piece_type, block_id) values (cellid, bid, i, L13[2*i-1], L13[2*i], 'block', kid);
    insert into cycle_cell_heights(cycle_id, cell_id, final_height, final_weight) values (cyid, cellid, 1.57, w);
  end loop;
  insert into chocolates(id, chocolate_no, barcode, site_id, batch_id, origin_cycle_id, weight, current_weight, height, total_pieces, status, box_id, last_box_id, location_id)
  select cid, 'CH_' || next_number('chocolate_no'), '5' || lpad(next_number('barcode_chocolate')::text, 9, '0'), site, bid, cyid, 96.605, 96.605, 1.57, 36, 'available', b1.id, b1.id, b1.location_id;
  update cycles set output_chocolate_id = cid where id = cyid;
  msr := msr + 1;
  insert into box_manifest(box_id, sr, kind, chocolate_id, code, machine, lot, pcs, ct, avg_h, sd_date, size_group, source, note)
  values (b1.id, msr, 'chocolate', cid, 'CH · PE13-DEC01', 'PE13', 'DEC01-26', 36, 96.605, 1.57, date '2026-12-19', '10x10', 'app', 'Laser: Side DLC, Separate, Same Ht Facing | H.T Ok.');

  -- ══ 2. PE07 NOV02-26: P1056 cycle 2 (22 ran, cells 23-24 held) ══
  cyid := gen_random_uuid(); cid := gen_random_uuid();
  update batch_cells set held_at_cycle = 2, hold_reason = 'CUTOVER_BACKLOG: 22 of 24 pcs ran in C2 per 19-12-26 bag tag'
   where batch_id = p1056 and cell_no in (23, 24);
  get diagnostics n = row_count; if n <> 2 then raise exception 'P1056 hold % cells', n; end if;
  update batches set total_pieces = 22 where id = p1056;
  update chocolates set status = 'consumed' where id = ch1057.id;   -- consumed into C2 (leave_box trigger clears any box)
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, input_chocolate_id, start_at, start_entered_at, end_at, end_entered_at, shutdown_at, end_remark,
                     is_final, status, output_type, output_weight, avg_batch_height, run_hours, weight_entering, laser_plan, laser_remark)
  values (cyid, p1056, pe07, site, 2, 'NOV02-26', 'chocolate', ch1057.id, s07, now(), e07, now(), e07,
          'CUTOVER_BACKLOG: C2 bag tag 19-12-26; 22 active + 2 held; H.T Ok.; Laser: Side DLC, Separate, Same Ht Facing',
          false, 'completed', 'chocolate', 121.275, 3.12, 33.42, 120.00, array['Side DLC','Separate','Same Ht Facing'], 'H.T Ok.');
  insert into cycle_segments(cycle_id, seq, kind, start_at, end_at, end_reason, note) values (cyid, 1, 'methane', s07, e07, 'shutdown', 'CUTOVER_BACKLOG: 33:25 h per bag tag');
  for i in 1..22 loop
    w := case when i = 22 then 5.502 else 5.513 end;
    select id, block_id into cellid, kid from batch_cells where batch_id = p1056 and cell_no = i;
    update blocks set height = 3.12, weight = w, grow_count = 2 where id = kid;
    insert into cycle_cell_heights(cycle_id, cell_id, final_height, final_weight) values (cyid, cellid, 3.12, w);
  end loop;
  insert into chocolates(id, chocolate_no, barcode, site_id, batch_id, origin_cycle_id, weight, current_weight, height, total_pieces, status, box_id, last_box_id, location_id)
  select cid, 'CH_' || next_number('chocolate_no'), '5' || lpad(next_number('barcode_chocolate')::text, 9, '0'), site, p1056, cyid, 121.275, 121.275, 3.12, 22, 'available', b1.id, b1.id, b1.location_id;
  update cycles set output_chocolate_id = cid where id = cyid;
  msr := msr + 1;
  insert into box_manifest(box_id, sr, kind, chocolate_id, code, machine, lot, pcs, ct, avg_h, sd_date, size_group, source, note)
  values (b1.id, msr, 'chocolate', cid, 'CH · PE07-NOV02', 'PE07', 'NOV02-26', 22, 121.275, 3.12, date '2026-12-19', '10x10', 'app', 'Laser: Side DLC, Separate, Same Ht Facing | H.T Ok.');

  -- ══ 3. PE10 MAY02-26: new batch, cycle 11 (run hours blank) ══
  bid := gen_random_uuid(); cyid := gen_random_uuid(); cid := gen_random_uuid();
  insert into batches(id, batch_no, machine_id, site_id, start_type, seed_size, holder_size, notes, total_pieces, total_weight, loaded_at, status, former_nos, ident_machine_id, ident_run)
  values (bid, 'P' || next_number('batch_no'), null, site, 'batch', 20, 80,
          'CUTOVER_BACKLOG: onboarded from 18-12-26 ended-cycle bag tag; C11 ended (run hrs blank, 239.450 ct, avg 6.56 mm).', 7, 239.450, e10, 'growing', '[]'::jsonb, pe10, 'MAY02-26');
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, end_at, end_entered_at, shutdown_at, end_remark,
                     is_final, status, output_type, output_weight, avg_batch_height, laser_plan)
  values (cyid, bid, pe10, site, 11, 'MAY02-26', 'batch', e10, now(), e10, now(), e10,
          'CUTOVER_BACKLOG: C1-C10 not logged; C11 bag tag 18-12-26 (run hrs blank); Laser: Side DLC, Separate',
          false, 'completed', 'chocolate', 239.450, 6.56, array['Side DLC','Separate']);
  for i in 1..7 loop
    kid := gen_random_uuid(); cellid := gen_random_uuid(); sn := next_number('barcode_block');
    w := case when i = 7 then 34.208 else 34.207 end;
    insert into blocks(id, block_no, barcode, site_id, grow_count, seed_separated, status, height, weight)
    values (kid, 'B' || sn, '3' || lpad(sn::text, 9, '0'), site, 11, false, 'in_batch', 6.56, w);
    insert into batch_cells(id, batch_id, cell_no, row, col, piece_type, block_id) values (cellid, bid, i, L10[2*i-1], L10[2*i], 'block', kid);
    insert into cycle_cell_heights(cycle_id, cell_id, final_height, final_weight) values (cyid, cellid, 6.56, w);
  end loop;
  insert into chocolates(id, chocolate_no, barcode, site_id, batch_id, origin_cycle_id, weight, current_weight, height, total_pieces, status, box_id, last_box_id, location_id)
  select cid, 'CH_' || next_number('chocolate_no'), '5' || lpad(next_number('barcode_chocolate')::text, 9, '0'), site, bid, cyid, 239.450, 239.450, 6.56, 7, 'available', b1.id, b1.id, b1.location_id;
  update cycles set output_chocolate_id = cid where id = cyid;
  msr := msr + 1;
  insert into box_manifest(box_id, sr, kind, chocolate_id, code, machine, lot, pcs, ct, avg_h, sd_date, size_group, source, note)
  values (b1.id, msr, 'chocolate', cid, 'CH · PE10-MAY02', 'PE10', 'MAY02-26', 7, 239.450, 6.56, date '2026-12-18', '20x20', 'app', 'Laser: Side DLC, Separate');
  perform set_config('app.event_note', '', true);

  -- ── checks before commit ──
  for bid in select id from batches where id = p1056 or (deleted_at is null and ((ident_machine_id = pe13 and ident_run = 'DEC01-26') or (ident_machine_id = pe10 and ident_run = 'MAY02-26'))) loop
    if (select count(*) from jsonb_object_keys(coalesce(batch_now_heights(bid), '{}'::jsonb))) <> (select total_pieces from batches where id = bid) then raise exception 'heights count off on %', bid; end if;
    if (select batch_route(bid)->>'at') <> 'lab' then raise exception 'batch % not in lab', bid; end if;
  end loop;
  if (select count(*) from chocolates where box_id = b1.id and deleted_at is null and created_at >= now() - interval '1 minute' and status = 'available') <> 3 then raise exception 'new chocolates not in BOX-1'; end if;
  if (select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) from cycles c where c.status = 'running' and c.deleted_at is null) is distinct from running_before then raise exception 'a running cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(j)::text || coalesce((select string_agg(to_jsonb(li)::text, '' order by li.id) from laser_job_inputs li where li.job_id = j.id), ''), '' order by j.id)) from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null) is distinct from laser_before then raise exception 'open laser jobs changed'; end if;
  if (select md5(string_agg(to_jsonb(p)::text || coalesce((select string_agg(to_jsonb(x)::text, '' order by x.id) from polish_job_pieces x where x.job_id = p.id), ''), '' order by p.id)) from polish_jobs p where p.status = 'issued' and p.deleted_at is null) is distinct from polish_before then raise exception 'open polish jobs changed'; end if;
end $$;
commit;
