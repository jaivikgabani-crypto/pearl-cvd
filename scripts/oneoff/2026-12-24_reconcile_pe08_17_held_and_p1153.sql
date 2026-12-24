-- 24-12-2026: PE08/P00344 (PE08 NOV01-26) = 52 active (B23326-B23377) + 17 held (B23378-B23394, 38.570 ct, avg 2.0053 mm);
-- P1153 (PE03 DEC01-26) keeps its 26 cells and values, cells 1-9 now carried by 9 new lab seeds (lot 'PE08/NOV01-26') instead of B23380-B23388.
--  · cells 55-63 (B23380-B23388): release to P1153 undone, back on hold (held_at_cycle 4, original reason)
--  · cells 53-54 (B23378-B23379): held after C4 -> held_at_cycle 5 (= last cycle + 1, as laser_receive_separate / polish_receive / batch_continue)
--  · the 17 verified Ct / L / W / H go on the blocks, plus one 'held' piece event each: the hold box and "Back to stock" read the height from that event
-- C4 (totals and final heights), P1153's batch row, PE03 / P1117 C7, all other batches, open laser / polish jobs untouched. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  p344  uuid := 'e0b8ed9a-d14c-4b12-988e-c9b781409561';
  p1153 uuid := '2e951e86-2035-4860-9916-b9d922069811';
  site  uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  -- SR 1-17 = B23380-B23394, B23378, B23379
  CD text[] := array['B23380','B23381','B23382','B23383','B23384','B23385','B23386','B23387','B23388','B23389','B23390','B23391','B23392','B23393','B23394','B23378','B23379'];
  CT numeric[] := array[1.72,1.93,2.48,1.51,2.02,1.20,2.61,2.57,2.26,2.69,1.89,2.88,2.78,2.33,2.98,2.41,2.31];
  L  numeric[] := array[7.89,8.26,8.56,8.72,8.25,7.39,9.21,9.19,9.07,9.67,8.37,9.46,9.20,8.75,9.69,9.13,8.60];
  W  numeric[] := array[7.78,7.92,7.90,8.52,8.09,7.07,9.12,8.72,8.86,8.98,8.35,8.94,9.04,8.62,9.32,8.73,8.58];
  H  numeric[] := array[1.77,1.82,2.10,1.81,1.72,1.69,2.25,2.25,2.04,2.16,1.77,2.30,2.23,2.01,2.25,1.95,1.97];
  r record; sid uuid; sn bigint; i int; n int := 0; t_at timestamptz := now(); c4_start timestamptz;
  p1153_before text; cells_before text; act_before text; others text; cyc_before text; hts_before text; ms_before text; laser_before text; polish_before text;
