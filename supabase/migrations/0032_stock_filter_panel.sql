-- Owner 02-12-2026: Stock = one clean Filters panel (carat, length, width, height ranges, size, colour, status; moly type) instead of summaries.
create or replace function stock_filter_ok(w numeric, l numeric, wd numeric, h numeric, f jsonb) returns boolean language sql immutable as $$
  select (f->>'wmin' is null or w >= (f->>'wmin')::numeric) and (f->>'wmax' is null or w <= (f->>'wmax')::numeric)
     and (f->>'lmin' is null or l >= (f->>'lmin')::numeric) and (f->>'lmax' is null or l <= (f->>'lmax')::numeric)
     and (f->>'dmin' is null or wd >= (f->>'dmin')::numeric) and (f->>'dmax' is null or wd <= (f->>'dmax')::numeric)
     and (f->>'hmin' is null or h >= (f->>'hmin')::numeric) and (f->>'hmax' is null or h <= (f->>'hmax')::numeric) $$;
create or replace function stock_search_f_core(p_type text, p_q text, p_status text, p_band uuid, p_f jsonb, p_limit int, p_offset int)
returns jsonb language sql stable security definer set search_path = public as $$
  select case p_type
    when 'seed' then (select jsonb_build_object('total', (select count(*) from seeds s where s.site_id in (select visible_site_ids()) and (p_status = 'all' or s.status = p_status)
                        and (p_q = '' or s.seed_no ilike '%' || p_q || '%' or s.barcode = p_q) and stock_filter_ok(s.weight, s.length, s.width, s.height, p_f) and (p_f->>'color' is null or s.color_id = (p_f->>'color')::uuid) and (p_band is null or s.size_band_id = p_band)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', s.id, 'no', s.seed_no, 'barcode', s.barcode, 'status', s.status, 'weight', s.weight, 'length', s.length, 'width', s.width,
                 'height', s.height, 'band', sb.label, 'color', co.code, 'stress', st.code, 'lot', s.lot_no) r
          from seeds s left join size_bands sb on sb.id = s.size_band_id left join colors co on co.id = s.color_id left join stress_types st on st.id = s.stress_id
          where s.site_id in (select visible_site_ids()) and (p_status = 'all' or s.status = p_status)
            and (p_q = '' or s.seed_no ilike '%' || p_q || '%' or s.barcode = p_q) and stock_filter_ok(s.weight, s.length, s.width, s.height, p_f) and (p_f->>'color' is null or s.color_id = (p_f->>'color')::uuid) and (p_band is null or s.size_band_id = p_band)
          order by s.created_at desc, s.seed_no desc limit p_limit offset p_offset) x)
    when 'block' then (select jsonb_build_object('total', (select count(*) from blocks b where b.site_id in (select visible_site_ids()) and (p_status = 'all' or b.status = p_status)
                        and (p_q = '' or b.block_no ilike '%' || p_q || '%' or b.barcode = p_q) and stock_filter_ok(b.weight, b.length, b.width, b.height, p_f) and (p_f->>'color' is null or b.color_id = (p_f->>'color')::uuid) and (p_band is null or b.size_band_id = p_band)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', b.id, 'no', b.block_no, 'barcode', b.barcode, 'status', b.status, 'weight', b.weight, 'length', b.length, 'width', b.width,
                 'height', b.height, 'band', sb.label, 'color', co.code, 'stress', st.code, 'grow_count', b.grow_count, 'seed_separated', b.seed_separated) r
          from blocks b left join size_bands sb on sb.id = b.size_band_id left join colors co on co.id = b.color_id left join stress_types st on st.id = b.stress_id
          where b.site_id in (select visible_site_ids()) and (p_status = 'all' or b.status = p_status)
            and (p_q = '' or b.block_no ilike '%' || p_q || '%' or b.barcode = p_q) and stock_filter_ok(b.weight, b.length, b.width, b.height, p_f) and (p_f->>'color' is null or b.color_id = (p_f->>'color')::uuid) and (p_band is null or b.size_band_id = p_band)
          order by b.created_at desc, b.block_no desc limit p_limit offset p_offset) x)
    when 'chocolate' then (select jsonb_build_object('total', (select count(*) from chocolates c where c.site_id in (select visible_site_ids()) and (p_status = 'all' or c.status = p_status)
                        and (p_q = '' or c.chocolate_no ilike '%' || p_q || '%' or c.barcode = p_q) and stock_filter_ok(coalesce(c.current_weight, c.weight), c.length, c.width, c.height, p_f)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', c.id, 'no', c.chocolate_no, 'barcode', c.barcode, 'status', c.status, 'weight', coalesce(c.current_weight, c.weight),
                 'length', c.length, 'width', c.width, 'height', c.height, 'batch', bt.batch_no, 'pieces', c.total_pieces) r
          from chocolates c left join batches bt on bt.id = c.batch_id
          where c.site_id in (select visible_site_ids()) and (p_status = 'all' or c.status = p_status)
            and (p_q = '' or c.chocolate_no ilike '%' || p_q || '%' or c.barcode = p_q) and stock_filter_ok(coalesce(c.current_weight, c.weight), c.length, c.width, c.height, p_f)
          order by c.created_at desc limit p_limit offset p_offset) x)
    when 'moly' then (select jsonb_build_object('total', (select count(*) from molies m where m.site_id in (select visible_site_ids()) and (p_status = 'all' or m.status = p_status)
                        and (p_q = '' or m.moly_no ilike '%' || p_q || '%') and (p_f->>'moly_type' is null or m.moly_type_id = (p_f->>'moly_type')::uuid)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', m.id, 'no', m.moly_no, 'status', m.status, 'type', t.code) r
          from molies m left join moly_types t on t.id = m.moly_type_id
          where m.site_id in (select visible_site_ids()) and (p_status = 'all' or m.status = p_status) and (p_q = '' or m.moly_no ilike '%' || p_q || '%') and (p_f->>'moly_type' is null or m.moly_type_id = (p_f->>'moly_type')::uuid)
          order by m.moly_no limit p_limit offset p_offset) x)
  end
$$;
create or replace function stock_search_f(p_type text, p_q text default '', p_status text default 'available', p_band uuid default null,
  p_f jsonb default '{}'::jsonb, p_limit int default 100, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if;
  return stock_search_f_core(p_type, short_code_to_query(coalesce(p_q, '')), p_status, p_band, jsonb_strip_nulls(coalesce(p_f, '{}'::jsonb)), p_limit, p_offset);
end $$;
revoke all on function stock_search_f_core(text, text, text, uuid, jsonb, int, int) from public, anon, authenticated;
revoke all on function stock_search_f(text, text, text, uuid, jsonb, int, int) from public, anon;
grant execute on function stock_search_f(text, text, text, uuid, jsonb, int, int) to authenticated;
