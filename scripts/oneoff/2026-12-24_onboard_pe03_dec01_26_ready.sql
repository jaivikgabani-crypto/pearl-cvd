-- 24-12-2026: PE03 DEC01-26 made ready for Cycle 1 (26 pcs, 4-6-6-6-4 on 10 / 80), as P1149 / P1152:
-- batch status 'loaded', machine_id null, ident PE03 + 'DEC01-26'. No cycle.
--  · cells 1-9   : held blocks B23380-B23388 (PE08/P00344 cells 55-63), released from PE08/P00344 (held_at_cycle kept, released_at / released_to set, as P1149)
--  · cells 10-24 : first 15 available blocks of PE03/P00134 (L.G. Exp-25) by short code = B1339-B1353
--  · cells 25-26 : 2 new lab seeds, lot 'mix lot'
-- PE03 / P1117 C7, PE08/P00344's 54 active cells and C4, P1111, P1112, open laser / polish jobs untouched. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site  uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  pe03  uuid := 'f9f4c0e1-f559-4f34-a21e-372fbd6df03d';
  p344  uuid := 'e0b8ed9a-d14c-4b12-988e-c9b781409561';
  main_run uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc';
  L  numeric[] := array[8.43,8.21,8.48,9.88, 8.70,9.61,9.62,8.01,8.58,8.20, 10.38,10.49,9.67,10.15,10.20,9.42, 8.53,8.64,8.20,11.83,7.94,9.37, 7.92,10.44,8.75,14.84];
  W  numeric[] := array[8.31,7.88,8.45,9.86, 8.65,9.16,9.51,7.88,8.52,8.14, 9.71,9.72,9.48,10.05,9.77,9.11, 8.44,8.53,8.03,8.36,7.92,9.24, 7.73,9.70,8.68,8.43];
  H  numeric[] := array[1.58,1.56,1.52,1.65, 1.38,1.36,1.33,1.38,1.37,1.56, 1.36,1.32,1.27,1.28,1.34,1.38, 1.52,1.18,1.27,1.29,1.38,1.35, 1.52,1.33,1.49,1.48];
  CT numeric[] := array[2.020,1.780,2.020,3.030, 1.880,2.200,2.300,1.600,1.870,1.950, 2.350,2.490,2.220,2.210,2.320,2.170, 2.070,1.630,1.470,1.930,1.610,2.220, 1.580,2.350,2.110,3.270];
  -- 4-6-6-6-4 on rows 2-6 of the 8 x 8 grid (1-based), left-to-right, top-to-bottom
  RW int[] := array[2,2,2,2, 3,3,3,3,3,3, 4,4,4,4,4,4, 5,5,5,5,5,5, 6,6,6,6];
  CL int[] := array[3,4,5,6, 2,3,4,5,6,7, 2,3,4,5,6,7, 2,3,4,5,6,7, 3,4,5,6];
  bid uuid := gen_random_uuid(); bno text; sid uuid; sn bigint; r record; i int; t_at timestamptz := now();
  pe03_before text; p344_before text; p1111_before text; p1112_before text; running_before text; laser_before text; polish_before text;