begin
  -- ── guards ──
  if (select sum(x) from unnest(CT) x) <> 38.570 or (select sum(x) from unnest(H) x) <> 34.09 then raise exception 'sheet sums differ'; end if;
  perform 1 from batches where id in (p344, p1153) order by id for update;
  if (select status from batches where id = p1153) <> 'loaded' or exists (select 1 from cycles where batch_id = p1153) then raise exception 'P1153 not loaded with 0 cycles'; end if;
  if exists (select 1 from cycles where batch_id = p344 and status = 'running') or (select max(cycle_no) from cycles where batch_id = p344 and deleted_at is null) <> 4 then raise exception 'PE08/P00344 is not waiting after C4'; end if;
  if (select count(*) from batch_cells x join blocks k on k.id = x.block_id join batch_cells o on o.block_id = k.id and o.batch_id = p344
       where x.batch_id = p1153 and x.cell_no between 1 and 9 and o.cell_no = x.cell_no + 54 and o.held_at_cycle = 4 and o.released_to = 'P1153'
         and k.short_code = 'B' || (23379 + x.cell_no) and k.status = 'in_batch') <> 9 then raise exception 'P1153 cells 1-9 are not B23380-B23388'; end if;
  if (select count(*) from batch_cells where batch_id = p344 and held_at_cycle is null and deleted_at is null) <> 54
     or (select count(*) from batch_cells where batch_id = p344 and held_at_cycle = 4 and released_at is null) <> 6 then raise exception 'PE08/P00344 not 54 + 6'; end if;
  if exists (select 1 from laser_jobs where batch_id in (p344, p1153) and deleted_at is null and status in ('issued','partly_received'))
     or exists (select 1 from polish_jobs where batch_id in (p344, p1153) and deleted_at is null and status = 'issued') then raise exception 'an open laser / polish job uses these batches'; end if;
  select start_at into c4_start from cycles where batch_id = p344 and cycle_no = 4 and deleted_at is null;
  select to_jsonb(b)::text into p1153_before from batches b where b.id = p1153;
  -- P1153 cells: everything except which piece carries cells 1-9
  select string_agg((case when cell_no <= 9 then to_jsonb(c) - 'piece_type' - 'block_id' - 'seed_id' - 'updated_at' - 'updated_by' - 'device_id' else to_jsonb(c) end)::text, '' order by cell_no) into cells_before from batch_cells c where c.batch_id = p1153;
  select string_agg(to_jsonb(c)::text || to_jsonb(k)::text, '' order by c.cell_no) into act_before from batch_cells c join blocks k on k.id = c.block_id where c.batch_id = p344 and c.cell_no <= 52;
  select md5(string_agg(to_jsonb(b)::text, '' order by b.id)) into others from batches b where b.id <> p344;
  select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) into cyc_before from cycles c;
  select md5(string_agg(to_jsonb(h2)::text, '' order by h2.cell_id, h2.cycle_id)) into hts_before from cycle_cell_heights h2 join cycles c on c.id = h2.cycle_id where c.batch_id = p344;
  select md5(string_agg(to_jsonb(m)::text, '' order by m.machine_id)) into ms_before from machine_state m;
  select md5(string_agg(to_jsonb(j)::text, '' order by j.id)) into laser_before from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null;
  select md5(string_agg(to_jsonb(p)::text, '' order by p.id)) into polish_before from polish_jobs p where p.status = 'issued' and p.deleted_at is null;

  -- ── 1. P1153 cells 1-9: 9 new seeds with the same L / W / H / Ct ──
  for r in select * from batch_cells where batch_id = p1153 and cell_no between 1 and 9 order by cell_no loop
    sn := next_number('barcode_seed'); sid := gen_random_uuid();
    perform set_config('app.event_note', 'CUTOVER 24-12-2026: PE08/NOV01-26 piece in P1153 (PE03 DEC01-26) cell ' || r.cell_no || ' (replaces B' || (23379 + r.cell_no) || ', which is on hold in PE08/P00344)', true);
    insert into seeds(id, seed_no, barcode, lot_no, site_id, weight, length, width, height, status, origin)
    values (sid, 'S' || sn, '1' || lpad(sn::text, 9, '0'), 'PE08/NOV01-26', site, r.start_weight, r.start_length, r.start_width, r.start_height, 'in_batch', 'lab');
    update batch_cells set piece_type = 'seed', seed_id = sid, block_id = null where id = r.id;
  end loop;

  -- ── 2. PE08/P00344: 55-63 back on hold, 53-54 on hold after C4 ──
  update batch_cells set released_at = null, released_to = null, held_at_cycle = 4, hold_reason = '15 Pc Hold (21-12 C4 Main Sheet) - CUTOVER_BACKLOG'
   where batch_id = p344 and cell_no between 55 and 63;
  update batch_cells set held_at_cycle = 5, hold_reason = '2 Pc Hold after C4 (24-12) - CUTOVER_BACKLOG' where batch_id = p344 and cell_no in (53, 54);
  update batches set total_pieces = (select count(*) from batch_cells where batch_id = p344 and held_at_cycle is null) where id = p344;

  -- ── 3. the 17 verified values ──
  for i in 1..17 loop
    select k.id block_id, k.block_no, bc.id cell_id, bc.held_at_cycle into strict r from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = p344 and k.short_code = CD[i] and bc.held_at_cycle is not null;
    perform set_config('app.event_note', 'CUTOVER 24-12-2026: PE08 NOV01-26 held piece SR ' || i || ' of 17, verified Ct / L / W / H', true);
    update blocks set weight = CT[i], length = L[i], width = W[i], height = H[i], status = 'in_batch' where id = r.block_id;
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, weight, length, width, height, batch_id, site_id, note, person_id, ref_table, ref_id)
    values ('block', r.block_id, r.block_no, 'held', case when r.held_at_cycle = 4 then c4_start else t_at end, CT[i], L[i], W[i], H[i], p344, site,
            'CUTOVER 24-12-2026: held, SR ' || i || ' of 17 (values verified 24-12-2026)', current_person_id(), 'batch_cells', r.cell_id);
    n := n + 1;
  end loop;
  perform set_config('app.event_note', '', true);

  -- ── checks before commit ──
  if (select string_agg(k.short_code, ',' order by k.short_code) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = p344 and bc.held_at_cycle is null)
     is distinct from (select string_agg('B' || g, ',' order by g) from generate_series(23326, 23377) g) then raise exception 'active cells are not B23326-B23377'; end if;
  if (select string_agg(k.short_code, ',' order by k.short_code) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = p344 and bc.held_at_cycle is not null and bc.released_at is null and k.status = 'in_batch')
     is distinct from (select string_agg('B' || g, ',' order by g) from generate_series(23378, 23394) g) then raise exception 'held cells are not B23378-B23394'; end if;
  if (select sum(k.weight) || '/' || sum(k.height) || '/' || sum(cell_latest_height(bc.id)) from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = p344 and bc.held_at_cycle is not null)::text
     is distinct from (select sum(k.weight) || '/' || sum(k.height) || '/' || sum(k.height) from blocks k where k.short_code = any(CD))
     or (select sum(weight) from blocks where short_code = any(CD)) <> 38.570 or (select sum(height) from blocks where short_code = any(CD)) <> 34.09 then raise exception 'held sums differ'; end if;
  if (select total_pieces from batches where id = p344) <> 52 then raise exception 'total_pieces not 52'; end if;
  if (select to_jsonb(b)::text from batches b where b.id = p1153) is distinct from p1153_before then raise exception 'P1153 batch row changed'; end if;
  if (select string_agg((case when cell_no <= 9 then to_jsonb(c) - 'piece_type' - 'block_id' - 'seed_id' - 'updated_at' - 'updated_by' - 'device_id' else to_jsonb(c) end)::text, '' order by cell_no) from batch_cells c where c.batch_id = p1153) is distinct from cells_before then raise exception 'P1153 cells changed'; end if;
  if (select count(*) from batch_cells c join seeds s on s.id = c.seed_id where c.batch_id = p1153 and c.cell_no <= 9 and s.lot_no = 'PE08/NOV01-26' and s.status = 'in_batch'
        and (s.weight, s.length, s.width, s.height) = (c.start_weight, c.start_length, c.start_width, c.start_height)) <> 9 then raise exception 'P1153 seeds 1-9 differ from their cells'; end if;
  if (select sum(start_height) || '/' || sum(start_weight) || '/' || count(*) from batch_cells where batch_id = p1153)::text is distinct from (select '36.45/' || sum(start_weight) || '/26' from batch_cells where batch_id = p1153)
     or (select sum(start_weight) from batch_cells where batch_id = p1153) <> 54.650 then raise exception 'P1153 sums differ'; end if;
  if (select string_agg(to_jsonb(c)::text || to_jsonb(k)::text, '' order by c.cell_no) from batch_cells c join blocks k on k.id = c.block_id where c.batch_id = p344 and c.cell_no <= 52) is distinct from act_before then raise exception 'an active cell changed'; end if;
  if (select md5(string_agg(to_jsonb(b)::text, '' order by b.id)) from batches b where b.id <> p344) is distinct from others then raise exception 'another batch changed'; end if;
  if (select md5(string_agg(to_jsonb(c)::text, '' order by c.id)) from cycles c) is distinct from cyc_before then raise exception 'a cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(h2)::text, '' order by h2.cell_id, h2.cycle_id)) from cycle_cell_heights h2 join cycles c on c.id = h2.cycle_id where c.batch_id = p344) is distinct from hts_before then raise exception 'cycle heights changed'; end if;
  if (select md5(string_agg(to_jsonb(m)::text, '' order by m.machine_id)) from machine_state m) is distinct from ms_before then raise exception 'a machine state changed'; end if;
  if (select md5(string_agg(to_jsonb(j)::text, '' order by j.id)) from laser_jobs j where j.status in ('issued','partly_received') and j.deleted_at is null) is distinct from laser_before then raise exception 'laser jobs changed'; end if;
  if (select md5(string_agg(to_jsonb(p)::text, '' order by p.id)) from polish_jobs p where p.status = 'issued' and p.deleted_at is null) is distinct from polish_before then raise exception 'polish jobs changed'; end if;
end $$;
commit;
