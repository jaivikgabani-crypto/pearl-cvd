-- Owner 02-12-2026: purchase seeds, BLOCKS or moly. Bought blocks get number <purchase code>/B<n> (e.g. PS1023/B1), a block barcode,
-- size band from the height (or chosen), status available.
alter table purchases drop constraint if exists purchases_kind_check;
alter table purchases add constraint purchases_kind_check check (kind in ('seed','block','moly','consumable'));

alter function create_purchase(jsonb) rename to create_purchase_core;
create or replace function create_purchase(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pid uuid := gen_random_uuid(); seq bigint; pdate date := (p->>'purchase_date')::date; site uuid := (p->>'site_id')::uuid;
        pcode text; pno text; it jsonb; k int := 0; tw numeric := 0; made jsonb := '[]'::jsonb; bno text; bc text;
begin
  if p->>'kind' <> 'block' then return create_purchase_core(p); end if;
  if not can('stock.purchase') then raise exception 'NOT_ALLOWED: purchases'; end if;
  if site is null or site not in (select visible_site_ids()) then raise exception 'SITE_NOT_ALLOWED'; end if;
  if pdate is null then raise exception 'DATE_REQUIRED'; end if;
  seq := next_number('purchase_no');
  pcode := 'PS' || seq; pno := 'PUR/' || to_char(pdate, 'DDMMYY') || '/' || lpad(seq::text, 4, '0');
  insert into purchases(id, purchase_no, purchase_code, site_id, party_id, purchase_date, kind, price_ct, location, notes)
  values (pid, pno, pcode, site, nullif(p->>'party_id','')::uuid, pdate, 'block', jnum(p,'price_ct'), nullif(p->>'location',''), nullif(p->>'notes',''));
  for it in select value from jsonb_array_elements(coalesce(p->'blocks', p->'seeds', '[]'::jsonb)) loop
    k := k + 1;
    if jnum(it,'weight') is null or jnum(it,'weight') <= 0 then raise exception 'WEIGHT_REQUIRED (row %)', k; end if;
    bno := pcode || '/B' || k; bc := '3' || lpad(next_number('barcode_block')::text, 9, '0');
    perform app_event('purchased');
    insert into blocks(block_no, barcode, site_id, size_band_id, color_id, stress_id, weight, length, width, height, status)
    values (bno, bc, site, coalesce(nullif(it->>'size_band_id','')::uuid, band_for_height(jnum(it,'height'))), nullif(it->>'color_id','')::uuid, nullif(it->>'stress_id','')::uuid,
            jnum(it,'weight'), jnum(it,'length'), jnum(it,'width'), jnum(it,'height'), 'available');
    perform app_event(null);
    tw := tw + jnum(it,'weight');
    made := made || jsonb_build_array(jsonb_build_object('no', bno, 'barcode', bc, 'weight', jnum(it,'weight')));
  end loop;
  if k = 0 then raise exception 'NO_BLOCKS'; end if;
  update purchases set total_pcs = k, weight_ct = tw, total_value = coalesce(jnum(p,'total_value'), case when jnum(p,'price_ct') is not null then round(tw * jnum(p,'price_ct'), 2) end) where id = pid;
  return jsonb_build_object('purchase_id', pid, 'purchase_no', pno, 'purchase_code', pcode, 'items', made);
end $$;
revoke all on function create_purchase_core(jsonb) from public, anon, authenticated;
revoke all on function create_purchase(jsonb) from public, anon;
grant execute on function create_purchase(jsonb) to authenticated;
