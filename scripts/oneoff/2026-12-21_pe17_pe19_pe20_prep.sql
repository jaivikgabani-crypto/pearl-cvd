-- Cutover prep (owner 21-12-2026): PE17, PE19 and PE20 get a batch WAITING on the floor, ready to Start / Continue today.
-- No cycle is started here. One transaction; every row changed is copied to schema stock_archive_20261221 first.
--  (1) PE17 OCT01-26  P1038: PJ/0014 + its handover closed (back in the Lab, 102.465 ct, avg H 2.30), 30 cells laid out 4-5-6-6-5-4
--      with the polished heights, moly text; a continuation (after cycle 1, 102.465 ct, heights) = ready for Cycle 2 on PE17.
--  (2) PE19 DEC02-26  new batch: PE08/P00349 named PE08 / NOV02-26; orphan blocks B22284-B22295 (deleted duplicate P1086) retired;
--      C559 sliced (25 slices; 16 made here as seeds, 9 at polish = later Polish cutover); new batch of the 16 seeds, grid 3-5-5-3.
--  (3) PE20 PE09/JUN01-26  PE20/P00304: named PE09 / JUN01-26 (and PE09/P00206), seed make MSV, cycle 3 output = separate pieces
--      (C467 used), 31 blocks in batch, cells 4-5-6-6-5-5 with heights, moly text, reopened as growing (waiting);
--      a continuation (after cycle 3, 119.250 ct, heights) = ready for Cycle 4 on PE20.
-- Run as the owner (Jaivik Gabani); the polish return is signed as Satyaban (the polisher).
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b', true);

-- ids
create temp table _k(k text primary key, v uuid) on commit drop;
insert into _k values
 ('p1038', '9e3fa06c-877a-4812-b537-8fbd1f3006bd'), ('p349', '23719d94-e2cf-4dc5-acd5-651dd282eff2'), ('p1086', '6bc8085f-c7df-484a-a770-08698be5c1ec'),
 ('p304', 'fc40b532-b299-45c6-87a4-e9a037f5889b'), ('p206', 'ae2bd0c2-76a8-492a-8740-8cc2e9126756'),
 ('pj14', (select id from polish_jobs where job_no = 'PJ/0014')), ('satyaban', '08c5d5b9-4673-42b2-b1b7-e78ce70f927f'),
 ('owner', '024f2e2f-fbb1-487a-b4f9-0e1b2b1e837b'), ('pe08', (select id from machines where code = 'PE08')),
 ('pe09', (select id from machines where code = 'PE09')), ('pe19', (select id from machines where code = 'PE19')),
 ('c559', (select id from chocolates where short_code = 'C559')), ('c467', (select id from chocolates where short_code = 'C467')),
 ('p1002', (select id from batches where batch_no = 'P1002')), ('new19', gen_random_uuid());
create or replace function pg_temp.k(x text) returns uuid language sql as $$ select v from _k where k = x $$;

-- guards: nothing has moved since the read-only check
do $$ begin
  if (select status from polish_jobs where id = pg_temp.k('pj14')) <> 'issued' then raise exception 'PJ/0014 is not issued any more'; end if;
  if exists (select 1 from cycles where batch_id in (pg_temp.k('p1038'), pg_temp.k('p304')) and status = 'running') then raise exception 'a batch is already running'; end if;
  if (select status from chocolates where id = pg_temp.k('c559')) <> 'available' then raise exception 'C559 is not available'; end if;
  if (select status from chocolates where id = pg_temp.k('c467')) <> 'available' then raise exception 'C467 is not available'; end if;
  if (select count(*) from batch_cells where batch_id = pg_temp.k('p1038') and deleted_at is null) <> 30 then raise exception 'P1038 is not 30 cells'; end if;
  if (select count(*) from batch_cells where batch_id = pg_temp.k('p304') and deleted_at is null) <> 31 then raise exception 'PE20/P00304 is not 31 cells'; end if;
  if exists (select 1 from batches where ident_machine_id = pg_temp.k('pe19') and ident_run = 'DEC02-26' and deleted_at is null) then raise exception 'PE19 DEC02-26 already exists'; end if;
