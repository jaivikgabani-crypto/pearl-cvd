-- 25-12-2026: PE08 DEC02-26 (7 pcs, 2-3-2 at 18 mm on 80 Ø) made ready for Cycle 1, as P1149 / P1152 / P1153:
-- batch status 'loaded', machine_id null, ident PE08 + 'DEC02-26'. No cycle, PE08's floor state untouched.
-- Recipe S-1: recipes is a plain table (no enum / check), so S-1 is added as its own row for all sites (NOT Seed Run). It has no note column: H2 500 sccm is in the batch notes.
-- Weight is bulk only (23.885 ct on the batch, as P1150 / P1151): no weight on the 7 pieces. No length / width per piece: only seed size 18 on the batch.
-- Pieces: origin 'slice', from_batch_id PE08/P00344 (user confirmed), no parent block. No PE08/P00344 row is changed.
-- Microscope / layout approval has no column on a batch (only on a cycle): kept in the notes.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  pe08 uuid := 'a332d33f-c21c-47f4-ae21-905769d6db02';
  p344 uuid := 'e0b8ed9a-d14c-4b12-988e-c9b781409561';
  ht  numeric[] := array[0.61,0.56, 0.66,0.49,0.59, 0.55,0.66];
  rws int[] := array[2,3,2];
  bid uuid := gen_random_uuid(); rid uuid := gen_random_uuid(); bno text; sid uuid; sn bigint; i int := 0; r int; k int;
  bat text; cel text; cyc text; sds text; blk text; box text; mst text; mac text; stg text; chk text; las text; pol text; rec text;
