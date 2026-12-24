-- 24-12-2026 (owner): the 2 OK seeds S3414 (PS269_25) and S3415 (PS269_26), 3.190 ct, go in PKT-21 with its 6 blocks. PKT-21 only.
-- Needs 0163 (seeds.box_id). Seeds stay 'available'; nothing else changes. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare p21 uuid := 'cb443c25-3acb-40ef-b7a2-5bd59f095bd4'; c text[] := array['S3414','S3415']; n int; sds text; bxs text; blk text;
begin
  if (select count(*) from seeds where short_code = any(c) and status = 'available' and box_id is null and deleted_at is null) <> 2
     or (select sum(weight) from seeds where short_code = any(c)) <> 3.190 then raise exception 'the 2 seeds are not free at 3.190 ct'; end if;
  if (select count(*) from blocks where box_id = p21) <> 6 or not exists (select 1 from storage_boxes where id = p21 and box_no = 'PKT-21') then raise exception 'PKT-21 changed'; end if;
  select md5(string_agg((to_jsonb(x) - case when x.short_code = any(c) then array['box_id','updated_at','updated_by','device_id'] else array[]::text[] end)::text, '' order by x.id)) into sds from seeds x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into bxs from storage_boxes x where x.id <> p21;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into blk from blocks x;
  update seeds set box_id = p21 where short_code = any(c);
  get diagnostics n = row_count; if n <> 2 then raise exception 'moved % seeds', n; end if;
  update storage_boxes set name = 'OK · PE27/AUG02-26 (8 pcs: 6 blocks + 2 seeds)',
         note = 'OK PE27/AUG02-26 (PE27/P00281, Sheet 17-12-26) · 6 blocks (B3829-B3834, 9.090 ct) + 2 seeds (S3414 PS269_25, S3415 PS269_26, 3.190 ct) = 12.280 ct total' where id = p21;
  if (select count(*) from seeds where box_id is not null) <> 2 then raise exception 'other seeds are in a packet'; end if;
  if (select md5(string_agg((to_jsonb(x) - case when x.short_code = any(c) then array['box_id','updated_at','updated_by','device_id'] else array[]::text[] end)::text, '' order by x.id)) from seeds x) is distinct from sds then raise exception 'a seed changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from storage_boxes x where x.id <> p21) is distinct from bxs then raise exception 'another box changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from blocks x) is distinct from blk then raise exception 'a block changed'; end if;
end $$;
commit;