begin
  -- ── guards ──
  if (select sum(x) from unnest(H) x) <> 36.45 or (select sum(x) from unnest(CT) x) <> 54.650 then raise exception 'sheet sums differ'; end if;
  if (run_name_taken('DEC01-26', pe03, site, null)).id is not null then raise exception 'PE03 DEC01-26 already exists'; end if;
  if (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = p344 and bc.cell_no between 55 and 63
        and bc.held_at_cycle is not null and bc.released_at is null and k.status = 'in_batch' and k.short_code between 'B23380' and 'B23388') <> 9 then raise exception 'PE08/P00344 cells 55-63 not the 9 held blocks'; end if;
  if (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id join batches b on b.id = bc.batch_id
        where b.batch_no = 'PE03/P00134' and k.status = 'available') <> 26 then raise exception 'PE03/P00134 does not have 26 available blocks'; end if;
  if exists (select 1 from cycles where batch_id = p344 and status = 'running') then raise exception 'PE08/P00344 running'; end if;
  select to_jsonb(m)::text || (select to_jsonb(ms)::text from machine_state ms where ms.machine_id = pe03) into pe03_before from machines m where m.id = pe03;
  select to_jsonb(b)::text || (select string_agg(to_jsonb(c)::text, '' order by c.id) from batch_cells c where c.batch_id = b.id and not (c.cell_no between 55 and 63))
         || (select string_agg(to_jsonb(y)::text, '' order by y.id) from cycles y where y.batch_id = b.id) into p344_before from batches b where b.id = p344;
  select to_jsonb(b)::text || coalesce((select string_agg(to_jsonb(c)::text || to_jsonb(k)::text, '' order by c.id) from batch_cells c join blocks k on k.id = c.block_id where c.batch_id = b.id), '') into p1111_before from batches b where b.batch_no = 'P1111';
  select to_jsonb(b)::text || coalesce((select string_agg(to_jsonb(c)::text || to_jsonb(k)::text, '' order by c.id) from batch_cells c join blocks k on k.id = c.block_id where c.batch_id = b.id), '') into p1112_before from batches b where b.batch_no = 'P1112';
  select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) into running_before from cycles c where c.status = 'running' and c.deleted_at is null;
  select md5(string_agg(to_jsonb(j)::text, '' order by j.id)) into laser_before from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null;
  select md5(string_agg(to_jsonb(p)::text, '' order by p.id)) into polish_before from polish_jobs p where p.status = 'issued' and p.deleted_at is null;

  -- ── the batch ──
  bno := 'P' || next_number('batch_no');
  insert into batches(id, batch_no, machine_id, site_id, recipe_id, start_type, seed_size, holder_size, seed_make, notes,
                      total_pieces, total_weight, loaded_at, status, ident_machine_id, ident_run, former_nos)
  values (bid, bno, null, site, main_run, 'batch', 10, 80, 'MSU',
          'CUTOVER_BACKLOG: PE03 DEC01-26 C1 ready (26 pcs, bulk 54.305 ct / row sum 54.650 ct, avg 1.4019 mm, Microscope/Layout: Gopal) | Sources: 9 pcs PE08/NOV01-26 (B23380-B23388) + 15 pcs PE03/OLD-EXP-25 (PE03/P00134) + 2 pcs mix lot | Note: SR 11 & SR 23 Ct swapped (2.35 / 1.58) to match physical LxWxH.',
          26, 54.305, t_at, 'loaded', pe03, 'DEC01-26', '[]'::jsonb);

  -- ── cells 1-9: PE08/P00344 held blocks B23380-B23388 ──
  i := 0;
  for r in select bc.id cell_id, bc.cell_no, k.id block_id, k.short_code from batch_cells bc join blocks k on k.id = bc.block_id
            where bc.batch_id = p344 and bc.cell_no between 55 and 63 order by k.short_code loop
    i := i + 1;
    perform set_config('app.event_note', 'CUTOVER 24-12-2026: ' || r.short_code || ' (PE08/P00344 held cell ' || r.cell_no || ') into ' || bno || ' (PE03 DEC01-26) cell ' || i, true);
    update batch_cells set released_at = t_at, released_to = bno,
           hold_reason = hold_reason || ' · pulled into PE03 DEC01-26 (' || bno || ' cell ' || i || ')' where id = r.cell_id;
    update blocks set length = L[i], width = W[i], height = H[i], weight = CT[i] where id = r.block_id;
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_weight, start_length, start_width, start_height, added_at_cycle)
    values (bid, i, RW[i], CL[i], 'block', r.block_id, CT[i], L[i], W[i], H[i], 1);
  end loop;
  if i <> 9 then raise exception 'moved % PE08 blocks', i; end if;

  -- ── cells 10-24: first 15 available PE03/P00134 blocks by short code ──
  for r in select k.id block_id, k.short_code, bc.cell_no from batch_cells bc join blocks k on k.id = bc.block_id join batches b on b.id = bc.batch_id
            where b.batch_no = 'PE03/P00134' and k.status = 'available' and k.short_code not in ('B1357','B1362','B1366') order by k.short_code limit 15 loop
    i := i + 1;
    perform set_config('app.event_note', 'CUTOVER 24-12-2026: ' || r.short_code || ' (PE03/P00134 L.G. Exp-25 cell ' || r.cell_no || ') loaded into ' || bno || ' (PE03 DEC01-26) cell ' || i, true);
    update blocks set status = 'in_batch', length = L[i], width = W[i], height = H[i], weight = CT[i] where id = r.block_id;
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_weight, start_length, start_width, start_height, added_at_cycle)
    values (bid, i, RW[i], CL[i], 'block', r.block_id, CT[i], L[i], W[i], H[i], 1);
  end loop;
  if i <> 24 then raise exception 'cells after P00134: %', i; end if;

  -- ── cells 25-26: 2 new mix-lot seeds ──
  for i in 25..26 loop
    sn := next_number('barcode_seed'); sid := gen_random_uuid();
    perform set_config('app.event_note', 'CUTOVER 24-12-2026: mix lot piece into ' || bno || ' (PE03 DEC01-26) cell ' || i, true);
    insert into seeds(id, seed_no, barcode, lot_no, site_id, weight, length, width, height, status, origin)
    values (sid, 'S' || sn, '1' || lpad(sn::text, 9, '0'), 'mix lot', site, CT[i], L[i], W[i], H[i], 'in_batch', 'lab');
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, start_weight, start_length, start_width, start_height, added_at_cycle)
    values (bid, i, RW[i], CL[i], 'seed', sid, CT[i], L[i], W[i], H[i], 1);
  end loop;
  perform set_config('app.event_note', '', true);

  -- ── checks before commit ──
  if (select count(*) from batch_cells where batch_id = bid and held_at_cycle is null) <> 26 then raise exception 'not 26 cells'; end if;
  if (select sum(start_height) from batch_cells where batch_id = bid) <> 36.45 or (select sum(start_weight) from batch_cells where batch_id = bid) <> 54.650 then raise exception 'cell sums differ'; end if;
  if exists (select 1 from batch_cells bc where bc.batch_id = bid and sqrt(power((bc.col - 0.5) * 10 - 40, 2) + power((bc.row - 0.5) * 10 - 40, 2)) > 40) then raise exception 'cell outside the 80 Ø holder'; end if;
  if (select count(distinct (row, col)) from batch_cells where batch_id = bid) <> 26 then raise exception 'cells overlap'; end if;
  if exists (select 1 from cycles where batch_id = bid) then raise exception 'a cycle appeared'; end if;
  if (select count(*) from batch_cells where batch_id = p344 and held_at_cycle is null and deleted_at is null) <> 54
     or (select count(*) from batch_cells where batch_id = p344 and held_at_cycle is not null and released_at is null) <> 6 then raise exception 'PE08/P00344 not 54 + 6'; end if;
  if (select count(*) from batch_cells bc join blocks k on k.id = bc.block_id join batches b on b.id = bc.batch_id where b.batch_no = 'PE03/P00134' and k.status = 'available') <> 11 then raise exception 'P00134 not 11 left'; end if;
  if (select to_jsonb(m)::text || (select to_jsonb(ms)::text from machine_state ms where ms.machine_id = pe03) from machines m where m.id = pe03) is distinct from pe03_before then raise exception 'PE03 changed'; end if;
  if (select to_jsonb(b)::text || (select string_agg(to_jsonb(c)::text, '' order by c.id) from batch_cells c where c.batch_id = b.id and not (c.cell_no between 55 and 63))
         || (select string_agg(to_jsonb(y)::text, '' order by y.id) from cycles y where y.batch_id = b.id) from batches b where b.id = p344) is distinct from p344_before then raise exception 'PE08/P00344 changed'; end if;
  if (select to_jsonb(b)::text || coalesce((select string_agg(to_jsonb(c)::text || to_jsonb(k)::text, '' order by c.id) from batch_cells c join blocks k on k.id = c.block_id where c.batch_id = b.id), '') from batches b where b.batch_no = 'P1111') is distinct from p1111_before then raise exception 'P1111 changed'; end if;
  if (select to_jsonb(b)::text || coalesce((select string_agg(to_jsonb(c)::text || to_jsonb(k)::text, '' order by c.id) from batch_cells c join blocks k on k.id = c.block_id where c.batch_id = b.id), '') from batches b where b.batch_no = 'P1112') is distinct from p1112_before then raise exception 'P1112 changed'; end if;
  if (select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) from cycles c where c.status = 'running' and c.deleted_at is null) is distinct from running_before then raise exception 'a running cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(j)::text, '' order by j.id)) from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null) is distinct from laser_before then raise exception 'laser jobs changed'; end if;
  if (select md5(string_agg(to_jsonb(p)::text, '' order by p.id)) from polish_jobs p where p.status = 'issued' and p.deleted_at is null) is distinct from polish_before then raise exception 'polish jobs changed'; end if;
end $$;
commit;