end $$;

-- archive copies
create schema if not exists stock_archive_20261221;
create table if not exists stock_archive_20261221.batches as select * from batches with no data;
create table if not exists stock_archive_20261221.batch_cells as select * from batch_cells with no data;
create table if not exists stock_archive_20261221.blocks as select * from blocks with no data;
create table if not exists stock_archive_20261221.chocolates as select * from chocolates with no data;
create table if not exists stock_archive_20261221.cycles as select * from cycles with no data;
create table if not exists stock_archive_20261221.polish_jobs as select * from polish_jobs with no data;
create table if not exists stock_archive_20261221.handovers as select * from handovers with no data;
insert into stock_archive_20261221.batches select * from batches where id in (pg_temp.k('p1038'), pg_temp.k('p349'), pg_temp.k('p304'), pg_temp.k('p206'), pg_temp.k('p1002'));
insert into stock_archive_20261221.batch_cells select * from batch_cells where batch_id in (pg_temp.k('p1038'), pg_temp.k('p304'))
  or (batch_id = pg_temp.k('p1002') and block_id in (select block_id from batch_cells where batch_id = pg_temp.k('p304')));
insert into stock_archive_20261221.blocks select * from blocks where id in (select block_id from batch_cells where batch_id in (pg_temp.k('p1038'), pg_temp.k('p304'), pg_temp.k('p1086')));
insert into stock_archive_20261221.chocolates select * from chocolates where id in (pg_temp.k('c559'), pg_temp.k('c467'));
insert into stock_archive_20261221.cycles select * from cycles where batch_id = pg_temp.k('p304') and cycle_no = 3 and deleted_at is null;
insert into stock_archive_20261221.polish_jobs select * from polish_jobs where id = pg_temp.k('pj14');
insert into stock_archive_20261221.handovers select * from handovers where id = pg_temp.k('pj14');

-- grids: position n of a batch = row-by-row, top to bottom, left to right; each row centred in the holder grid
create temp table _g(b text, n int, r int, c int, h numeric) on commit drop;
create or replace function pg_temp.grid(p_b text, p_lens int[], p_g int, p_row0 int, p_h numeric[]) returns void language sql as $$
  insert into _g(b, n, r, c, h)
  select p_b, row_number() over (order by l.ord, s.k), p_row0 + l.ord::int - 1, (p_g - l.len) / 2 + s.k, null
    from unnest(p_lens) with ordinality l(len, ord) cross join lateral generate_series(1, l.len) s(k);
  update _g set h = p_h[n] where b = p_b;
$$;
select pg_temp.grid('p1038', array[4,5,6,6,5,4], 8, 2, array[2.39,2.34,2.35,2.35,2.30,2.24,2.26,2.25,2.34,2.29,2.24,2.26,2.28,2.25,2.26,
  2.32,2.28,2.16,2.26,2.27,2.33,2.33,2.29,2.32,2.28,2.34,2.38,2.34,2.38,2.38]);
select pg_temp.grid('p304', array[4,5,6,6,5,5], 8, 2, array[3.67,3.61,3.62,3.67,3.55,3.54,3.50,3.52,3.55,3.61,3.50,3.45,3.35,3.45,3.61,
  3.61,3.50,3.45,3.40,3.45,3.61,3.55,3.52,3.50,3.52,3.55,3.67,3.67,3.62,3.67,3.75]);
select pg_temp.grid('new19', array[3,5,5,3], 5, 1, null);
do $$ begin
  if (select count(*) from _g where b = 'p1038' and h > 0) <> 30 or (select count(*) from _g where b = 'p304' and h > 0) <> 31
     or (select count(*) from _g where b = 'new19') <> 16 then raise exception 'grid / height counts wrong'; end if;
