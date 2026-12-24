-- 24-12-2026 (owner): the 3 SCRAP / BROKEN blocks of PE27/P00281 (B3853 2.84, B3854 2.21, B3857 2.60 ct) go into PKT-20 with its 20 REJECT blocks, so all 23 print together.
-- A scrapped block falls out of a packet (block_leave_box), so they become 'available'. 'SCRAP / BROKEN' stays on each block (scrap_reason, shown on its page) and in its history.
-- PKT-17/18/19/21, CH_424, batches, cycles, laser / polish jobs untouched. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  bx uuid := 'a4b07e4e-bcb3-45e9-b5f0-6b55b72ef2d3'; p20 uuid := '781c9f80-466c-48f3-9846-99aee7c6199a'; ids uuid[]; n int;
  blk text; bxs text; cho text; sds text; bat text; cyc text; cel text; las text; pol text;
begin
  -- guards
  perform 1 from storage_boxes where id = p20 and box_no = 'PKT-20' and in_box_id = bx and active for update;
  if not found then raise exception 'PKT-20 is not in BOX-3'; end if;
  if (select count(*) from blocks where box_id = p20 and status = 'available' and deleted_at is null) <> 20 or (select sum(weight) from blocks where box_id = p20) <> 66.260 then raise exception 'PKT-20 is not 20 blocks of 66.260 ct'; end if;
  select array_agg(k.id) into ids from blocks k join (values ('B3853', 'PE27/P00281/B25', 2.84), ('B3854', 'PE27/P00281/B26', 2.21), ('B3857', 'PE27/P00281/B26/1', 2.60)) v(c, no, w)
      on k.short_code = v.c and k.block_no = v.no and k.weight = v.w
   where k.status = 'scrapped' and k.box_id is null and k.deleted_at is null;
  if coalesce(cardinality(ids), 0) <> 3 then raise exception 'not the 3 scrapped blocks'; end if;
  select md5(string_agg((case when k.id = any(ids) then to_jsonb(k) - 'box_id' - 'status' - 'scrap_reason' - 'updated_at' - 'updated_by' - 'device_id' else to_jsonb(k) end)::text, '' order by k.id)) into blk from blocks k;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into bxs from storage_boxes x where x.id <> p20;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into cho from chocolates x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into sds from seeds x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into bat from batches x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into cyc from cycles x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into cel from batch_cells x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into las from laser_jobs x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into pol from polish_jobs x;

  perform set_config('app.event_note', 'SCRAP / BROKEN: kept in PKT-20 with the REJECT pieces for labels (was scrapped 18-12-2026)', true);
  update blocks set status = 'available', box_id = p20, scrap_reason = 'SCRAP / BROKEN' where id = any(ids);
  perform set_config('app.event_note', '', true);
  update storage_boxes set name = 'REJECT + SCRAP · PE27/AUG02-26 (23 pcs)',
         note = '20 REJECT (66.260 ct) + 3 SCRAP/BROKEN (B3853, B3854, B3857, 7.650 ct) = 23 pcs · 73.910 ct · Sheet 17-12-26 (PE27/P00281)' where id = p20;

  -- checks before commit
  if (select count(*) from blocks where box_id = p20 and status = 'available') <> 23 or (select sum(weight) from blocks where box_id = p20) <> 73.910 then raise exception 'PKT-20 contents differ'; end if;
  select count(*) into n from piece_events where piece_id = any(ids) and event_type = 'unscrapped' and note like 'SCRAP / BROKEN%'; if n <> 3 then raise exception 'history: % of 3 lines', n; end if;
  if (select md5(string_agg((case when k.id = any(ids) then to_jsonb(k) - 'box_id' - 'status' - 'scrap_reason' - 'updated_at' - 'updated_by' - 'device_id' else to_jsonb(k) end)::text, '' order by k.id)) from blocks k) is distinct from blk then raise exception 'a block changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from storage_boxes x where x.id <> p20) is distinct from bxs then raise exception 'another box or packet changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from chocolates x) is distinct from cho then raise exception 'a chocolate changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from seeds x) is distinct from sds then raise exception 'a seed changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x) is distinct from bat then raise exception 'a batch changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x) is distinct from cyc then raise exception 'a cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x) is distinct from cel then raise exception 'a batch cell changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_jobs x) is distinct from las then raise exception 'a laser job changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from polish_jobs x) is distinct from pol then raise exception 'a polish job changed'; end if;
end $$;
commit;
