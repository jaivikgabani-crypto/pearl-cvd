-- 23-12-2026: PE12 TR01-26 (Test Run, 4 pcs from PE23-Test Run-01-26) made ready for Cycle 1, as P1149 (PE22 DEC01-26):
-- batch status 'loaded', machine_id null, ident PE12 + 'TR01-26', 4 new lab seeds in a centred 2 x 2 on the 10 / 80 Ø grid. No cycle.
-- PE12 state (prep_needed), P1125, every other batch, running cycles and open laser / polish jobs untouched. Runs as Deenanath.
-- batch_cells has no note column: the cell 2 / cell 3 remarks are in the batch notes and in each seed's piece event.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  pe12 uuid := '8911cb85-ecb9-487b-ab4c-b0625c7a0715';
  p1125 uuid := 'f28d604a-128a-4ed6-b895-5e9f757b06f9';
  main_run uuid := '0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc';
  -- cells 1..4 left-to-right, top-to-bottom; centred 2 x 2 on the 8 x 8 grid (1-based)
  H  numeric[] := array[1.10, 1.36, 1.16, 1.23];
  CT numeric[] := array[2.671, 2.671, 2.671, 2.672];
  RW int[] := array[4, 4, 5, 5];
  CL int[] := array[4, 5, 4, 5];
  NT text[] := array[null, 'Crack + Inclusion Already', 'small dot', null];
  bid uuid := gen_random_uuid(); bno text; sid uuid; sn bigint; i int;
  pe12_before text; p1125_before text; others text; laser_before text; polish_before text;
begin
  -- ── guards ──
  if (select sum(x) from unnest(H) x) <> 4.85 or (select sum(x) from unnest(CT) x) <> 10.685 then raise exception 'sheet sums differ'; end if;
  if (run_name_taken('TR01-26', pe12, site, null)).id is not null then raise exception 'PE12 TR01-26 already exists'; end if;
  if (select state::text from machine_state where machine_id = pe12) <> 'prep_needed' then raise exception 'PE12 not prep_needed'; end if;
  if exists (select 1 from cycles where machine_id = pe12 and status = 'running' and deleted_at is null) then raise exception 'PE12 running'; end if;
  select to_jsonb(m)::text || (select to_jsonb(ms)::text from machine_state ms where ms.machine_id = pe12) into pe12_before from machines m where m.id = pe12;
  select to_jsonb(b)::text || coalesce((select string_agg(to_jsonb(c)::text, '' order by c.id) from batch_cells c where c.batch_id = b.id), '')
         || coalesce((select string_agg(to_jsonb(y)::text, '' order by y.id) from cycles y where y.batch_id = b.id), '') into p1125_before from batches b where b.id = p1125;
  select md5(string_agg(to_jsonb(b)::text, '' order by b.id)) into others from batches b;
  select md5(string_agg(to_jsonb(j)::text, '' order by j.id)) into laser_before from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null;
  select md5(string_agg(to_jsonb(p)::text, '' order by p.id)) into polish_before from polish_jobs p where p.status = 'issued' and p.deleted_at is null;

  -- ── the batch ──
  bno := 'P' || next_number('batch_no');
  insert into batches(id, batch_no, machine_id, site_id, recipe_id, start_type, no_of_moly, moly_stacking_text, seed_size, holder_size, seed_make, notes,
                      total_pieces, total_weight, loaded_at, status, ident_machine_id, ident_run, former_nos)
  values (bid, bno, null, site, main_run, 'batch', 2, '4mm Flat 80Ø & 4.0/0.5 (35) 64Ø', 10, 80, 'MSU',
          'CUTOVER_BACKLOG: PE12 Test Run C1 ready (from PE23-Test Run-01-26) | Recipe M-1 | Moly 4mm Flat 80Ø + 4.0/0.5 (35) 64Ø | H2-500 sccm | Microscope Sd | Cell 2: Crack + Inclusion Already; Cell 3: small dot.',
          4, 10.685, now(), 'loaded', pe12, 'TR01-26', '[]'::jsonb);
  others := md5(others || bid::text);   -- the new batch is the one expected change

  -- ── 4 new seeds + cells ──
  for i in 1..4 loop
    sn := next_number('barcode_seed'); sid := gen_random_uuid();
    perform set_config('app.event_note', 'CUTOVER 23-12-2026: PE23-Test Run-01-26 piece into ' || bno || ' (PE12 TR01-26) cell ' || i || coalesce(' · ' || NT[i], ''), true);
    insert into seeds(id, seed_no, barcode, lot_no, site_id, weight, height, status, origin)
    values (sid, 'S' || sn, '1' || lpad(sn::text, 9, '0'), 'PE23-Test Run-01-26', site, CT[i], H[i], 'in_batch', 'lab');
    insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, start_weight, start_height, added_at_cycle)
    values (bid, i, RW[i], CL[i], 'seed', sid, CT[i], H[i], 1);
  end loop;
  perform set_config('app.event_note', '', true);

  -- ── checks before commit ──
  if (select count(*) from batch_cells where batch_id = bid and held_at_cycle is null) <> 4 then raise exception 'not 4 cells'; end if;
  if (select sum(start_height) from batch_cells where batch_id = bid) <> 4.85 or (select sum(start_weight) from batch_cells where batch_id = bid) <> 10.685 then raise exception 'cell sums differ'; end if;
  if exists (select 1 from batch_cells bc where bc.batch_id = bid and sqrt(power((bc.col - 0.5) * 10 - 40, 2) + power((bc.row - 0.5) * 10 - 40, 2)) > 40) then raise exception 'cell outside the 80 Ø holder'; end if;
  if (select count(distinct (row, col)) from batch_cells where batch_id = bid) <> 4 then raise exception 'cells overlap'; end if;
  if exists (select 1 from cycles where batch_id = bid) then raise exception 'a cycle appeared'; end if;
  if (select to_jsonb(m)::text || (select to_jsonb(ms)::text from machine_state ms where ms.machine_id = pe12) from machines m where m.id = pe12) is distinct from pe12_before then raise exception 'PE12 changed'; end if;
  if (select to_jsonb(b)::text || coalesce((select string_agg(to_jsonb(c)::text, '' order by c.id) from batch_cells c where c.batch_id = b.id), '')
         || coalesce((select string_agg(to_jsonb(y)::text, '' order by y.id) from cycles y where y.batch_id = b.id), '') from batches b where b.id = p1125) is distinct from p1125_before then raise exception 'P1125 changed'; end if;
  if (select md5(md5(string_agg(to_jsonb(b)::text, '' order by b.id)) || bid::text) from batches b where b.id <> bid) is distinct from others then raise exception 'another batch changed'; end if;
  if (select md5(string_agg(to_jsonb(j)::text, '' order by j.id)) from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null) is distinct from laser_before then raise exception 'laser jobs changed'; end if;
  if (select md5(string_agg(to_jsonb(p)::text, '' order by p.id)) from polish_jobs p where p.status = 'issued' and p.deleted_at is null) is distinct from polish_before then raise exception 'polish jobs changed'; end if;
end $$;
commit;
