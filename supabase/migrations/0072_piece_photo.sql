-- A photo per seed / block (owner 08-12-2026): each purchased piece can have its own photo, taken on its row at purchase
-- or added later on its piece page. A slice (seed cut from a block) shows the photo of the block it came from.
-- The purchase photo stays; the app needs a purchase photo OR a photo on every row.

-- purchase: row i's photos go on item i (items come back in row order)
create or replace function create_purchase(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb := create_purchase_main(p); rows jsonb := coalesce(p->'blocks', p->'seeds', '[]'::jsonb); it record; pt text; pid uuid; st uuid;
begin
  if p->>'kind' = 'block' and r ? 'purchase_id' then
    update blocks set purchase_id = (r->>'purchase_id')::uuid where purchase_id is null and block_no in (select x->>'no' from jsonb_array_elements(r->'items') x);
  end if;
  if r ? 'purchase_id' and jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) > 0 then
    perform floor_add_photos(p->'photos', (select site_id from purchases where id = (r->>'purchase_id')::uuid), 'purchase', (r->>'purchase_id')::uuid, 'purchase');
  end if;
  if p->>'kind' in ('seed', 'block') then
    for it in select x.value v, x.n from jsonb_array_elements(r->'items') with ordinality x(value, n) loop
      if jsonb_array_length(coalesce(rows->(it.n::int - 1)->'photos', '[]'::jsonb)) = 0 then continue; end if;
      pid := null;
      if p->>'kind' = 'block' then select id, site_id into pid, st from blocks where barcode = it.v->>'barcode'; pt := 'block';
      else select id, site_id into pid, st from seeds where barcode = it.v->>'barcode'; pt := 'seed'; end if;
      if pid is not null then perform floor_add_photos(rows->(it.n::int - 1)->'photos', st, pt, pid, 'piece'); end if;
    end loop;
  end if;
  return r;
end $$;
revoke all on function create_purchase(jsonb) from public, anon;
grant execute on function create_purchase(jsonb) to authenticated;

-- add photos to a seed / block later (piece page)
create or replace function piece_add_photos(p_type text, p_id uuid, p_photos jsonb) returns int language plpgsql security definer set search_path = public as $$
declare st uuid;
begin
  if not can('stock.purchase') then raise exception 'NOT_ALLOWED: piece photos'; end if;
  if p_type = 'seed' then select site_id into st from seeds where id = p_id;
  elsif p_type = 'block' then select site_id into st from blocks where id = p_id;
  else raise exception 'BAD_TYPE'; end if;
  if st is null or st <> all(array(select visible_site_ids())) then raise exception 'NOT_FOUND'; end if;
  return floor_add_photos(p_photos, st, p_type, p_id, 'piece');
end $$;
revoke all on function piece_add_photos(text, uuid, jsonb) from public, anon;
grant execute on function piece_add_photos(text, uuid, jsonb) to authenticated;

-- piece page photos: its own photo, the photo of each piece its line goes back through (a slice shows its block), and the purchase photo
create or replace function piece_purchase_photos(p_type text, p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t text := p_type; i uuid := p_id; n int := 0; pur uuid; nxt uuid; line jsonb := '[]'::jsonb;
begin
  while i is not null and n < 20 loop
    n := n + 1;
    line := line || jsonb_build_array(jsonb_build_object('t', t, 'id', i));
    if pur is not null then exit; end if;
    if t = 'seed' then
      select purchase_id, case when origin = 'slice' then from_block_id end into pur, nxt from seeds where id = i; t := 'block';
    else
      select purchase_id, coalesce(parent_block_id, seed_id), case when parent_block_id is not null then 'block' else 'seed' end into pur, nxt, t from blocks where id = i;
    end if;
    i := nxt;
  end loop;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', ph.id, 'path', ph.storage_path, 'kind', case when ph.entity_type = 'purchase' then 'purchase' else 'piece photo' end, 'taken_at', ph.taken_at)
                          order by (ph.entity_type = 'purchase'), ph.taken_at), '[]'::jsonb)
    from photos ph
    where ph.deleted_at is null and ph.site_id in (select visible_site_ids())
      and ((ph.entity_type = 'purchase' and ph.entity_id = pur)
        or (ph.kind = 'piece' and exists (select 1 from jsonb_array_elements(line) l where l->>'t' = ph.entity_type and (l->>'id')::uuid = ph.entity_id))));
end $$;
revoke all on function piece_purchase_photos(text, uuid) from public, anon;
grant execute on function piece_purchase_photos(text, uuid) to authenticated;
