-- 23-12-2026: PE05 JUL01-26 (P1015) ready for Cycle 6 in the Continue picker (owner request, one transaction).
-- Placeholder cycle -> Cycle 5 (22-08 03:31), real Cycle 1 added (18-07 00:50), CH_1016 121.370 ct, 7 verified heights, 20 / 80 Ø layout.
-- No Cycle 6; P1118, PE05 machine state and PJ/0009 are not touched.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b', true);

do $$
declare
  site   uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  pe05   uuid := '3ee3533c-83cf-4078-b7fb-6c2faf7db1dd';
  b_id   uuid := 'be0eed3b-c25f-4a30-abca-8a4b0266927a';   -- P1015
  c5     uuid := '3ededef1-c026-4171-9615-1bc4238019bb';   -- the placeholder cycle, becomes Cycle 5
  ch     uuid := 'a2937859-8d73-56d4-be95-c3689f67d474';   -- CH_1016
  lj     uuid := 'addbd3f6-419c-468a-9ea4-e062b2e02d41';   -- LJ/0031
  recipe uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc';   -- Main Run
  pj9    uuid := (select id from polish_jobs where job_no = 'PJ/0009');
  H  numeric[] := array[3.16, 3.20, 3.30, 3.13, 3.25, 3.24, 3.16];
  CT numeric[] := array[17.339, 17.339, 17.339, 17.339, 17.339, 17.339, 17.336];
  -- 2-3-2 on the 4 x 4 grid of a 20 / 80 Ø holder (1-based)
  RW int[] := array[1,1, 2,2,2, 3,3];
  CL int[] := array[2,3, 1,2,3, 2,3];
  c1 uuid := gen_random_uuid(); t_at timestamptz := now(); r record; n int;
  p1118_before text; pj9_before text; pe05_before text;
