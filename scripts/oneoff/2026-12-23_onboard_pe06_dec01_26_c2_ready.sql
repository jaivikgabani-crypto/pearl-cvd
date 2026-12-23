-- 23-12-2026: PE06 DEC01-26 (P1079, Kodllin PE06/P00351) ready for Cycle 2 in the Continue picker (owner request, one transaction).
-- Cycle 1 added (09-12 21:44 -> 12-12 20:44, 71 h, 45.69 -> 86.70 ct CH_577) · LJ/0049 received (34 pcs, 53.100 ct) · 2 pcs held · 34 measured cells.
-- No Cycle 2; PE06 machine state, P1119 and PE06's prep stages are not touched.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b', true);

do $$
declare
  site   uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  pe06   uuid := '29c904de-be85-4293-9694-e919850e4a88';
  b_id   uuid := '73591c2a-de5f-47cc-8a5c-4890a31f99f5';   -- P1079
  lj     uuid := '3da068f8-93a8-468d-9345-83009d2d1f3b';   -- LJ/0049
  lin    uuid := '7753c366-6935-45ef-b99b-2848f8ceeaa5';   -- its CH_577 input
  ch     uuid := 'be6f2ffb-1307-498e-89ef-4fb8e32c2a72';   -- CH_577
  recipe uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc';   -- Main Run
  jay    uuid := '47b33f95-6258-4c34-bf05-2fdbe6e71f12';
  deena  uuid := '125e995b-e3e8-4f56-877c-fc230383d452';
  c_start timestamptz := '2026-12-09 21:44:00+05:30';
  c_end   timestamptz := '2026-12-12 20:44:00+05:30';
  -- cells 1..34 after LJ/0049 facing (sheet, top-to-bottom, left-to-right)
  L  numeric[] := array[9.80,9.83,9.64,9.34, 9.14,8.45,8.54,8.82,8.71,8.85, 8.88,8.48,8.50,9.67,9.95,9.64,9.56,
                        9.67,9.65,9.16,8.55,9.12,8.15,8.32, 9.82,8.87,9.27,9.62,9.19,9.80, 9.80,9.12,9.01,8.83];
  W  numeric[] := array[9.77,9.78,9.50,9.16, 8.38,8.41,8.12,8.66,8.68,8.66, 8.73,8.44,8.15,9.58,9.71,9.53,9.22,
                        9.29,9.65,9.12,8.41,8.99,8.14,8.28, 9.22,8.71,8.80,9.60,7.69,9.60, 9.56,8.71,7.74,8.74];
  H  numeric[] := array[1.10,1.07,1.05,1.11, 1.08,1.04,1.05,1.02,1.01,1.09, 1.01,1.01,0.96,0.95,0.95,1.03,1.05,
                        0.96,0.91,0.94,0.93,0.95,0.99,1.03, 1.03,0.98,1.01,1.01,1.01,1.04, 1.07,1.09,1.06,1.11];
  CT numeric[] := array[2.020,1.955,1.835,1.670, 1.575,1.400,1.390,1.525,1.435,1.440, 1.490,1.410,1.305,1.490,1.795,1.795,1.740,
                        1.690,1.605,1.340,1.295,1.200,1.250,1.365, 1.775,1.420,1.395,1.785,1.340,1.820, 1.895,1.620,1.445,1.575];
  -- 4-6-7-7-6-4 centred on the 8 x 8 grid of a 10 / 80 Ø holder (1-based, as P1131); held cells 35-36 park on row 8
  RW int[] := array[2,2,2,2, 3,3,3,3,3,3, 4,4,4,4,4,4,4, 5,5,5,5,5,5,5, 6,6,6,6,6,6, 7,7,7,7, 8,8];
  CL int[] := array[3,4,5,6, 2,3,4,5,6,7, 1,2,3,4,5,6,7, 1,2,3,4,5,6,7, 2,3,4,5,6,7, 3,4,5,6, 4,5];
  c1 uuid := gen_random_uuid(); oA uuid := gen_random_uuid(); t_at timestamptz := now(); r record; n int;
