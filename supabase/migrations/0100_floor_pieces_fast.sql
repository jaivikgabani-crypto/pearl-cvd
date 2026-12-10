-- 0100 (owner 10-12-2026, "the app is unresponsive on every phone for days"): floor_pieces (the in-stock seed/block list that the
-- floor screens fetch every 3 minutes and after every save) called seed_origin_text() once per seed. That function cannot be inlined
-- (security definer + search_path), so each seed cost ~0.8 ms: 4,000 seeds = 3.1 s (18 ms without it), growing with stock every day.
-- Same output as 0076, with the origin text worked out in one pass (the rules of seed_origin(): slice, seed removed at the laser).
-- Read only.
create or replace function floor_pieces() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'seeds', coalesce((select jsonb_agg(jsonb_build_array(s.id, s.seed_no, s.barcode, s.weight, s.length, s.width, s.height,
                         case when s.origin = 'slice' then 'Sliced from block ' || coalesce(bl.block_no, '?') || coalesce(' · ' || bt.batch_no, '')
                                || coalesce(' (' || rc.name || ')', '')
                              when rec.found then 'Seed removed from block ' || coalesce(rec.block_no, '?') end))
                       from seeds s
                       left join blocks bl on bl.id = s.from_block_id
                       left join batches bt on bt.id = s.from_batch_id
                       left join recipes rc on rc.id = bt.recipe_id
                       left join lateral (
                         select true as found, (select ib.block_no from laser_job_outputs o2 join laser_job_inputs i on i.id = o2.input_id
                                                 join blocks ib on ib.id = i.piece_id
                                                 where o2.piece_type = 'seed' and o2.piece_id = s.id and o2.role = 'recovered_seed'
                                                 order by o2.id desc limit 1) as block_no
                         from laser_job_outputs o where o.piece_type = 'seed' and o.piece_id = s.id and o.role = 'recovered_seed' limit 1
                       ) rec on s.origin is distinct from 'slice'
                       where s.status = 'available' and s.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'blocks', coalesce((select jsonb_agg(jsonb_build_array(b.id, b.block_no, b.barcode, b.weight, b.length, b.width, b.height))
                        from blocks b where b.status = 'available' and b.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'finished', coalesce((select jsonb_agg(jsonb_build_array(b.id, b.block_no, b.barcode, b.weight, b.length, b.width, b.height))
                          from blocks b where b.status = 'finished' and b.site_id = any(array(select visible_site_ids()))), '[]'::jsonb))
$$;