begin
  -- ── guards ──
  if (select sum(x) from unnest(H) x) <> 22.44 or (select sum(x) from unnest(CT) x) <> 121.370 then raise exception 'sheet sums differ'; end if;
  if (select count(*) from cycles where batch_id = b_id) <> 1 or (select cycle_no from cycles where id = c5) <> 1 then raise exception 'P1015 cycles changed'; end if;
  if (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = b_id and bc.held_at_cycle is null and bc.deleted_at is null
        and k.status = 'in_batch' and k.block_no = 'B' || (20328 + bc.cell_no)) <> 7 or (select count(*) from batch_cells where batch_id = b_id) <> 7 then raise exception 'P1015 cells are not B20329-B20335'; end if;
  if (select count(*) from laser_job_outputs where job_id = lj and role = 'cell_piece' and cell_no between 1 and 7 and deleted_at is null) <> 7 then raise exception 'LJ/0031 cell rows changed'; end if;
  if (select batch_id from laser_jobs where id = lj) is not null and (select batch_id from laser_jobs where id = lj) <> b_id then raise exception 'LJ/0031 belongs to another batch'; end if;
  if exists (select 1 from cycles c where c.machine_id = pe05 and c.deleted_at is null and c.batch_id <> b_id and c.start_at <> coalesce(c.end_at, c.start_at + interval '1 s')
              and (tstzrange(c.start_at, coalesce(c.end_at, now())) && tstzrange('2026-07-18 00:50+05:30', '2026-07-19 07:50+05:30')
                or tstzrange(c.start_at, coalesce(c.end_at, now())) && tstzrange('2026-08-22 03:31+05:30', '2026-08-30 12:00+05:30'))) then raise exception 'PE05 cycle overlaps'; end if;
  select to_jsonb(c)::text into p1118_before from cycles c where id = 'b66baf92-6737-4236-bac0-0343d176f9ae';
  select to_jsonb(p)::text into pj9_before from polish_jobs p where id = pj9;
  select to_jsonb(s)::text into pe05_before from machine_state s where machine_id = pe05;

  perform set_config('app.event_note', 'CUTOVER 23-12-2026: PE05 JUL01-26 ready for Cycle 6', true);

  -- ── 1. batch ──
  update batches set holder_size = 80, seed_make = 'MSU', recipe_id = recipe, total_weight = 38.13, no_of_moly = 2,
         moly_stacking_text = '4mm Flat 80Ø & 4.0/0.5 (40) 64Ø',
         notes = 'PE05 JUL01-26 (7 pcs, 20x20, MSU, Separate). Source: PE10/JUN01-26 (3 pcs) + PE05/JUN02-26 (4 pcs). C1: 18-07-26 00:50 IST (38.13 Ct, 0.94 mm, moly 5.0mm Flat + 4.0/0.5(50)-64Ø, Recipe M1). C5: 22-08-26 03:31 IST (initial 1.90 mm / 72.95 Ct, regrowth 2.09 mm / 80.04 Ct, moly 4.0mm Flat + 4.0/0.5(50)-64Ø). C6 ready: 121.370 Ct, avg 3.2057 mm, Recipe M-1 (H2 500 sccm). Microscope: Sd. Belt Already. Defect map: Belt + Inclusion + Dust + 2 crack Already. CUTOVER_BACKLOG: Cycles 2-4 historical sheets, exact C5 end time, and individual L/W/Ct for the 7 blocks not on sheet.'
   where id = b_id;

  -- ── 2. placeholder -> Cycle 5, then the real Cycle 1 ──
  update cycles set cycle_no = 5, start_at = '2026-08-22 03:31:00+05:30', end_at = '2026-08-30 12:00:00+05:30', weight_entering = 80.04, avg_batch_height = 2.09,
         status = 'completed', is_final = false, output_type = 'chocolate', output_chocolate_id = ch,
         start_remark = concat_ws(' · ', start_remark, 'C5 from the sheet: initial 1.90 mm / 72.95 Ct, regrowth 2.09 mm / 80.04 Ct'),
         end_remark = concat_ws(' · ', end_remark, 'CUTOVER_BACKLOG: exact C5 end time (30-08 12:00 is the stock date)')
   where id = c5;
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, end_at, end_entered_at, status, is_final,
                     output_type, weight_entering, avg_batch_height, start_remark, end_remark)
  values (c1, b_id, pe05, site, 1, 'JUL01-26', 'batch', '2026-07-18 00:50:00+05:30', t_at, '2026-07-19 07:50:00+05:30', t_at, 'completed', false,
          'chocolate', 38.13, 0.94, 'C1 from the sheet: 7 pcs, 38.13 Ct, 0.94 mm (3 pcs PE10/JUN01-26 + 4 pcs PE05/JUN02-26)',
          'CUTOVER_BACKLOG: exact C1 end (sheet page 1 logged 30:55 h); Cycles 2-4 not entered');

  -- ── 3. CH_1016 121.370 ct; LJ/0031 linked, its 7 cell rows carry the verified heights ──
  update chocolates set status = 'available', current_weight = 121.370 where id = ch;
  update laser_jobs set batch_id = b_id where id = lj and batch_id is null;
  for r in select o.id, o.cell_no from laser_job_outputs o where o.job_id = lj and o.role = 'cell_piece' and o.deleted_at is null order by o.cell_no loop
    update laser_job_outputs set height = H[r.cell_no], weight = CT[r.cell_no] where id = r.id;
  end loop;
  update laser_jobs set output_weight = 121.370, loss_weight = input_weight - 121.370,
         loss_pct = case when input_weight > 0 then round((input_weight - 121.370) * 100 / input_weight, 2) end where id = lj;

  -- ── 4. blocks, layout, Cycle 5 final heights ──
  update batch_cells set row = 100 + cell_no, col = 100 where batch_id = b_id;
  for r in select bc.id cell_id, bc.cell_no, bc.block_id from batch_cells bc where bc.batch_id = b_id order by bc.cell_no loop
    update batch_cells set row = RW[r.cell_no], col = CL[r.cell_no] where id = r.cell_id;
    update blocks set height = H[r.cell_no], weight = CT[r.cell_no] where id = r.block_id;
    insert into cycle_cell_heights(cycle_id, cell_id, final_height, final_weight) values (c5, r.cell_id, H[r.cell_no], CT[r.cell_no])
    on conflict (cycle_id, cell_id) do update set final_height = excluded.final_height, final_weight = excluded.final_weight;
  end loop;
  perform set_config('app.event_note', '', true);

  -- ── checks before commit ──
  if (select count(*) from jsonb_each_text(batch_now_heights(b_id))) <> 7
     or (select round(avg(value::numeric), 4) from jsonb_each_text(batch_now_heights(b_id))) <> 3.2057 then raise exception 'Continue prefill is not 7 heights averaging 3.2057'; end if;
  if batch_weight_now(b_id) <> 121.370 then raise exception 'weight now is %', batch_weight_now(b_id); end if;
  if batch_route(b_id)->>'at' <> 'lab' then raise exception 'route is %', batch_route(b_id)->>'at'; end if;
  if (select max(cycle_no) from cycles where batch_id = b_id and status = 'completed' and deleted_at is null) <> 5 then raise exception 'last cycle is not 5'; end if;
  if exists (select 1 from batch_cells bc where bc.batch_id = b_id and (bc.row not between 1 and 4 or bc.col not between 1 and 4
              or sqrt(power((bc.col - 0.5) * 20 - 40, 2) + power((bc.row - 0.5) * 20 - 40, 2)) > 40)) then raise exception 'cell outside the 20 / 80 Ø grid'; end if;
  if exists (select 1 from cycles where batch_id = b_id and cycle_no = 6) then raise exception 'Cycle 6 appeared'; end if;
  if (select to_jsonb(c)::text from cycles c where id = 'b66baf92-6737-4236-bac0-0343d176f9ae') is distinct from p1118_before then raise exception 'P1118 changed'; end if;
  if (select to_jsonb(p)::text from polish_jobs p where id = pj9) is distinct from pj9_before then raise exception 'PJ/0009 changed'; end if;
  if (select to_jsonb(s)::text from machine_state s where machine_id = pe05) is distinct from pe05_before then raise exception 'PE05 state changed'; end if;
end $$;
commit;