end $$;

-- ===== (1) PE17 OCT01-26 · P1038 =====
-- the polisher had the pieces (issue handover accepted), then they came back to the Lab: 102.465 ct, avg H 2.30
update handovers set status = 'accepted', done_at = now(), done_by = pg_temp.k('satyaban'), received_weight = 102.465,
       received_note = 'CUTOVER_BACKLOG 21-12-2026: polished, returned to Lab · 30 pcs · 102.465 ct · avg H 2.30 mm'
 where id = pg_temp.k('pj14') and status = 'pending_receipt';
-- cells in the 4-5-6-6-5-4 layout (cell n = grid position n), 10 mm pieces on the 80 mm holder
update batches set seed_size = coalesce(seed_size, 10), holder_size = coalesce(holder_size, 80) where id = pg_temp.k('p1038');
update batch_cells set row = row + 1000 where batch_id = pg_temp.k('p1038');
update batch_cells bc set row = g.r, col = g.c from _g g where g.b = 'p1038' and g.n = bc.cell_no and bc.batch_id = pg_temp.k('p1038');
select set_config('app.returned_by', pg_temp.k('satyaban')::text, true);
select polish_receive(jsonb_build_object('job_id', pg_temp.k('pj14'),
  'rows', (select jsonb_agg(jsonb_build_object('cell_no', n, 'after', h) order by n) from _g where b = 'p1038')), now());
update polish_jobs set notes = concat_ws(' · ', notes, 'CUTOVER_BACKLOG 21-12-2026: returned to Lab 102.465 ct, avg H 2.30 mm') where id = pg_temp.k('pj14');
update batches set moly_stacking_text = '4mm Flat 75ø / 4mm 0.5(45) 64ø', total_weight = 102.465, total_pieces = 30,
       notes = concat_ws(' · ', notes, 'CUTOVER_BACKLOG 21-12-2026: back from polish PJ/0014, 102.465 ct, ready for Cycle 2 on PE17')
 where id = pg_temp.k('p1038');
insert into batch_continuations(id, batch_id, after_cycle, total_weight, heights, hold, photos, at, person_id)
select gen_random_uuid(), pg_temp.k('p1038'), 1, 102.465, jsonb_object_agg(n::text, h), '[]'::jsonb, '[]'::jsonb, now(), pg_temp.k('owner') from _g where b = 'p1038';

-- ===== (2) PE19 DEC02-26 · new batch from C559 (PE08/P00349) slices =====
update batches set ident_machine_id = pg_temp.k('pe08'), ident_run = 'NOV02-26' where id in (pg_temp.k('p349'));
-- orphans of the deleted duplicate P1086 (same 12 pieces as PE08/P00349): out of stock
select set_config('app.importing', 'on', true);
update blocks set status = 'scrapped', scrap_reason = 'CUTOVER_BACKLOG 21-12-2026: duplicate of PE08/P00349 (deleted batch P1086)', deleted_at = coalesce(deleted_at, now())
 where id in (select block_id from batch_cells where batch_id = pg_temp.k('p1086')) and block_no between 'B22284' and 'B22295' and status <> 'scrapped';
select set_config('app.importing', 'off', true);
-- C559 sliced: used up
select set_config('app.event_note', 'CUTOVER_BACKLOG 25 slices total from C559; 16 loaded for PE19 DEC02-26, 9 currently at polish to be reconciled in Polish cutover', true);
select app_event('sliced');
update chocolates set status = 'consumed', current_weight = 0, last_box_id = coalesce(box_id, last_box_id), box_id = null where id = pg_temp.k('c559');
-- the 16 slices as seeds (S<number>, like a laser slice), linked to PE08/P00349
create temp table _sl(n int, l numeric, w numeric, h numeric, ct numeric, id uuid default gen_random_uuid(), sn bigint) on commit drop;
insert into _sl(n, l, w, h, ct) values
 (1,16.60,16.51,0.75,4.120),(2,16.33,16.24,0.71,3.835),(3,16.82,16.57,0.75,4.135),(4,16.90,16.83,0.68,3.975),(5,17.09,16.81,0.60,3.420),
 (6,16.54,16.21,0.52,2.845),(7,16.42,16.13,0.69,3.650),(8,16.94,16.53,0.75,4.190),(9,16.87,16.62,0.73,4.020),(10,16.43,16.20,0.66,3.580),
 (11,16.59,16.38,0.62,3.440),(12,16.28,15.77,0.65,3.330),(13,16.45,16.35,0.73,3.985),(14,16.72,16.46,0.78,4.235),(15,16.51,16.41,0.78,4.240),
 (16,16.56,16.28,0.80,4.290);
