-- Owner (02-12-2026): a few very large pieces made the slider useless for the common sizes (0.12 … 49 ct).
-- The slider now moves through the stock evenly: 101 stops at each percentile of that measure (for that tab and status). Read only.
create or replace function stock_ranges(p_type text, p_status text default 'available') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb; ps float8[] := array(select g / 100.0 from generate_series(0, 100) g);
begin
  if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if;
  if p_type = 'seed' then
    select jsonb_build_object('w', to_jsonb(percentile_disc(ps) within group (order by weight)), 'l', to_jsonb(percentile_disc(ps) within group (order by length)),
           'd', to_jsonb(percentile_disc(ps) within group (order by width)), 'h', to_jsonb(percentile_disc(ps) within group (order by height))) into r
      from seeds where site_id in (select visible_site_ids()) and (p_status = 'all' or status = p_status);
  elsif p_type = 'block' then
    select jsonb_build_object('w', to_jsonb(percentile_disc(ps) within group (order by weight)), 'l', to_jsonb(percentile_disc(ps) within group (order by length)),
           'd', to_jsonb(percentile_disc(ps) within group (order by width)), 'h', to_jsonb(percentile_disc(ps) within group (order by height))) into r
      from blocks where site_id in (select visible_site_ids()) and (p_status = 'all' or status = p_status);
  elsif p_type = 'chocolate' then
    select jsonb_build_object('w', to_jsonb(percentile_disc(ps) within group (order by coalesce(current_weight, weight))), 'l', to_jsonb(percentile_disc(ps) within group (order by length)),
           'd', to_jsonb(percentile_disc(ps) within group (order by width)), 'h', to_jsonb(percentile_disc(ps) within group (order by height))) into r
      from chocolates where site_id in (select visible_site_ids()) and (p_status = 'all' or status = p_status);
  else r := '{}'::jsonb;
  end if;
  return r;
end $$;
