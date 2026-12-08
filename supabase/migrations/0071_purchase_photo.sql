-- Seed / block purchase (owner 08-12-2026): a photo of the purchased pieces is needed (the app requires it and uploads it before saving).
-- The purchase keeps the photo; every seed / block of that purchase shows it on its piece page.

-- purchased blocks: remember the purchase (seeds already have purchase_id)
alter table blocks add column if not exists purchase_id uuid references purchases(id);

alter function create_purchase(jsonb) rename to create_purchase_main;
create or replace function create_purchase(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb := create_purchase_main(p);
begin
  if p->>'kind' = 'block' and r ? 'purchase_id' then
    update blocks set purchase_id = (r->>'purchase_id')::uuid where purchase_id is null and block_no in (select x->>'no' from jsonb_array_elements(r->'items') x);
  end if;
  if r ? 'purchase_id' and jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) > 0 then
    perform floor_add_photos(p->'photos', (select site_id from purchases where id = (r->>'purchase_id')::uuid), 'purchase', (r->>'purchase_id')::uuid, 'purchase');
  end if;
  return r;
end $$;
revoke all on function create_purchase_main(jsonb) from public, anon, authenticated;
revoke all on function create_purchase(jsonb) from public, anon;
grant execute on function create_purchase(jsonb) to authenticated;

-- photos of the purchase a seed / block came in; a sliced seed or a grown block walks back its line to the purchase it started from
create or replace function piece_purchase_photos(p_type text, p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t text := p_type; i uuid := p_id; n int := 0; pur uuid; nxt uuid;
begin
  while i is not null and pur is null and n < 20 loop
    n := n + 1;
    if t = 'seed' then
      select purchase_id, case when origin = 'slice' then from_block_id end into pur, nxt from seeds where id = i; t := 'block';
    else
      select purchase_id, coalesce(parent_block_id, seed_id), case when parent_block_id is not null then 'block' else 'seed' end into pur, nxt, t from blocks where id = i;
    end if;
    i := nxt;
  end loop;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', ph.id, 'path', ph.storage_path, 'kind', 'purchase', 'taken_at', ph.taken_at) order by ph.taken_at), '[]'::jsonb)
    from photos ph where ph.entity_type = 'purchase' and ph.entity_id = pur and ph.deleted_at is null and ph.site_id in (select visible_site_ids()));
end $$;
revoke all on function piece_purchase_photos(text, uuid) from public, anon;
grant execute on function piece_purchase_photos(text, uuid) to authenticated;