do $$ declare r record; begin
  for r in select * from _sl order by n loop update _sl set sn = next_number('barcode_seed') where n = r.n; end loop;
  if (select sum(ct) from _sl) <> 61.290 then raise exception 'slice ct total is not 61.290'; end if;
end $$;
select set_config('app.event_note', 'Sliced from C559 (PE08 / NOV02-26) · CUTOVER_BACKLOG 21-12-2026', true);
insert into seeds(id, seed_no, barcode, lot_no, site_id, size_band_id, color_id, stress_id, weight, length, width, height, status, origin, from_batch_id)
select s.id, 'S' || s.sn, '1' || lpad(s.sn::text, 9, '0'), 'PE08/NOV02-26', (select site_id from batches where id = pg_temp.k('p349')),
       band_for_height(s.h), coalesce((select color_id from chocolates where id = pg_temp.k('c559')), (select id from colors where code = 'WHITE')),
       (select id from stress_types where code = 'T2'), s.ct, s.l, s.w, s.h, 'available', 'slice', pg_temp.k('p349')
  from _sl s order by s.n;
select app_event(null); select set_config('app.event_note', '', true);
-- the waiting batch for PE19: 16 seeds, 3-5-5-3 on a 5 × 5 grid (16 mm pieces, 80 mm holder)
insert into batches(id, batch_no, machine_id, site_id, start_type, seed_size, holder_size, notes, loaded_at, status, ident_machine_id, ident_run, total_pieces, total_weight)
values (pg_temp.k('new19'), 'P' || next_number('batch_no'), null, (select site_id from batches where id = pg_temp.k('p349')), 'batch', 16, 80,
        'CUTOVER_BACKLOG 21-12-2026: 16 slices of C559 (PE08 / NOV02-26, PE08/P00349) for PE19 DEC02-26 · 61.290 ct each / 61.37 ct weighed together · avg H 0.70 mm',
        now(), 'loaded', pg_temp.k('pe19'), 'DEC02-26', 16, 61.37);
insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, start_weight, start_length, start_width, start_height)
select pg_temp.k('new19'), g.n, g.r, g.c, 'seed', s.id, s.ct, s.l, s.w, s.h from _g g join _sl s on s.n = g.n where g.b = 'new19' order by g.n;
update seeds set status = 'in_batch' where id in (select id from _sl);

-- ===== (3) PE20 PE09/JUN01-26 · PE20/P00304 =====
update batches set ident_machine_id = pg_temp.k('pe09'), ident_run = 'JUN01-26' where id in (pg_temp.k('p206'), pg_temp.k('p304'));
-- 3 of its 31 blocks were also cells of the waiting mixed batch P1002 (never started): released from P1002
update batch_cells set released_at = now(), released_to = 'PE20/P00304 (CUTOVER_BACKLOG 21-12-2026)'
 where batch_id = pg_temp.k('p1002') and released_at is null and block_id in (select block_id from batch_cells where batch_id = pg_temp.k('p304'));
update batches set total_pieces = (select count(*) from batch_cells where batch_id = pg_temp.k('p1002') and released_at is null and held_at_cycle is null and deleted_at is null)
 where id = pg_temp.k('p1002');
