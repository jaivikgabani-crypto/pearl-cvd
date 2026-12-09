-- Owner 09-12-2026: the Stock search box also finds pieces by carat or size. A number matches any of weight, length,
-- width or height at the precision typed ("212.35" → 212.350–212.359, "4.6" → 4.60–4.69, "212" → 212.0–212.9);
-- "200-250" is a range; "ct" / "mm" and spaces are ignored. Piece numbers and barcodes match as before.
create or replace function stock_num_match(p_q text, v1 numeric, v2 numeric, v3 numeric, v4 numeric) returns boolean
language plpgsql immutable as $$
declare t text := lower(regexp_replace(coalesce(p_q, ''), '\s|ct|mm|cts', '', 'g')); m text[]; lo numeric; hi numeric; d int;
begin
  if t ~ '^\d+(\.\d+)?-\d+(\.\d+)?$' then
    m := regexp_match(t, '^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$'); lo := least(m[1]::numeric, m[2]::numeric); hi := greatest(m[1]::numeric, m[2]::numeric);
    return coalesce(v1 between lo and hi, false) or coalesce(v2 between lo and hi, false) or coalesce(v3 between lo and hi, false) or coalesce(v4 between lo and hi, false);
  end if;
  if t !~ '^\d+(\.\d+)?$' or length(t) > 12 then return false; end if;
  d := coalesce(length(split_part(t, '.', 2)), 0); lo := t::numeric; hi := lo + power(10::numeric, -d);
  return coalesce(v1 >= lo and v1 < hi, false) or coalesce(v2 >= lo and v2 < hi, false) or coalesce(v3 >= lo and v3 < hi, false) or coalesce(v4 >= lo and v4 < hi, false);
end $$;

