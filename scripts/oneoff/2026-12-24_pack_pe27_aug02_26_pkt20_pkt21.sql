-- 24-12-2026 (owner): PE27/AUG02-26 sheet (17-12-26, batch PE27/P00281, 31 pcs, 86.190 ct), pieces already in the app.
--  · PKT-20: 20 REJECT blocks, 66.260 ct, in BOX-3 "Rejection box"
--  · new "OK box" (as BOX-3: any type, no auto-fill) with PKT-21: 6 OK blocks, 9.090 ct
--  · the 2 OK seeds S3414, S3415 (3.190 ct) stay in stock: seeds have no box_id, they are only named in PKT-21's note
--  · CH_424 -> consumed: it was cut into these blocks (weight kept, as on CH_419-421)
-- Blocks stay 'available'. The 3 scrapped blocks, PKT-17/18/19, batches, cycles, laser / polish jobs untouched. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  bx uuid := 'a4b07e4e-bcb3-45e9-b5f0-6b55b72ef2d3'; okb uuid := '716a367c-f125-4178-bdfa-7c5556f2d787'; p20 uuid := '781c9f80-466c-48f3-9846-99aee7c6199a'; p21 uuid := 'cb443c25-3acb-40ef-b7a2-5bd59f095bd4';
  c20 text[] := array['B3835','B3836','B3837','B3838','B3839','B3840','B3841','B3842','B3843','B3844','B3845','B3846','B3847','B3848','B3849','B3850','B3851','B3852','B3855','B3856'];
  c21 text[] := array['B3829','B3830','B3831','B3832','B3833','B3834'];
  i20 jsonb; i21 jsonb; site uuid; r jsonb; ch uuid; n int;
  blk text; bxs text; cho text; sds text; bat text; cyc text; cel text; las text; pol text;
begin
  -- guards
  select site_id into site from storage_boxes where id = bx and box_no = 'BOX-3' and active;
  if site is null then raise exception 'BOX-3 not found'; end if;
  if exists (select 1 from storage_boxes where name = 'OK box') then raise exception 'an OK box already exists'; end if;
  select jsonb_agg(k.id order by array_position(c20, k.short_code)) into i20 from blocks k
   where k.short_code = any(c20) and k.block_no like 'PE27/P00281/%' and k.deleted_at is null and k.status = 'available' and k.box_id is null
     and not exists (select 1 from batch_cells bc where bc.block_id = k.id and bc.released_at is null and bc.deleted_at is null);
  if coalesce(jsonb_array_length(i20), 0) <> 20 or (select sum(weight) from blocks where i20 ? id::text) <> 66.260 then raise exception 'PKT-20: not 20 free blocks of 66.260 ct'; end if;
  select jsonb_agg(k.id order by array_position(c21, k.short_code)) into i21 from blocks k
   where k.short_code = any(c21) and k.block_no like 'PE27/P00281/%' and k.deleted_at is null and k.status = 'available' and k.box_id is null
     and not exists (select 1 from batch_cells bc where bc.block_id = k.id and bc.released_at is null and bc.deleted_at is null);
  if coalesce(jsonb_array_length(i21), 0) <> 6 or (select sum(weight) from blocks where i21 ? id::text) <> 9.090 then raise exception 'PKT-21: not 6 free blocks of 9.090 ct'; end if;
  select id into ch from chocolates where chocolate_no = 'CH_424' and status = 'available' and weight = 216.575 and deleted_at is null;
  if ch is null then raise exception 'CH_424 is not available at 216.575 ct'; end if;
  if exists (select 1 from laser_job_inputs i join laser_jobs j on j.id = i.job_id where i.piece_id = ch and j.status <> 'cancelled') then raise exception 'CH_424 is on a laser job'; end if;
  select md5(string_agg((case when i20 ? k.id::text or i21 ? k.id::text then to_jsonb(k) - 'box_id' - 'updated_at' - 'updated_by' - 'device_id' else to_jsonb(k) end)::text, '' order by k.id)) into blk from blocks k;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into bxs from storage_boxes x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into cho from chocolates x where x.id <> ch;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into sds from seeds x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into bat from batches x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into cyc from cycles x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into cel from batch_cells x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into las from laser_jobs x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into pol from polish_jobs x;

  -- PKT-20 in BOX-3
  r := box_create(jsonb_build_object('box_id', p20, 'purpose', 'packet', 'site_id', site, 'block_ids', i20, 'name', 'REJECT · PE27/AUG02-26 (20 pcs)',
         'note', 'REJECT 20 pcs (18 blocks + 2 full blocks B27-B28) · 66.260 ct · Sheet 17-12-26 (PE27/P00281)'), now());
  if r->>'box_no' <> 'PKT-20' then raise exception 'expected PKT-20, got %', r->>'box_no'; end if;
  perform box_edit(jsonb_build_object('box_id', p20, 'in_box_id', bx), now());
  -- OK box, same setup as BOX-3, and PKT-21 in it
  perform box_create(jsonb_build_object('box_id', okb, 'name', 'OK box', 'purpose', 'any', 'auto_fill', false, 'site_id', site), now());
  r := box_create(jsonb_build_object('box_id', p21, 'purpose', 'packet', 'site_id', site, 'block_ids', i21, 'name', 'OK · PE27/AUG02-26 (6 blocks)',
         'note', 'OK PE27/AUG02-26 (PE27/P00281, Sheet 17-12-26) · 6 blocks (B3829-B3834, 9.090 ct) + 2 companion seeds (S3414 PS269_25, S3415 PS269_26, 3.190 ct) = 12.280 ct total'), now());
  if r->>'box_no' <> 'PKT-21' then raise exception 'expected PKT-21, got %', r->>'box_no'; end if;
  perform box_edit(jsonb_build_object('box_id', p21, 'in_box_id', okb), now());
  -- CH_424: cut into these blocks
  update chocolates set status = 'consumed', box_id = null where id = ch;

  -- checks before commit
  if (select count(*) from blocks where box_id = p20 and status = 'available') <> 20 or (select sum(weight) from blocks where box_id = p20) <> 66.260 then raise exception 'PKT-20 contents differ'; end if;
  if (select count(*) from blocks where box_id = p21 and status = 'available') <> 6 or (select sum(weight) from blocks where box_id = p21) <> 9.090 then raise exception 'PKT-21 contents differ'; end if;
  if (select count(*) from storage_boxes where in_box_id = bx) <> 4 or (select count(*) from storage_boxes where in_box_id = okb) <> 1 then raise exception 'box contents differ'; end if;
  select count(*) into n from chocolates where id = ch and status = 'consumed' and box_id is null; if n <> 1 then raise exception 'CH_424 is not consumed'; end if;
  if (select md5(string_agg((case when i20 ? k.id::text or i21 ? k.id::text then to_jsonb(k) - 'box_id' - 'updated_at' - 'updated_by' - 'device_id' else to_jsonb(k) end)::text, '' order by k.id)) from blocks k) is distinct from blk then raise exception 'a block changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from storage_boxes x where x.id not in (p20, p21, okb)) is distinct from bxs then raise exception 'another box or packet changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from chocolates x where x.id <> ch) is distinct from cho then raise exception 'another chocolate changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from seeds x) is distinct from sds then raise exception 'a seed changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x) is distinct from bat then raise exception 'a batch changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x) is distinct from cyc then raise exception 'a cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x) is distinct from cel then raise exception 'a batch cell changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_jobs x) is distinct from las then raise exception 'a laser job changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from polish_jobs x) is distinct from pol then raise exception 'a polish job changed'; end if;
end $$;
commit;
