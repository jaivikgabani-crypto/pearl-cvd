-- One-off, 01-01-2027 (owner): two heights misread from the C4 sheet of PE02 AUG01-26 (P1089): B22335 (row 5) 2.74 -> 3.74, B22356 (row 26) 2.49 -> 3.49.
-- The average of the 33 active pcs becomes the sheet's 3.60 mm. The app reads it from batch_continuations.heights, so both places are corrected. Weights are not touched.
begin isolation level repeatable read;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  b uuid := 'b39f8167-1323-41d7-8424-aad5e45c4b52'; n int; q text; snap text; snap2 text;
  nt text := 'CUTOVER_BACKLOG: height misread from the C4 sheet, corrected (owner confirmed 01-01-2027)';
begin
  set local lock_timeout = '10s';
  q := format($q$select concat_ws('|', (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where block_no not in ('B22335','B22356')), (select md5(string_agg((to_jsonb(x)-'height'-'size_band_id'-'updated_at'-'updated_by'-'device_id')::text,'' order by id)) from blocks x where block_no in ('B22335','B22356')),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_continuations x where batch_id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x))$q$, b);
  execute q into snap;
  if exists (select 1 from cycles where batch_id=b and (status='running' or cycle_no>3)) then raise exception 'C4 has started'; end if;

  perform app_event('measured'), set_config('app.event_note',nt,true);
  update blocks k set height=v.new, size_band_id=coalesce(band_for_height(v.new),k.size_band_id)
    from (values ('B22335',5,2.74,3.74),('B22356',26,2.49,3.49)) v(no,cell,old,new), batch_cells c
   where k.block_no=v.no and k.height=v.old and c.block_id=k.id and c.batch_id=b and c.cell_no=v.cell and c.held_at_cycle is null;
  get diagnostics n = row_count; if n<>2 then raise exception 'blocks updated: %', n; end if;
  perform app_event(null), set_config('app.event_note','',true);
  update batch_continuations set heights=heights||'{"5":3.74,"26":3.49}'::jsonb where batch_id=b and after_cycle=3 and deleted_at is null and (heights->>'5')::numeric=2.74 and (heights->>'26')::numeric=2.49;
  get diagnostics n = row_count; if n<>1 then raise exception 'C4 prep updated: %', n; end if;

  if (select count(*)<>33 or round(avg(k.height),2)<>3.60 or sum(k.weight)<>136.78 or bool_or(k.height is distinct from (batch_now_heights(b)->>c.cell_no::text)::numeric) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=b and c.held_at_cycle is null) then raise exception 'CHECK heights'; end if;
  if (floor_batch_json(b)->>'weight_now')::numeric is distinct from 137.045 then raise exception 'CHECK weight'; end if;
  execute q into snap2; if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
end $$;
commit;
