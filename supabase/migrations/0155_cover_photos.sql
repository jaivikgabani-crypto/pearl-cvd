-- 0155 (owner 23-12-2026): the right cover photo for a batch, and result photos with their side.
-- photos.kind is plain text (no CHECK, no enum) and floor_add_photos() keeps the kind sent, so the new kinds need no table change:
--   result_growth (growth side) · result_seed (seed side) · result_sheet (handwritten sheet) · result (all result photos before this)
-- Covers were "the newest photo of any kind": the sheet (saved last) or the shutdown photo hid the diamonds. Now:
--   growing (a cycle runs, or none has ended): newest plotting → growth side / result → seed side → any other → sheet
--   a cycle ended, and every later stage:      latest cycle's growth side → result (earliest first) → seed side → plotting → any other → sheet
--   chocolate: the same as "ended", from the cycle that made it first, else from its batch
-- Only reads are changed, no data. Safe to run twice. Run BEFORE the app that saves the new kinds (the old result_thumbs would miss them).

-- how good a cover this kind makes: lowest wins
create or replace function public.cover_rank(p_kind text, p_growing boolean) returns int language sql immutable set search_path = public as $$
  select case when p_kind = 'result_sheet' then 9
              when p_growing and p_kind = 'plotting' then 0
              when p_kind in ('result_growth', 'result') then 1
              when p_kind = 'result_seed' then 2
              when p_kind = 'plotting' then 3
              else 4 end $$;
revoke all on function public.cover_rank(text, boolean) from public, anon;
grant execute on function public.cover_rank(text, boolean) to authenticated;

-- Returns { "<id>": "<storage_path>" } as before (0128), plus "_covers": { "<id>": { kind, cycle_no } } for batches (the words under the photo)
create or replace function public.piece_thumbs(p_seeds uuid[], p_blocks uuid[], p_chocolates uuid[], p_batches uuid[] default '{}')
returns jsonb language sql stable security definer set search_path = public as $$
  with
  sd as (select distinct on (ph.entity_id) ph.entity_id as id, ph.storage_path from photos ph join seeds s on s.id = ph.entity_id
          where ph.entity_type = 'seed' and ph.entity_id = any(coalesce(p_seeds, '{}')) and ph.deleted_at is null and s.site_id in (select visible_site_ids())
          order by ph.entity_id, ph.taken_at desc),
  bk as (select distinct on (ph.entity_id) ph.entity_id as id, ph.storage_path from photos ph join blocks k on k.id = ph.entity_id
          where ph.entity_type = 'block' and ph.entity_id = any(coalesce(p_blocks, '{}')) and ph.deleted_at is null and k.site_id in (select visible_site_ids())
          order by ph.entity_id, ph.taken_at desc),
  b as (select b.id, coalesce(bool_or(c.status = 'running'), false) or not coalesce(bool_or(c.status = 'completed'), false) as growing
          from batches b left join cycles c on c.batch_id = b.id and c.deleted_at is null
         where b.id = any(coalesce(p_batches, '{}')) and b.deleted_at is null and b.site_id in (select visible_site_ids()) group by b.id),
  bt as (select distinct on (b.id) b.id, x.storage_path, x.kind, x.cycle_no from b
          join lateral (select ph.storage_path, ph.taken_at, ph.kind, null::int as cycle_no from photos ph where ph.entity_type = 'batch' and ph.entity_id = b.id and ph.deleted_at is null
                        union all
                        select ph.storage_path, ph.taken_at, ph.kind, c.cycle_no from cycles c join photos ph on ph.entity_type = 'cycle' and ph.entity_id = c.id and ph.deleted_at is null
                         where c.batch_id = b.id and c.deleted_at is null) x on true
          order by b.id, cover_rank(x.kind, b.growing), case when x.kind like 'result%' then x.cycle_no end desc nulls last, (x.kind = 'result_growth') desc,
                   case when x.kind like 'result%' then x.taken_at end, x.taken_at desc),
  ch as (select distinct on (c.id) c.id, x.storage_path from chocolates c
          join lateral (select ph.storage_path, ph.taken_at, ph.kind, null::int as cycle_no, 0 as pref from photos ph where ph.entity_type = 'cycle' and ph.entity_id = c.origin_cycle_id and ph.deleted_at is null
                        union all
                        select ph.storage_path, ph.taken_at, ph.kind, cy.cycle_no, 1 from cycles cy join photos ph on ph.entity_type = 'cycle' and ph.entity_id = cy.id and ph.deleted_at is null
                         where cy.batch_id = c.batch_id and cy.deleted_at is null
                        union all
                        select ph.storage_path, ph.taken_at, ph.kind, null, 1 from photos ph where ph.entity_type = 'batch' and ph.entity_id = c.batch_id and ph.deleted_at is null) x on true
          where c.id = any(coalesce(p_chocolates, '{}')) and c.site_id in (select visible_site_ids())
          order by c.id, x.pref, cover_rank(x.kind, false), case when x.kind like 'result%' then x.cycle_no end desc nulls last, (x.kind = 'result_growth') desc,
                   case when x.kind like 'result%' then x.taken_at end, x.taken_at desc)
  select coalesce(jsonb_object_agg(y.id, y.storage_path), '{}'::jsonb)
         || coalesce((select jsonb_build_object('_covers', jsonb_object_agg(bt.id, jsonb_build_object('kind', bt.kind, 'cycle_no', bt.cycle_no))) from bt having count(*) > 0), '{}'::jsonb)
    from (select * from sd union all select * from bk union all select id, storage_path from bt union all select * from ch) y
$$;

-- the latest cycle's result photo (0134): growth side first, then the older 'result' (earliest first), then seed side; a sheet only when nothing else
create or replace function public.result_thumbs(p_batches uuid[] default '{}', p_chocolates uuid[] default '{}')
returns jsonb language sql stable security definer set search_path = public as $$
  with k as (
    select b.id, b.id as batch_id from batches b where b.id = any(coalesce(p_batches, '{}')) and b.site_id = any(array(select visible_site_ids()))
    union all
    select c.id, c.batch_id from chocolates c where c.id = any(coalesce(p_chocolates, '{}')) and c.site_id = any(array(select visible_site_ids())))
  select coalesce(jsonb_object_agg(x.id::text, jsonb_build_object('path', x.storage_path, 'cycle_no', x.cycle_no, 'taken_at', x.taken_at)), '{}'::jsonb)
  from (select distinct on (k.id) k.id, ph.storage_path, cy.cycle_no, ph.taken_at
          from k join cycles cy on cy.batch_id = k.batch_id and cy.deleted_at is null
          join photos ph on ph.entity_type = 'cycle' and ph.entity_id = cy.id and ph.kind in ('result_growth', 'result', 'result_seed', 'result_sheet') and ph.deleted_at is null
         order by k.id, (ph.kind = 'result_sheet'), cy.cycle_no desc, cover_rank(ph.kind, false), (ph.kind = 'result_growth') desc, ph.taken_at asc) x $$;