CREATE OR REPLACE FUNCTION public.stock_search_f_core(p_type text, p_q text, p_status text, p_band uuid, p_f jsonb, p_limit integer, p_offset integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case p_type
    when 'seed' then (select jsonb_build_object('total', (select count(*) from seeds s where s.site_id = any(array(select visible_site_ids())) and (p_status = 'all' or s.status = p_status)
                        and (p_q = '' or s.seed_no ilike '%' || p_q || '%' or s.barcode = p_q or stock_num_match(p_q, s.weight, s.length, s.width, s.height)) and stock_filter_ok(s.weight, s.length, s.width, s.height, p_f) and (p_f->>'color' is null or s.color_id = (p_f->>'color')::uuid) and (p_band is null or s.size_band_id = p_band)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', s.id, 'no', s.seed_no, 'barcode', s.barcode, 'status', s.status, 'weight', s.weight, 'length', s.length, 'width', s.width,
                 'height', s.height, 'band', sb.label, 'color', co.code, 'stress', st.code, 'lot', s.lot_no, 'grade', s.grade, 'since', s.created_at, 'party', (select pa.name from purchases pu join parties pa on pa.id = pu.party_id where pu.id = s.purchase_id),
                 'bought', (select pu.purchase_date from purchases pu where pu.id = s.purchase_id), 'last', (select jsonb_build_object('type', pe.event_type, 'at', pe.at) from piece_events pe where pe.piece_type = 'seed' and pe.piece_id = s.id order by pe.at desc limit 1)) r
          from seeds s left join size_bands sb on sb.id = s.size_band_id left join colors co on co.id = s.color_id left join stress_types st on st.id = s.stress_id
          where s.site_id = any(array(select visible_site_ids())) and (p_status = 'all' or s.status = p_status)
            and (p_q = '' or s.seed_no ilike '%' || p_q || '%' or s.barcode = p_q or stock_num_match(p_q, s.weight, s.length, s.width, s.height)) and stock_filter_ok(s.weight, s.length, s.width, s.height, p_f) and (p_f->>'color' is null or s.color_id = (p_f->>'color')::uuid) and (p_band is null or s.size_band_id = p_band)
          order by s.created_at desc, s.seed_no desc limit p_limit offset p_offset) x)
    when 'block' then (select jsonb_build_object('total', (select count(*) from blocks b where b.site_id = any(array(select visible_site_ids())) and (p_status = 'all' or b.status = p_status)
                        and (p_q = '' or b.block_no ilike '%' || p_q || '%' or b.barcode = p_q or stock_num_match(p_q, b.weight, b.length, b.width, b.height)) and stock_filter_ok(b.weight, b.length, b.width, b.height, p_f) and (p_f->>'color' is null or b.color_id = (p_f->>'color')::uuid) and (p_band is null or b.size_band_id = p_band)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', b.id, 'no', b.block_no, 'barcode', b.barcode, 'status', b.status, 'weight', b.weight, 'length', b.length, 'width', b.width,
                 'height', b.height, 'band', sb.label, 'color', co.code, 'stress', st.code, 'grow_count', b.grow_count, 'seed_separated', b.seed_separated, 'grade', b.grade, 'since', b.created_at,
                 'from_seed', (select coalesce(sd.short_code, sd.seed_no) from seeds sd where sd.id = b.seed_id),
                 'grown', (select count(*) from piece_events pe where pe.piece_type = 'block' and pe.piece_id = b.id and pe.event_type = 'grown'), 'last', (select jsonb_build_object('type', pe.event_type, 'at', pe.at) from piece_events pe where pe.piece_type = 'block' and pe.piece_id = b.id order by pe.at desc limit 1)) r
          from blocks b left join size_bands sb on sb.id = b.size_band_id left join colors co on co.id = b.color_id left join stress_types st on st.id = b.stress_id
          where b.site_id = any(array(select visible_site_ids())) and (p_status = 'all' or b.status = p_status)
            and (p_q = '' or b.block_no ilike '%' || p_q || '%' or b.barcode = p_q or stock_num_match(p_q, b.weight, b.length, b.width, b.height)) and stock_filter_ok(b.weight, b.length, b.width, b.height, p_f) and (p_f->>'color' is null or b.color_id = (p_f->>'color')::uuid) and (p_band is null or b.size_band_id = p_band)
          order by b.created_at desc, b.block_no desc limit p_limit offset p_offset) x)
    when 'chocolate' then (select jsonb_build_object('total', (select count(*) from chocolates c where c.site_id = any(array(select visible_site_ids())) and (p_status = 'all' or c.status = p_status)
                        and (p_q = '' or c.chocolate_no ilike '%' || p_q || '%' or c.barcode = p_q or stock_num_match(p_q, coalesce(c.current_weight, c.weight), c.length, c.width, c.height)) and stock_filter_ok(coalesce(c.current_weight, c.weight), c.length, c.width, c.height, p_f)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', c.id, 'no', c.chocolate_no, 'barcode', c.barcode, 'status', c.status, 'weight', coalesce(c.current_weight, c.weight),
                 'length', c.length, 'width', c.width, 'height', c.height, 'batch', bt.batch_no, 'pieces', c.total_pieces, 'first_weight', c.weight, 'since', c.created_at, 'color', co.code, 'stress', st.code, 'last', (select jsonb_build_object('type', pe.event_type, 'at', pe.at) from piece_events pe where pe.piece_type = 'chocolate' and pe.piece_id = c.id order by pe.at desc limit 1)) r
          from chocolates c left join batches bt on bt.id = c.batch_id left join colors co on co.id = c.color_id left join stress_types st on st.id = c.stress_id
          where c.site_id = any(array(select visible_site_ids())) and (p_status = 'all' or c.status = p_status)
            and (p_q = '' or c.chocolate_no ilike '%' || p_q || '%' or c.barcode = p_q or stock_num_match(p_q, coalesce(c.current_weight, c.weight), c.length, c.width, c.height)) and stock_filter_ok(coalesce(c.current_weight, c.weight), c.length, c.width, c.height, p_f)
          order by c.created_at desc limit p_limit offset p_offset) x)
    when 'moly' then (select jsonb_build_object('total', (select count(*) from molies m where m.site_id = any(array(select visible_site_ids())) and (p_status = 'all' or m.status = p_status)
                        and (p_q = '' or m.moly_no ilike '%' || p_q || '%') and (p_f->>'moly_type' is null or m.moly_type_id = (p_f->>'moly_type')::uuid)),
        'rows', coalesce(jsonb_agg(r), '[]'::jsonb)) from (
          select jsonb_build_object('id', m.id, 'no', m.moly_no, 'status', m.status, 'type', t.code) r
          from molies m left join moly_types t on t.id = m.moly_type_id
          where m.site_id = any(array(select visible_site_ids())) and (p_status = 'all' or m.status = p_status) and (p_q = '' or m.moly_no ilike '%' || p_q || '%') and (p_f->>'moly_type' is null or m.moly_type_id = (p_f->>'moly_type')::uuid)
          order by m.moly_no limit p_limit offset p_offset) x)
  end
$function$;
