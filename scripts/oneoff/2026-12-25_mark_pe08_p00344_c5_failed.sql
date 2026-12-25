-- 25-12-2026: PE08/P00344 (NOV01-26) short run of 25-12 02:00-08:43 IST ("Center Red") marked FAILED: completed -> cancelled (owner).
-- cycle_no 5 -> -1: UNIQUE (batch_id, cycle_no) counts cancelled rows, and floor_cycle_start_core numbers from completed cycles only, so with 5 kept
-- the next start fails (tried on live and rolled back: duplicate key). The app's own cancel (admin_fix) moves the number the same way. Not soft-deleted: the run stays in the history.
-- The next real run of P00344 is cycle 5. The "RESULT DUE" tail of the old note is taken off (no result is needed).
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  cid uuid := 'cd14ad5a-4187-4219-84bb-9946a2d844db'; p344 uuid := 'e0b8ed9a-d14c-4b12-988e-c9b781409561'; pe08 uuid := 'a332d33f-c21c-47f4-ae21-905769d6db02';
  c0 cycles; c1 cycles; bat text; cel text; cyc text; blk text; mst text; stg text; seg text; rdg text; hts text; nxt int;
begin
  select * into c0 from cycles where id = cid for update;
  if c0.id is null or c0.batch_id <> p344 or c0.cycle_no <> 5 or c0.status <> 'completed' or c0.output_weight is not null or c0.output_chocolate_id is not null then raise exception 'C5 is not as expected'; end if;
  if exists (select 1 from cycles where batch_id = p344 and (cycle_no > 5 or cycle_no < 0 or status = 'running')) then raise exception 'P00344 has another cycle'; end if;
  if (select state::text from machine_state where machine_id = pe08) <> 'available' then raise exception 'PE08 is not available'; end if;
  bat := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x);
  cel := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x);
  cyc := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x where x.id <> cid);
  blk := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from blocks x);
  mst := (select md5(string_agg(to_jsonb(x)::text, '' order by x.machine_id)) from machine_state x);
  stg := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycle_stages x);
  seg := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycle_segments x);
  rdg := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from readings x where x.cycle_id = cid);
  hts := (select md5(string_agg(to_jsonb(x)::text, '' order by x.cell_id)) from cycle_cell_heights x where x.cycle_id = cid);

  update cycles set status = 'cancelled', cycle_no = -1,
         end_remark = 'CUTOVER_BACKLOG · FAILED RUN (owner confirmed today''s short run failed — do not mark completed / no end result required). '
                      || replace(end_remark, ' · RESULT DUE: end weight and heights not entered yet.', '')
   where id = cid;

  select * into c1 from cycles where id = cid;
  if c1.status <> 'cancelled' or c1.end_remark not like 'CUTOVER_BACKLOG · FAILED RUN%Center Red%' or c1.end_remark like '%RESULT DUE%' then raise exception 'C5 not marked failed'; end if;
  if (to_jsonb(c1) - array['status','cycle_no','end_remark','updated_at','updated_by','device_id']) is distinct from (to_jsonb(c0) - array['status','cycle_no','end_remark','updated_at','updated_by','device_id']) then raise exception 'another field of the cycle changed'; end if;
  if (select count(*) from readings where cycle_id = cid) <> 3 or (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from readings x where x.cycle_id = cid) is distinct from rdg then raise exception 'readings changed'; end if;
  if (select cycle_id from cycle_stages where id = 'b42363f3-f5fd-48cd-8d30-f2d177c5de69') is distinct from cid then raise exception 'chamber load link lost'; end if;
  -- the number floor_cycle_start_core will use, and that it is free
  select greatest(coalesce(max(cycle_no), 0), count(*)) + 1 into nxt from cycles where batch_id = p344 and status = 'completed';
  if nxt <> 5 or exists (select 1 from cycles where batch_id = p344 and cycle_no = nxt) then raise exception 'next cycle no. % is not free', nxt; end if;
  if (select count(*) filter (where held_at_cycle is null) || '/' || count(*) filter (where held_at_cycle is not null) from batch_cells where batch_id = p344 and deleted_at is null) <> '52/17' then raise exception 'P00344 is not 52 / 17'; end if;
  if (select status from batches where batch_no = 'P1156') <> 'loaded' then raise exception 'P1156 is not loaded'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x) is distinct from bat then raise exception 'a batch changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x) is distinct from cel then raise exception 'a batch cell changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x where x.id <> cid) is distinct from cyc then raise exception 'another cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from blocks x) is distinct from blk then raise exception 'a block changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.machine_id)) from machine_state x) is distinct from mst then raise exception 'a machine state changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycle_stages x) is distinct from stg then raise exception 'a prep step changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycle_segments x) is distinct from seg then raise exception 'a segment changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.cell_id)) from cycle_cell_heights x where x.cycle_id = cid) is distinct from hts then raise exception 'start heights changed'; end if;
end $$;
commit;
