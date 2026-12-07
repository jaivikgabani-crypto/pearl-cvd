-- Full genealogy of a seed / block on one page (owner 07-12-2026, replay G25).
-- Back: piece → the seed it grew on → the block that seed was sliced off → its seed → … → purchased seed.
-- Forward: seed → blocks grown on it → seeds sliced off those blocks → blocks grown on those → …
-- Read-only; same right as piece history (stock.view).

create or replace function lineage_step(p_type text, p_id uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case p_type
    when 'seed' then (select jsonb_build_object('type', 'seed', 'id', s.id, 'no', s.seed_no, 'code', s.short_code, 'weight', s.weight, 'status', s.status,
        'kind', o->>'kind', 'text', coalesce(o->>'text', ''),
        'batch_no', (select bt.batch_no from batch_cells bc join batches bt on bt.id = bc.batch_id where bc.seed_id = s.id order by bc.created_at desc limit 1),
        'machine', (select m.code from batch_cells bc join batches bt on bt.id = bc.batch_id join machines m on m.id = bt.machine_id where bc.seed_id = s.id order by bc.created_at desc limit 1),
        'lot', coalesce(s.lot_no, (select c.run_no from batch_cells bc join cycles c on c.batch_id = bc.batch_id where bc.seed_id = s.id and c.run_no is not null order by c.cycle_no limit 1)))
      from seeds s cross join lateral seed_origin(s.id) o where s.id = p_id)
    when 'block' then (select jsonb_build_object('type', 'block', 'id', b.id, 'no', b.block_no, 'code', b.short_code, 'weight', b.weight, 'status', b.status, 'grow_count', b.grow_count,
        'batch_no', (select bt.batch_no from batch_cells bc join batches bt on bt.id = bc.batch_id where bc.block_id = b.id or (bc.seed_id = b.seed_id and b.seed_id is not null) order by bc.created_at desc limit 1),
        'machine', (select m.code from batch_cells bc join batches bt on bt.id = bc.batch_id join machines m on m.id = bt.machine_id where bc.block_id = b.id or (bc.seed_id = b.seed_id and b.seed_id is not null) order by bc.created_at desc limit 1),
        'lot', (select c.run_no from batch_cells bc join cycles c on c.batch_id = bc.batch_id where (bc.block_id = b.id or (bc.seed_id = b.seed_id and b.seed_id is not null)) and c.run_no is not null order by c.cycle_no desc limit 1))
      from blocks b where b.id = p_id) end
$$;

create or replace function piece_lineage_core(p_type text, p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare back jsonb := '[]'::jsonb; fwd jsonb := '[]'::jsonb; t text := p_type; i uuid := p_id; n int := 0; nxt uuid;
begin
  -- back to the first seed (at most 20 steps; a loop in bad data stops there)
  while i is not null and n < 20 loop
    back := back || jsonb_build_array(lineage_step(t, i)); n := n + 1;
    if t = 'block' then
      select coalesce(seed_id, parent_block_id), case when seed_id is not null then 'seed' else 'block' end into nxt, t from blocks where id = i;
    else
      select from_block_id into nxt from seeds where id = i and origin = 'slice'; t := 'block';
    end if;
    i := nxt;
  end loop;
  -- forward: everything that came from it, with its depth (at most 12 levels)
  with recursive tree(type, id, depth) as (
      select p_type, p_id, 0
    union all
      select k.type, k.id, tr.depth + 1 from tree tr
      cross join lateral (
        select 'block'::text type, b.id from blocks b where tr.type = 'seed' and b.seed_id = tr.id and b.deleted_at is null
        union all select 'block', b.id from blocks b where tr.type = 'block' and b.parent_block_id = tr.id and b.deleted_at is null
        union all select 'seed', s.id from seeds s where tr.type = 'block' and s.from_block_id = tr.id and s.deleted_at is null) k
      where tr.depth < 12)
  select coalesce(jsonb_agg(lineage_step(type, id) || jsonb_build_object('depth', depth) order by depth, type desc, id), '[]'::jsonb) into fwd
    from tree where depth > 0;
  return jsonb_build_object('back', back, 'forward', fwd);
end $$;

create or replace function piece_lineage(p_query text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if;
  r := piece_history_v2(p_query);
  if r is null or r->>'type' not in ('seed', 'block') then return null; end if;
  return piece_lineage_core(r->>'type', (r->'piece'->>'id')::uuid);
end $$;

revoke all on function lineage_step(text, uuid), piece_lineage_core(text, uuid) from public, anon, authenticated;
revoke all on function piece_lineage(text) from public, anon;
grant execute on function piece_lineage(text) to authenticated;
