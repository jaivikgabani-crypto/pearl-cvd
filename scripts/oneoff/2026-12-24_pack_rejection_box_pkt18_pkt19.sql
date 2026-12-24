-- 24-12-2026 (owner): reject pieces packed inside BOX-3 "Rejection box", as PKT-17: box_create (purpose 'packet') + box_edit in_box_id.
--  · PKT-18: 28 blocks, 35.120 ct (sheet lot PE14/P00035, which is not a batch: the blocks come from PE06/P00035, PE01/P00061, PE05/P00352)
--  · PKT-19: 4 blocks PE05/P00352/B42/3-B45/3, 23.040 ct; skipped (PKT-18 still made) if any of the 4 is not available and free
-- Blocks stay 'available' (scrapping would take them out of the packet); only blocks.box_id changes.
-- PKT-17, batches, cycles, laser / polish jobs untouched. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  bx uuid := 'a4b07e4e-bcb3-45e9-b5f0-6b55b72ef2d3'; pkt17 uuid := 'fcd75876-9c61-4129-b0e0-4962abd83b5d';
  p18 uuid := '8792edb6-a381-4391-80bc-32823e754912'; p19 uuid := '6521690a-2038-4c9a-811e-035ec80c4d1d';
  c18 text[] := array['B3755','B3758','B3764','B3687','B3690','B3693','B3696','B3699','B3702','B3705','B3708','B3711','B3714','B3717','B3720','B3723','B3726','B3729','B3732','B3735','B3738','B3741','B3744','B3750','B3753','B3756','B3759','B3765'];
  n19 text[] := array['PE05/P00352/B42/3','PE05/P00352/B43/3','PE05/P00352/B44/3','PE05/P00352/B45/3'];
  i18 jsonb; i19 jsonb; site uuid; r jsonb;
  blk_before text; pkt17_before text; bat text; cyc text; cel text; las text; pol text;
begin
  -- ── guards ──
  select site_id into site from storage_boxes where id = bx and box_no = 'BOX-3' and active;
  if site is null then raise exception 'BOX-3 not found'; end if;
  select jsonb_agg(k.id order by array_position(c18, k.short_code)) into i18 from blocks k
   where k.short_code = any(c18) and k.deleted_at is null and k.status = 'available' and k.box_id is null
     and not exists (select 1 from batch_cells bc where bc.block_id = k.id and bc.released_at is null and bc.deleted_at is null);
  if coalesce(jsonb_array_length(i18), 0) <> 28 or (select sum(weight) from blocks where i18 ? id::text) <> 35.120 then raise exception 'PKT-18: not 28 free blocks of 35.120 ct'; end if;
  select jsonb_agg(k.id order by k.block_no) into i19 from blocks k
   where k.block_no = any(n19) and k.deleted_at is null and k.status = 'available' and k.box_id is null
     and not exists (select 1 from batch_cells bc where bc.block_id = k.id and bc.released_at is null and bc.deleted_at is null);
  if coalesce(jsonb_array_length(i19), 0) <> 4 or (select sum(weight) from blocks where i19 ? id::text) <> 23.040 then i19 := '[]'::jsonb; end if;
  select md5(string_agg((case when i18 ? k.id::text or i19 ? k.id::text then to_jsonb(k) - 'box_id' - 'updated_at' - 'updated_by' - 'device_id' else to_jsonb(k) end)::text, '' order by k.id)) into blk_before from blocks k;
  select to_jsonb(s)::text into pkt17_before from storage_boxes s where s.id = pkt17;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into bat from batches x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into cyc from cycles x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into cel from batch_cells x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into las from laser_jobs x;
  select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) into pol from polish_jobs x;

  -- ── PKT-18 ──
  r := box_create(jsonb_build_object('box_id', p18, 'purpose', 'packet', 'site_id', site, 'block_ids', i18, 'name', 'REJECT · PE14/P00035 (28 pcs)',
         'note', 'REJECT 28 pcs · 35.120 ct · Sheet date 02-08-26 (Kodllin 16-12-26; PE06/P00035, PE01/P00061, PE05/P00352)'), now());
  if r->>'box_no' <> 'PKT-18' then raise exception 'expected PKT-18, got %', r->>'box_no'; end if;
  perform box_edit(jsonb_build_object('box_id', p18, 'in_box_id', bx), now());
  -- ── PKT-19 ──
  if jsonb_array_length(i19) = 4 then
    r := box_create(jsonb_build_object('box_id', p19, 'purpose', 'packet', 'site_id', site, 'block_ids', i19, 'name', 'REJECT · PE11/AUG01-26 (4 pcs)',
           'note', 'REJECT 4 pcs · 23.040 ct · Sheet date 29-09-26 · PE05/P00352/B42/3-B45/3'), now());
    if r->>'box_no' <> 'PKT-19' then raise exception 'expected PKT-19, got %', r->>'box_no'; end if;
    perform box_edit(jsonb_build_object('box_id', p19, 'in_box_id', bx), now());
  end if;

  -- ── checks before commit ──
  if (select count(*) from blocks where box_id = p18 and status = 'available') <> 28 or (select sum(weight) from blocks where box_id = p18) <> 35.120 then raise exception 'PKT-18 contents differ'; end if;
  if jsonb_array_length(i19) = 4 and ((select count(*) from blocks where box_id = p19 and status = 'available') <> 4 or (select sum(weight) from blocks where box_id = p19) <> 23.040) then raise exception 'PKT-19 contents differ'; end if;
  if (select count(*) from storage_boxes where in_box_id = bx) <> 2 + (jsonb_array_length(i19) / 4) then raise exception 'BOX-3 packets differ'; end if;
  if (select md5(string_agg((case when i18 ? k.id::text or i19 ? k.id::text then to_jsonb(k) - 'box_id' - 'updated_at' - 'updated_by' - 'device_id' else to_jsonb(k) end)::text, '' order by k.id)) from blocks k) is distinct from blk_before then raise exception 'a block changed'; end if;
  if (select to_jsonb(s)::text from storage_boxes s where s.id = pkt17) is distinct from pkt17_before then raise exception 'PKT-17 changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batches x) is distinct from bat then raise exception 'a batch changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x) is distinct from cyc then raise exception 'a cycle changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x) is distinct from cel then raise exception 'a batch cell changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_jobs x) is distinct from las then raise exception 'a laser job changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from polish_jobs x) is distinct from pol then raise exception 'a polish job changed'; end if;
end $$;
commit;