begin
  -- ── guards ──
  if array_length(L,1) <> 34 or array_length(W,1) <> 34 or array_length(H,1) <> 34 or array_length(CT,1) <> 34 then raise exception 'cell lists are not 34'; end if;
  if (select sum(x) from unnest(H) x) <> 34.70 or (select sum(x) from unnest(CT) x) <> 53.085 then raise exception 'sheet sums differ'; end if;
  if exists (select 1 from cycles where batch_id = b_id) then raise exception 'P1079 already has a cycle'; end if;
  if (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = b_id and bc.deleted_at is null and bc.held_at_cycle is null
        and k.status = 'in_batch' and k.block_no = 'B' || (22058 + bc.cell_no)) <> 36
     or (select count(*) from batch_cells where batch_id = b_id) <> 36 then raise exception 'P1079 cells are not B22059-B22094 in cells 1-36'; end if;
  if (select status from laser_jobs where id = lj) <> 'issued' or (select status from laser_job_inputs where id = lin) <> 'pending'
     or (select status from chocolates where id = ch) <> 'at_laser' then raise exception 'LJ/0049 / CH_577 changed'; end if;
  if exists (select 1 from handovers where id = lj and status = 'pending_receipt') then raise exception 'LJ/0049 handover pending'; end if;
  if exists (select 1 from batches where kodllin_id = 360 and id <> b_id) then raise exception 'Kodllin 360 used by another batch'; end if;
  if exists (select 1 from cycles c where c.machine_id = pe06 and c.deleted_at is null and c.start_at <> coalesce(c.end_at, c.start_at + interval '1 s')
              and tstzrange(c.start_at, coalesce(c.end_at, now()), '[)') && tstzrange(c_start, c_end, '[)')) then raise exception 'PE06 cycle overlaps 09-12..12-12'; end if;

  perform set_config('app.event_note', 'CUTOVER 23-12-2026: PE06 DEC01-26 (PE06/P00351) ready for Cycle 2', true);

  -- ── 1. batch ──
  update batches set kodllin_id = 360, seed_make = 'MSU', status = 'growing', total_pieces = 34, total_weight = 45.69, recipe_id = recipe,
         holder_size = 80, no_of_moly = 2, moly_stacking_text = '4mm Flat 80Ø & 4.0/0.5 (45) 64Ø', treatment_time = '11:04 + 11:04',
         former_nos = coalesce(former_nos, '[]'::jsonb) || jsonb_build_array(jsonb_build_object('no', 'PE06/P00351', 'at', now())),
         notes = 'PE06/P00351 (Kodllin 360, PMI/1680). Source: PE11 AUG01-26 (27 pcs, 9 hold already) + 9 new pcs = 36 pcs. C1: 09-12 21:44 -> 12-12 20:44 (71 h, 45.69 -> 86.70 Ct CH_577, Pcs Move, vacuum issue, moly 5mm Flat 80Ø + 4.0/0.5(45)64Ø F/80/4/F/0011). After LJ/0049 Facing: 34 active pcs (53.100 Ct bulk / 53.085 Ct row sum, avg 1.0206 mm) + 2 PCS Hold. Recipe M-1 (H2 500 sccm). Pre-leak 0.41 (0.0064->0.0168, 25 min, SP). O2 time clean 4:00 AM. Approvals: Window/Chamber/Moly/Put/Condition/Leak SP, Layout/Microscope Gopal. CUTOVER_BACKLOG: exact 2 held piece IDs from the 36 original cells.'
   where id = b_id;

  -- ── 2. Cycle 1 (completed; a Kodllin-linked insert does not re-link PE06's open prep stages) ──
  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, start_at, start_entered_at, end_at, end_entered_at, status, is_final,
                     output_type, output_chocolate_id, output_weight, weight_entering, avg_batch_height, run_hours, shutdown_at,
                     kodllin_id, kodllin_job_no, start_remark, end_remark)
  values (c1, b_id, pe06, site, 1, 'DEC01-26', 'batch', c_start, t_at, c_end, t_at, 'completed', false,
          'chocolate', ch, 86.70, 45.69, 0.77, 71.00, c_end, 900001696, 'PMI/1680',
          'Kodllin growing job PMI/1680 (1696) · 36 pcs, 45.69 ct · Pcs Move, vacuum issue',
          'Entered at cutover 23-12-2026 from the C1 sheet: 86.70 ct CH_577');
  insert into cycle_segments(cycle_id, seq, kind, start_at, end_at, end_reason, note)
  values (c1, 1, 'methane', c_start, c_end, 'shutdown', 'Cutover 23-12-2026: C1 71 h from the sheet');
  update chocolates set batch_id = b_id where id = ch;

  -- ── 3. LJ/0049 back to the lab: 34 pcs, 53.100 ct ──
  insert into laser_outputs(id, job_id, input_id, split, process, piece_count, weight, heights, dest, note, at, person_id)
  values (oA, lj, lin, 'A', 'Same Ht Facing', 34, 53.100, (select jsonb_agg(jsonb_build_object('post', x) order by i) from unnest(H) with ordinality u(x, i)), 'lab',
          '34 pcs faced & returned for PE06 DEC01-26 Cycle 2 (avg 1.0206 mm; 2 pcs Hold tracked on batch_cells)', t_at, jay);
  insert into laser_job_outputs(id, job_id, input_id, role, piece_type, piece_id, piece_no, weight)
  values (gen_random_uuid(), lj, lin, 'same_piece', 'chocolate', ch, 'CH_577', 53.100);

  -- ── 4. cells: park all off-grid, then 34 on the sheet layout + 2 held ──
  update batch_cells set row = 100 + cell_no, col = 100 where batch_id = b_id;
  for r in select bc.id cell_id, bc.cell_no, bc.block_id, k.block_no from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = b_id order by bc.cell_no loop
    update batch_cells set row = RW[r.cell_no], col = CL[r.cell_no] where id = r.cell_id;
    if r.cell_no <= 34 then
      update blocks set length = L[r.cell_no], width = W[r.cell_no], height = H[r.cell_no], weight = CT[r.cell_no] where id = r.block_id;
      insert into cycle_cell_heights(cycle_id, cell_id, final_height, final_weight) values (c1, r.cell_id, H[r.cell_no], CT[r.cell_no]);
      -- height only: laser_job_totals sums output weights, the 53.100 is on the same_piece row
      insert into laser_job_outputs(id, job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, height)
      values (gen_random_uuid(), lj, lin, 'cell_piece', 'block', r.block_id, r.block_no, r.cell_no, H[r.cell_no]);
    else
      update batch_cells set held_at_cycle = 2, hold_reason = '2 PCS Hold (23-12 C2 Main Sheet) - CUTOVER_BACKLOG' where id = r.cell_id;
    end if;
  end loop;
  update laser_job_inputs set status = 'received', received_at = t_at, mode = 'lean', received_by = deena, returned_by = jay where id = lin;
  perform laser_job_totals(lj, t_at);
  update chocolates set status = 'available', current_weight = 53.100 where id = ch;
  perform set_config('app.event_note', '', true);

  -- ── checks before commit ──
  if (select count(*) from jsonb_each_text(batch_now_heights(b_id))) <> 34
     or (select round(avg(value::numeric), 4) from jsonb_each_text(batch_now_heights(b_id))) <> 1.0206 then raise exception 'Continue prefill is not 34 heights averaging 1.0206'; end if;
  if batch_weight_now(b_id) <> 53.100 then raise exception 'weight now is %', batch_weight_now(b_id); end if;
  if batch_route(b_id)->>'at' <> 'lab' then raise exception 'route is %', batch_route(b_id)->>'at'; end if;
  if (select status from laser_jobs where id = lj) <> 'received' then raise exception 'LJ/0049 not received'; end if;
  if cycle_deposition_hours(c1) <> 71 then raise exception 'deposition hours %', cycle_deposition_hours(c1); end if;
  if exists (select 1 from batch_cells bc where bc.batch_id = b_id and bc.held_at_cycle is null
              and sqrt(power((bc.col - 0.5) * 10 - 40, 2) + power((bc.row - 0.5) * 10 - 40, 2)) > 40) then raise exception 'cell outside the 80 Ø holder'; end if;
  if exists (select 1 from cycles where batch_id = b_id and cycle_no >= 2) then raise exception 'Cycle 2 appeared'; end if;
  if exists (select 1 from cycle_stages where cycle_id = c1) then raise exception 'prep stages got linked to C1'; end if;
end $$;
commit;
