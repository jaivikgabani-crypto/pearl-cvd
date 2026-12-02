-- Owner 02-12-2026: preview of the plotting (layout) photo taken at cycle start — in Growing batches, on the machine page and on the Result sheet.
create or replace function plot_photos(p_cycles uuid[]) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('cycle_id', x.entity_id, 'id', x.id, 'path', x.storage_path)), '[]'::jsonb) from (
    select distinct on (ph.entity_id) ph.entity_id, ph.id, ph.storage_path from photos ph join cycles c on c.id = ph.entity_id
    where ph.entity_type = 'cycle' and ph.kind = 'plotting' and ph.entity_id = any(p_cycles) and c.site_id in (select visible_site_ids())
    order by ph.entity_id, ph.taken_at desc) x $$;
revoke all on function plot_photos(uuid[]) from public, anon;
grant execute on function plot_photos(uuid[]) to authenticated;