-- cycle 3's chocolate C467 went through laser / polish (not in the app) and is now the 31 pieces
update cycles set output_type = 'pieces' where batch_id = pg_temp.k('p304') and cycle_no = 3 and status = 'completed' and deleted_at is null;
select set_config('app.event_note', 'CUTOVER_BACKLOG laser/polish between C3 and C4 · now the 31 pieces of PE20/P00304, 119.250 ct', true);
select app_event('separated');
update chocolates set status = 'consumed', current_weight = 0, last_box_id = coalesce(box_id, last_box_id), box_id = null where id = pg_temp.k('c467');
select app_event(null); select set_config('app.event_note', '', true);
update batch_cells set row = row + 1000 where batch_id = pg_temp.k('p304');
update batch_cells bc set row = g.r, col = g.c from _g g where g.b = 'p304' and g.n = bc.cell_no and bc.batch_id = pg_temp.k('p304');
select set_config('app.importing', 'on', true);
update blocks k set status = 'in_batch', height = g.h, size_band_id = coalesce(band_for_height(g.h), k.size_band_id), box_id = null
  from batch_cells bc join _g g on g.b = 'p304' and g.n = bc.cell_no
 where bc.batch_id = pg_temp.k('p304') and k.id = bc.block_id;
select set_config('app.importing', 'off', true);
-- reopened, waiting (machine cleared so the floor lists it; Start sets PE20 again)
update batches set status = 'growing', machine_id = null, seed_make = 'MSV', moly_stacking_text = '4mm Flat 80ø / 4*0.5(40) 64ø',
       total_pieces = 31, total_weight = 119.250,
       notes = concat_ws(' · ', notes, 'CUTOVER_BACKLOG 21-12-2026: laser/polish between C3 and C4 · 31 pcs 119.250 ct avg H 3.54 · ready for Cycle 4 on PE20')
 where id = pg_temp.k('p304');
insert into batch_continuations(id, batch_id, after_cycle, total_weight, heights, hold, photos, at, person_id)
select gen_random_uuid(), pg_temp.k('p304'), 3, 119.250, jsonb_object_agg(n::text, h), '[]'::jsonb, '[]'::jsonb, now(), pg_temp.k('owner') from _g where b = 'p304';

-- ===== checks =====
do $$ declare f jsonb := floor_snapshot(); begin
  if exists (select 1 from cycles where status = 'running' and batch_id in (pg_temp.k('p1038'), pg_temp.k('p304'), pg_temp.k('new19'))) then raise exception 'a cycle is running'; end if;
  if (select count(*) from jsonb_array_elements(f->'batches') x where (x->>'id')::uuid in (pg_temp.k('p1038'), pg_temp.k('p304'), pg_temp.k('new19'))) <> 3
    then raise exception 'not all 3 batches are on the floor list'; end if;
end $$;
commit;

-- verification (read only)
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true);
select x->>'batch_no' batch, batch_ident((x->>'id')::uuid) name, b.status, (select string_agg(code, ',') from machines where id = b.machine_id) machine,
       b.total_pieces pcs, batch_weight_now(b.id) ct_now, round((select avg(v::numeric) from jsonb_each_text(batch_now_heights(b.id)) t(k, v)), 2) avg_h,
       (select greatest(coalesce(max(cycle_no), 0), count(*)) + 1 from cycles where batch_id = b.id and status = 'completed') next_cycle,
       (select count(*) from cycles where batch_id = b.id and status = 'running') running, b.moly_stacking_text moly, b.seed_make
  from jsonb_array_elements(floor_snapshot()->'batches') x join batches b on b.id = (x->>'id')::uuid
 where b.id in ('9e3fa06c-877a-4812-b537-8fbd1f3006bd', 'fc40b532-b299-45c6-87a4-e9a037f5889b')
    or (b.ident_machine_id = (select id from machines where code = 'PE19') and b.ident_run = 'DEC02-26')
 order by 2;
