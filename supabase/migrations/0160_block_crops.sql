-- 0160 Block cropper (owner 24-12-2026: "operators also: who makes batches can use this tool"). One call saves the photos of all blocks / seeds of a
-- batch, all or nothing. Allowed for who may make a batch (floor.load_batch) or add piece photos (stock.purchase, as piece_add_photos).
-- Only pieces of that batch, only on a visible site. Saved as kind 'piece', so the piece page, lists and covers read them as before. Nothing else changes.
create or replace function public.batch_crop_photos(p_batch uuid, p_items jsonb) returns int language plpgsql security definer set search_path = public as $$
declare st uuid; it jsonb; t text; i uuid; n int := 0;
begin
  if not (can('floor.load_batch') or can('stock.purchase')) then raise exception 'NOT_ALLOWED: block photos'; end if;
  select site_id into st from batches where id = p_batch and deleted_at is null;
  if st is null or st <> all(array(select visible_site_ids())) then raise exception 'NOT_FOUND'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then raise exception 'NO_PHOTOS'; end if;
  if jsonb_array_length(p_items) > 500 then raise exception 'TOO_MANY'; end if;
  for it in select value from jsonb_array_elements(p_items) loop
    t := it->>'type'; i := (it->>'id')::uuid;
    if t is null or t not in ('seed', 'block') then raise exception 'BAD_TYPE'; end if;
    if not exists (select 1 from batch_cells bc where bc.batch_id = p_batch and bc.deleted_at is null and (case t when 'seed' then bc.seed_id else bc.block_id end) = i) then
      raise exception 'NOT_IN_BATCH: this piece is not in the batch'; end if;
    n := n + floor_add_photos(jsonb_build_array(it->'photo'), st, t, i, 'piece');   -- same photo id again = already saved
  end loop;
  return n;
end $$;
revoke execute on function public.batch_crop_photos(uuid, jsonb) from public, anon;
grant execute on function public.batch_crop_photos(uuid, jsonb) to authenticated;
