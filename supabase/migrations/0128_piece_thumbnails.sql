-- 0128 (owner 16-12-2026, photo-first): the newest photo of each listed item, at most one path per id, so the stock / batch lists stay
-- fast and their photos load afterwards, in one call per screen, signed with photoLinks().
--  · seed / block: its own photos
--  · chocolate: the cycle that made it (result), else its batch (layout or any cycle photo)
--  · batch: the batch photo (layout at Make a batch) and its cycles' photos (plotting / result) — also for a batch with 0 cycles
-- Returns { "<id>": "<storage_path>" }; ids without a photo are left out.
create or replace function piece_thumbs(p_seeds uuid[], p_blocks uuid[], p_chocolates uuid[], p_batches uuid[] default '{}')
returns jsonb language sql stable security definer set search_path = public as $$
  with
  sd as (select distinct on (ph.entity_id) ph.entity_id as id, ph.storage_path from photos ph join seeds s on s.id = ph.entity_id
          where ph.entity_type = 'seed' and ph.entity_id = any(coalesce(p_seeds, '{}')) and ph.deleted_at is null and s.site_id in (select visible_site_ids())
          order by ph.entity_id, ph.taken_at desc),
  bk as (select distinct on (ph.entity_id) ph.entity_id as id, ph.storage_path from photos ph join blocks k on k.id = ph.entity_id
          where ph.entity_type = 'block' and ph.entity_id = any(coalesce(p_blocks, '{}')) and ph.deleted_at is null and k.site_id in (select visible_site_ids())
          order by ph.entity_id, ph.taken_at desc),
  bt as (select distinct on (b.id) b.id, x.storage_path from batches b
          join lateral (select ph.storage_path, ph.taken_at from photos ph where ph.entity_type = 'batch' and ph.entity_id = b.id and ph.deleted_at is null
                        union all
                        select ph.storage_path, ph.taken_at from cycles c join photos ph on ph.entity_type = 'cycle' and ph.entity_id = c.id and ph.deleted_at is null
                         where c.batch_id = b.id and c.deleted_at is null) x on true
          where b.id = any(coalesce(p_batches, '{}')) and b.deleted_at is null and b.site_id in (select visible_site_ids())
          order by b.id, x.taken_at desc),
  ch as (select distinct on (c.id) c.id, x.storage_path from chocolates c
          join lateral (select ph.storage_path, ph.taken_at, 0 as pref from photos ph where ph.entity_type = 'cycle' and ph.entity_id = c.origin_cycle_id and ph.deleted_at is null
                        union all
                        select ph.storage_path, ph.taken_at, 1 from cycles cy join photos ph on ph.entity_type = 'cycle' and ph.entity_id = cy.id and ph.deleted_at is null
                         where cy.batch_id = c.batch_id and cy.deleted_at is null
                        union all
                        select ph.storage_path, ph.taken_at, 1 from photos ph where ph.entity_type = 'batch' and ph.entity_id = c.batch_id and ph.deleted_at is null) x on true
          where c.id = any(coalesce(p_chocolates, '{}')) and c.site_id in (select visible_site_ids())
          order by c.id, x.pref, x.taken_at desc)
  select coalesce(jsonb_object_agg(y.id, y.storage_path), '{}'::jsonb)
    from (select * from sd union all select * from bk union all select * from bt union all select * from ch) y
$$;
revoke all on function piece_thumbs(uuid[], uuid[], uuid[], uuid[]) from public, anon;
grant execute on function piece_thumbs(uuid[], uuid[], uuid[], uuid[]) to authenticated;
