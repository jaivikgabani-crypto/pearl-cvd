-- 23-12-2026: PE22 DEC01-26 batch made ready to start (owner request, one transaction). No cycle, no readings, PE22 state untouched.
-- PJ/0018 received (20 seeds into the batch, 32 back to lab stock) · 12 pcs pulled out of P1024 (JUL02-26) as new seeds · 32 cells.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b', true);

do $$
declare
  site   uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  pe22   uuid := '7ecca840-854e-4252-870b-42317bdf5d2b';
  p1024  uuid := 'f6220e7f-40f8-458f-9e84-f112ca7d013d';
  p1071  uuid := '0784e812-313d-4ef1-ae8f-b8c8a3e8ea2f';
  pj18   uuid := 'b16eb0c8-0d37-4179-8def-0d97e7a067be';
  recipe uuid := '4ec54a9d-aec0-4582-8ef0-0e753bf506ff';   -- Seed Run
  yellow uuid := 'c3a49f8f-a3ee-4905-8957-759af6c8b246';
  satya  uuid := '891cdda8-5913-4bc7-a318-7a1471e432ba';
  deena  uuid := '125e995b-e3e8-4f56-877c-fc230383d452';
  -- cells 1..32: L, W, H, ct (sheet, top-to-bottom, left-to-right)
  L  numeric[] := array[8.16,9.74,10.06,9.75, 8.28,9.25,8.01,7.73,8.24,8.24, 9.09,8.06,7.68,8.09,8.32,9.11, 8.24,8.48,8.01,8.22,8.81,8.74,
                        9.10,8.18,7.50,7.62,8.03,8.43, 8.45,9.58,9.04,9.40];
  W  numeric[] := array[7.95,8.87,8.82,9.31, 8.25,9.10,7.69,7.54,7.90,8.05, 8.05,7.11,7.45,7.91,7.84,8.77, 8.04,8.34,7.81,7.56,8.08,7.35,
                        8.86,8.16,7.32,7.47,7.92,8.41, 8.36,8.92,8.83,9.25];
  H  numeric[] := array[0.98,1.01,0.94,1.01, 0.94,0.92,0.82,0.77,0.87,1.03, 0.98,0.90,0.80,0.81,0.80,0.95, 1.03,0.94,0.82,0.81,0.81,0.99,
                        0.95,0.92,0.83,0.85,0.96,0.98, 1.02,0.98,1.01,0.98];
  CT numeric[] := array[1.190,1.515,1.595,1.565, 1.220,1.480,0.920,0.895,1.095,1.280, 1.345,0.990,0.855,0.945,0.980,1.400, 1.280,1.225,0.970,0.920,1.055,1.095,
                        1.465,1.195,0.920,0.840,1.170,1.310, 1.370,1.535,1.495,1.620];
  -- the sheet's 6 rows (4,6,6,6,6,4 pieces) centred on the 8 x 8 grid of a 10 / 80 Ø holder, 1-based (as P1131 / P1134)
  RW int[] := array[2,2,2,2, 3,3,3,3,3,3, 4,4,4,4,4,4, 5,5,5,5,5,5, 6,6,6,6,6,6, 7,7,7,7];
  CL int[] := array[3,4,5,6, 2,3,4,5,6,7, 2,3,4,5,6,7, 2,3,4,5,6,7, 2,3,4,5,6,7, 3,4,5,6];
  bid uuid := gen_random_uuid(); bno text; sid uuid; sn bigint; r record; i int; n int; t_at timestamptz := now();
