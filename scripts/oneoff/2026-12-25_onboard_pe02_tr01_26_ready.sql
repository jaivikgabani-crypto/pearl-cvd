-- 25-12-2026: PE02 TR01-26 (Test Run, 4 purchased seeds, 2 x 2) made ready for Cycle 1, as P1149 / P1152 / P1156:
-- batch status 'loaded', machine_id null, ident PE02 + 'TR01-26'. No cycle, PE02 stays prep_needed.
-- Recipe, moly and holder are blank on the sheet = null here. Weight is bulk only (11.500 ct on the batch); 10 mm is implied, so it is only the batch's seed size, not each piece's L x W.
-- Seeds: origin null (as bought seeds), lot 'Purchased'; no purchase_id (the purchase is not known). Pre-leak is in the notes only: no leak test is recorded.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6';
  pe02 uuid := '3a06afec-488f-4afa-b999-194f1530ee14';
  ht numeric[] := array[1.59,1.58, 1.58,1.63];
  bid uuid := gen_random_uuid(); bno text; sid uuid; sn bigint; i int := 0; r int; k int;
  bat text; cel text; cyc text; sds text; mst text; mac text; mnt text; chk text; las text; pol text;
begin
  -- guards
  if (select sum(x) from unnest(ht) x) <> 6.38 then raise exception 'sheet heights do not add up to 6.38'; end if;
  if (run_name_taken('TR01-26', pe02, site, null)).id is not null then raise exception 'PE02 TR01-26 already exists'; end if;
  if (select state::text from machine_state where machine_id = pe02) <> 'prep_needed' then raise exception 'PE02 is not prep_needed'; end if;
  bat := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x);
  cel := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x);
  cyc := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x);
  sds := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from seeds x);
  mst := (select md5(string_agg(to_jsonb(x)::text, '' order by x.machine_id)) from machine_state x);
  mac := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from machines x);
  mnt := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from machine_maintenance x);
  chk := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from checklist_runs x);
  las := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_jobs x);
  pol := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from polish_jobs x);

  bno := 'P' || next_number('batch_no');
  insert into batches(id, batch_no, machine_id, site_id, recipe_id, start_type, seed_size, holder_size, layout, notes, total_pieces, total_weight, loaded_at, status, ident_machine_id, ident_run, former_nos)
  values (bid, bno, null, site, null, 'batch', 10, null, '{"rows":[2,2],"size":10}'::jsonb,
          'CUTOVER_BACKLOG · Purchased/bought seeds (4 pcs, bulk 11.500 ct, no individual weights; ~10×10 mm implied from density). Sheet: Initial Hg 1.590, grid 2×2 sum 6.38 avg 1.5950 mm. Microscope checked: Gopal. Pre-leak by SP; back-sheet note 0.0030 -> 0.0070 in 19 min (diff 0.0040, ~0.00021 Torr/min). Recipe, moly, holder blank on sheet.',
          4, 11.500, now(), 'loaded', pe02, 'TR01-26', '[]'::jsonb);
  for r in 1..2 loop for k in 1..2 loop
    i := i + 1; sn := next_number('barcode_seed'); sid := gen_random_uuid();
    perform set_config('app.event_note', 'CUTOVER_BACKLOG 25-12-2026: purchased seed loaded into ' || bno || ' (PE02 TR01-26) cell ' || i, true);
    insert into seeds(id, seed_no, barcode, lot_no, site_id, height, status)
    values (sid, 'S' || sn, '1' || lpad(sn::text, 9, '0'), 'Purchased', site, ht[i], 'in_batch');
    insert into batch_cells(batch_id, cell_no, row, col, x_mm, y_mm, piece_type, seed_id, start_height, added_at_cycle)
    values (bid, i, r, k, (k - 1.5) * 10.5, (r - 1.5) * 10.5, 'seed', sid, ht[i], 1);
  end loop; end loop;
  perform set_config('app.event_note', '', true);

  -- checks before commit
  if (select count(*) from batches b where b.ident_machine_id = pe02 and b.ident_run = 'TR01-26' and b.status = 'loaded' and b.deleted_at is null) <> 1 then raise exception 'not exactly 1 PE02 TR01-26'; end if;
  if (select count(*) from batch_cells c join seeds s on s.id = c.seed_id where c.batch_id = bid and c.held_at_cycle is null and c.deleted_at is null and s.status = 'in_batch') <> 4 then raise exception 'not 4 active seeds'; end if;
  if (select sum(c.start_height) from batch_cells c where c.batch_id = bid) <> 6.38 or (select sum(s.height) from seeds s join batch_cells c on c.seed_id = s.id where c.batch_id = bid) <> 6.38 then raise exception 'height sum is not 6.38'; end if;
  if batch_weight_now(bid) is distinct from 11.500 then raise exception 'start weight reads %', batch_weight_now(bid); end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x where x.id <> bid) is distinct from bat then raise exception 'another batch changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x where x.batch_id <> bid) is distinct from cel then raise exception 'another batch cell changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x) is distinct from cyc then raise exception 'a cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from seeds x where x.id not in (select c.seed_id from batch_cells c where c.batch_id = bid)) is distinct from sds then raise exception 'another seed changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.machine_id)) from machine_state x) is distinct from mst then raise exception 'a machine state changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from machines x) is distinct from mac then raise exception 'a machine changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from machine_maintenance x) is distinct from mnt then raise exception 'a maintenance ticket changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from checklist_runs x) is distinct from chk then raise exception 'a checklist changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_jobs x) is distinct from las then raise exception 'a laser job changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from polish_jobs x) is distinct from pol then raise exception 'a polish job changed'; end if;
end $$;
commit;