begin
  -- guards
  if (select sum(x) from unnest(ht) x) <> 4.12 then raise exception 'sheet heights do not add up to 4.12'; end if;
  if (run_name_taken('DEC02-26', pe08, site, null)).id is not null then raise exception 'PE08 DEC02-26 already exists'; end if;
  if exists (select 1 from recipes where lower(trim(name)) = 's-1') then raise exception 'recipe S-1 already exists'; end if;
  if (select state::text from machine_state where machine_id = pe08) <> 'available' then raise exception 'PE08 is not available'; end if;
  if exists (select 1 from cycles where machine_id = pe08 and status = 'running' and deleted_at is null) then raise exception 'PE08 running'; end if;
  bat := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x);
  cel := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x);
  cyc := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x);
  sds := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from seeds x);
  blk := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from blocks x);
  box := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from storage_boxes x);
  mst := (select md5(string_agg(to_jsonb(x)::text, '' order by x.machine_id)) from machine_state x);
  mac := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from machines x);
  stg := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycle_stages x where x.machine_id = pe08);
  chk := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from checklist_runs x where x.machine_id = pe08);
  las := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_jobs x);
  pol := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from polish_jobs x);
  rec := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from recipes x);

  -- the recipe and the batch
  insert into recipes(id, site_id, name, sort_order) values (rid, null, 'S-1', 5);
  bno := 'P' || next_number('batch_no');
  insert into batches(id, batch_no, machine_id, site_id, recipe_id, start_type, no_of_moly, moly_stacking_text, seed_size, holder_size, seed_make, layout, notes,
                      total_pieces, total_weight, loaded_at, status, ident_machine_id, ident_run, former_nos)
  values (bid, bno, null, site, rid, 'batch', 2, '5mm Flat 80Ø + 4.0/0.5 (35) 64Ø', 18, 80, 'MSV', jsonb_build_object('rows', to_jsonb(rws), 'size', 18),
          'CUTOVER_BACKLOG · Recipe: S-1 (H2 500 sccm.; distinct from Seed Run). Sliced from PE08/P00344 (NOV01-26) 7 pcs (user confirmed; note sheet implies ~18 mm vs P00344''s ~7–10 mm pieces). Front sheet height 0.58 mm (on Re growth Hg line); grid height sum 4.12, avg 0.5886 mm (L top-left read as 0.61). Defect map note: ''Inclusion + polishmark Crack Further Already'' on bottom-right cell of center 3-pc row; inclusion dots on both (L) pieces. · Microscope & layout approved by Sharad (sheet initial "SD.").',
          7, 23.885, now(), 'loaded', pe08, 'DEC02-26', '[]'::jsonb);

  -- 7 new pieces + cells: left to right, top to bottom, rows centred (18 mm piece + 0.5 mm gap, as rowSlots in src/lib/layout.ts)
  for r in 1..3 loop for k in 1..rws[r] loop
    i := i + 1; sn := next_number('barcode_seed'); sid := gen_random_uuid();
    perform set_config('app.event_note', 'CUTOVER_BACKLOG 25-12-2026: sliced from PE08/P00344 (NOV01-26), loaded into ' || bno || ' (PE08 DEC02-26) cell ' || i
      || case when i in (1, 2) then ' · inclusion dots' when i = 5 then ' · Inclusion + polishmark Crack Further Already' else '' end, true);
    insert into seeds(id, seed_no, barcode, lot_no, site_id, height, status, origin, from_batch_id)
    values (sid, 'S' || sn, '1' || lpad(sn::text, 9, '0'), 'PE08/NOV01-26', site, ht[i], 'in_batch', 'slice', p344);
    insert into batch_cells(batch_id, cell_no, row, col, x_mm, y_mm, piece_type, seed_id, start_height, added_at_cycle)
    values (bid, i, r, k, (k - 1 - (rws[r] - 1) / 2.0) * 18.5, (r - 2) * 18.5, 'seed', sid, ht[i], 1);
  end loop; end loop;
  perform set_config('app.event_note', '', true);

  -- checks before commit
  if (select count(*) from batches b where b.ident_machine_id = pe08 and b.ident_run = 'DEC02-26' and b.deleted_at is null) <> 1 then raise exception 'not exactly 1 PE08 DEC02-26'; end if;
  if (select count(*) from batch_cells c join seeds s on s.id = c.seed_id where c.batch_id = bid and c.held_at_cycle is null and c.deleted_at is null and s.status = 'in_batch' and s.from_batch_id = p344) <> 7 then raise exception 'not 7 active pieces'; end if;
  if (select sum(c.start_height) from batch_cells c where c.batch_id = bid) <> 4.12 or (select sum(s.height) from seeds s join batch_cells c on c.seed_id = s.id where c.batch_id = bid) <> 4.12 then raise exception 'height sum is not 4.12'; end if;
  if (select q.name from recipes q join batches b on b.recipe_id = q.id where b.id = bid) is distinct from 'S-1' then raise exception 'recipe is not S-1'; end if;
  if batch_weight_now(bid) is distinct from 23.885 then raise exception 'start weight reads %', batch_weight_now(bid); end if;
  if exists (select 1 from batch_cells c where c.batch_id = bid and sqrt(power(abs(c.x_mm) + 9, 2) + power(abs(c.y_mm) + 9, 2)) > 40) then raise exception 'a piece is over the 80 Ø edge'; end if;
  if exists (select 1 from batch_cells a join batch_cells b on b.batch_id = a.batch_id and b.cell_no > a.cell_no where a.batch_id = bid and abs(a.x_mm - b.x_mm) < 18 and abs(a.y_mm - b.y_mm) < 18) then raise exception 'pieces overlap'; end if;
  -- everything else exactly as before (covers PE08/P00344, P1152, P1153, P1155, PKT-17, BOX-3, BOX-4)
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x where x.id <> bid) is distinct from bat then raise exception 'another batch changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x where x.batch_id <> bid) is distinct from cel then raise exception 'another batch cell changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x) is distinct from cyc then raise exception 'a cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from seeds x where x.id not in (select c.seed_id from batch_cells c where c.batch_id = bid)) is distinct from sds then raise exception 'another seed changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from blocks x) is distinct from blk then raise exception 'a block changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from storage_boxes x) is distinct from box then raise exception 'a box changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.machine_id)) from machine_state x) is distinct from mst then raise exception 'a machine state changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from machines x) is distinct from mac then raise exception 'a machine changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycle_stages x where x.machine_id = pe08) is distinct from stg then raise exception 'a PE08 prep step changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from checklist_runs x where x.machine_id = pe08) is distinct from chk then raise exception 'a PE08 checklist changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_jobs x) is distinct from las then raise exception 'a laser job changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from polish_jobs x) is distinct from pol then raise exception 'a polish job changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from recipes x where x.id <> rid) is distinct from rec then raise exception 'another recipe changed'; end if;
end $$;
commit;