begin
  -- ── guards ──
  if array_length(L,1) <> 32 or array_length(W,1) <> 32 or array_length(H,1) <> 32 or array_length(CT,1) <> 32 then raise exception 'cell lists are not 32'; end if;
  if (select sum(x) from unnest(H) x) <> 29.41 or (select sum(x) from unnest(CT) x) <> 38.735 then raise exception 'sheet sums differ (H %, ct %)', (select sum(x) from unnest(H) x), (select sum(x) from unnest(CT) x); end if;
  if (select status from polish_jobs where id = pj18) <> 'issued' then raise exception 'PJ/0018 is not issued'; end if;
  if exists (select 1 from handovers where id = pj18 and status = 'pending_receipt') then raise exception 'PJ/0018 handover still pending'; end if;
  if (select count(*) from polish_job_pieces x join seeds s on s.id = x.piece_id where x.job_id = pj18 and s.status = 'at_polish'
        and s.seed_no between 'S20279' and 'S20330' and length(s.seed_no) = 6) <> 52 then raise exception 'PJ/0018 does not hold S20279-S20330 at polish'; end if;
  if (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = p1024 and bc.deleted_at is null and bc.held_at_cycle is null
        and bc.released_at is null and k.status = 'in_batch') <> 28 then raise exception 'P1024 does not have 28 blocks in batch'; end if;
  if exists (select 1 from cycles where batch_id = p1024 and status = 'running') then raise exception 'P1024 is running'; end if;
  if (run_name_taken('DEC01-26', pe22, site, null)).id is not null then raise exception 'PE22 DEC01-26 already exists'; end if;
  if exists (select 1 from cycles where machine_id = pe22 and status = 'running' and deleted_at is null) then raise exception 'PE22 has a running cycle'; end if;

  -- ── 3. the batch (status loaded = waiting for Cycle 1; not loaded on a machine) ──
  bno := 'P' || next_number('batch_no');
  insert into batches(id, batch_no, machine_id, site_id, recipe_id, start_type, no_of_moly, moly_stacking_text, seed_size, holder_size, notes,
                      total_pieces, total_weight, loaded_at, status, ident_machine_id, ident_run, treatment_time, former_nos)
  values (bid, bno, null, site, recipe, 'batch', 2, '4mm Flat 80Ø & 4.0/0.5 (45) 64Ø', 10, 80,
          'Mixed 32-pc YELLOW Seed Run (Recipe S-9): 20 pcs from PE26 DEC01-26 (P1071/PJ0018, S20279–S20298) + 12 pcs from PE07-PE16-PE25 JUL02-26 (P1024). Sheet bulk weight 38.855 Ct vs 32-row sum 38.735 Ct (+0.120 Ct). Pre-leak 0.415625 (0.0040->0.0173, 32/34m, Rajesh). Defect note: Crack + polish mark + Dust type + polish mark Already. Approvals: Window/Chamber/Moly SP, Layout Gopal, Put Layout S.Y, Condition D.N, Microscope Sd/Gopal, Final Start Gopal. Physical start on sheet: 22-12 21:10 IST (CUTOVER_BACKLOG: exact mapping of which 20/12 IDs correspond to cells 1..32).',
          32, 38.855, '2026-12-22 21:00:00+05:30', 'loaded', pe22, 'DEC01-26', '11:04 + 11:04 min', '[]'::jsonb);

  -- ── 1. PJ/0018 received: S20279-S20298 into cells 1..20, S20299-S20330 back to lab stock ──
  perform set_config('app.event_note', 'Received from polish PJ/0018 on 23-12-2026', true);
  update seeds s set status = 'available' from polish_job_pieces x
   where x.job_id = pj18 and x.piece_id = s.id and s.seed_no between 'S20299' and 'S20330' and length(s.seed_no) = 6 and s.status = 'at_polish';
  get diagnostics n = row_count; if n <> 32 then raise exception 'returned % seeds to stock, expected 32', n; end if;
  perform set_config('app.event_note', 'Received from polish PJ/0018 · loaded into ' || bno || ' (PE22 DEC01-26)', true);
  i := 0;
  for r in select s.id, s.seed_no from polish_job_pieces x join seeds s on s.id = x.piece_id
            where x.job_id = pj18 and s.seed_no between 'S20279' and 'S20298' and length(s.seed_no) = 6 order by s.seed_no loop
    i := i + 1;
    update seeds set status = 'in_batch', color_id = yellow, length = L[i], width = W[i], height = H[i], weight = CT[i] where id = r.id;
    update polish_job_pieces set height_after = H[i] where job_id = pj18 and piece_id = r.id;
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, start_weight, start_length, start_width, start_height, added_at_cycle)
    values (bid, i, RW[i], CL[i], 'seed', r.id, CT[i], L[i], W[i], H[i], 1);
  end loop;
  if i <> 20 then raise exception 'loaded % PJ/0018 seeds, expected 20', i; end if;
  update polish_jobs set status = 'received', received_at = t_at, received_by = deena, returned_by = satya,
         notes = concat_ws(' · ', notes, 'Received 23-12-2026; 20 seeds (S20279–S20298) loaded into PE22 DEC01-26, 32 seeds (S20299–S20330) returned to lab stock.')
   where id = pj18;

  -- ── 2. P1024 cells 17..28 (B20500-B20511) out of P1024: blocks sliced into 12 new seeds for cells 21..32 ──
  for r in select bc.id cell_id, bc.cell_no, k.id block_id, k.block_no from batch_cells bc join blocks k on k.id = bc.block_id
            where bc.batch_id = p1024 and bc.deleted_at is null and bc.cell_no between 17 and 28 order by bc.cell_no loop
    i := r.cell_no + 4;   -- P1024 cell 17 -> new cell 21 ... 28 -> 32
    sn := next_number('barcode_seed'); sid := gen_random_uuid();
    perform set_config('app.event_note', 'CUTOVER 22/23-12-2026: from ' || r.block_no || ' (P1024 cell ' || r.cell_no || ', PE07 PE16/PE25/JUL02-26) into ' || bno || ' cell ' || i, true);
    insert into seeds(id, seed_no, barcode, lot_no, site_id, color_id, weight, length, width, height, status, origin, from_batch_id, from_block_id)
    values (sid, 'S' || sn, '1' || lpad(sn::text, 9, '0'), 'PE16/PE25/JUL02-26', site, yellow, CT[i], L[i], W[i], H[i], 'in_batch', 'slice', p1024, r.block_id);
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, start_weight, start_length, start_width, start_height, added_at_cycle)
    values (bid, i, RW[i], CL[i], 'seed', sid, CT[i], L[i], W[i], H[i], 1);
    perform app_event('sliced');
    update blocks set status = 'consumed' where id = r.block_id;
    perform app_event(null);
    update batch_cells set held_at_cycle = 2, hold_reason = 'Pulled into PE22 DEC01-26 (' || bno || ' cell ' || i || ')', released_at = t_at, released_to = bno
     where id = r.cell_id;
  end loop;
  perform set_config('app.event_note', '', true);
  update batches set total_pieces = 16, notes = concat_ws(' · ', notes, '12 pcs pulled into PE22 DEC01-26 on 22/23-12-2026; 16 pcs remaining.') where id = p1024;

  -- ── checks before commit ──
  if (select count(*) from batch_cells where batch_id = bid) <> 32 then raise exception 'new batch has % cells', (select count(*) from batch_cells where batch_id = bid); end if;
  if (select sum(start_height) from batch_cells where batch_id = bid) <> 29.41 or (select sum(start_weight) from batch_cells where batch_id = bid) <> 38.735 then raise exception 'cell sums differ'; end if;
  if exists (select 1 from batch_cells bc where bc.batch_id = bid and sqrt(power((bc.col - 0.5) * 10 - 40, 2) + power((bc.row - 0.5) * 10 - 40, 2)) > 40) then raise exception 'cell outside the 80 Ø holder'; end if;
  if (select count(*) from batch_cells where batch_id = p1024 and held_at_cycle is null and deleted_at is null) <> 16 then raise exception 'P1024 does not keep 16 cells'; end if;
  if exists (select 1 from cycles where batch_id = bid) then raise exception 'a cycle appeared'; end if;
  if exists (select 1 from cycles where machine_id = pe22 and status = 'running' and deleted_at is null) then raise exception 'PE22 is running'; end if;
  if (select count(*) from seeds where from_batch_id = p1071 and status = 'at_polish') <> 0 then raise exception 'P1071 seeds left at polish'; end if;
  raise notice 'new batch %', bno;
end $$;
commit;
