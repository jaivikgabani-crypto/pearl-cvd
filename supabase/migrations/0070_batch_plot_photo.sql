-- Making a batch (owner 07-12-2026): the plotting photo is taken when the batch is made (with the moly details; the app requires both).
-- The batch keeps the photo; cycle 1 uses it when its start sends no photo of its own. Later cycles still need a new photo.
-- The server does not refuse a batch without a photo: actions queued on phones by an older app version must still sync.

alter function floor_batch_load(jsonb, timestamptz) rename to floor_batch_load_main;
create or replace function floor_batch_load(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb := floor_batch_load_main(p, p_at); bid uuid := (r->>'batch_id')::uuid;
begin
  perform floor_add_photos(p->'photos', (select site_id from batches where id = bid), 'batch', bid, 'plotting');
  return r;
end $$;

alter function floor_cycle_start(jsonb, timestamptz) rename to floor_cycle_start_main;
create or replace function floor_cycle_start(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare bid uuid; cid text := coalesce(p->>'cycle_id', ''); ph jsonb;
begin
  if jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) = 0 then
    bid := coalesce(nullif(p->>'batch_id', '')::uuid, (select batch_id from machine_state where machine_id = nullif(p->>'machine_id', '')::uuid));
    if bid is not null and not exists (select 1 from cycles where batch_id = bid) then
      -- the batch's plotting photo, as the photo of its first cycle (same file, its own row; id fixed per cycle so a retry adds nothing)
      select coalesce(jsonb_agg(jsonb_build_object('id', md5(cid || ph2.id::text)::uuid, 'path', ph2.storage_path, 'kind', 'plotting', 'taken_at', ph2.taken_at)), '[]'::jsonb) into ph
        from photos ph2 where ph2.entity_type = 'batch' and ph2.entity_id = bid and ph2.kind = 'plotting' and ph2.deleted_at is null;
      if jsonb_array_length(ph) > 0 then p := p || jsonb_build_object('photos', ph); end if;
    end if;
  end if;
  return floor_cycle_start_main(p, p_at);
end $$;

-- who made the batch (signed with PIN) and its plotting photo, for the batch page and Start cycle
create or replace function batch_made(p_batch uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('made_by', (select name from people where id = b.created_by), 'made_at', b.created_at,
    'photo', (select jsonb_build_object('id', ph.id, 'path', ph.storage_path) from photos ph
               where ph.entity_type = 'batch' and ph.entity_id = b.id and ph.kind = 'plotting' and ph.deleted_at is null order by ph.taken_at desc limit 1))
  from batches b where b.id = p_batch and b.site_id in (select visible_site_ids()) $$;

revoke all on function floor_batch_load(jsonb, timestamptz), floor_batch_load_main(jsonb, timestamptz),
  floor_cycle_start(jsonb, timestamptz), floor_cycle_start_main(jsonb, timestamptz) from public, anon, authenticated;
revoke all on function batch_made(uuid) from public, anon;
grant execute on function batch_made(uuid) to authenticated;
