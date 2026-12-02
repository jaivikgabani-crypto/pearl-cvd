-- Owner (02-12-2026): stock filters use a from–to slider per measure (carat, length, width, height), shown only for the measure the user picks.
-- The slider ends are the lowest and highest values in stock for that tab and status. Read only.
create or replace function stock_ranges(p_type text, p_status text default 'available') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if;
  if p_type = 'seed' then
    select jsonb_build_object('w', jsonb_build_array(min(weight), max(weight)), 'l', jsonb_build_array(min(length), max(length)),
           'd', jsonb_build_array(min(width), max(width)), 'h', jsonb_build_array(min(height), max(height))) into r
      from seeds where site_id in (select visible_site_ids()) and (p_status = 'all' or status = p_status);
  elsif p_type = 'block' then
    select jsonb_build_object('w', jsonb_build_array(min(weight), max(weight)), 'l', jsonb_build_array(min(length), max(length)),
           'd', jsonb_build_array(min(width), max(width)), 'h', jsonb_build_array(min(height), max(height))) into r
      from blocks where site_id in (select visible_site_ids()) and (p_status = 'all' or status = p_status);
  elsif p_type = 'chocolate' then
    select jsonb_build_object('w', jsonb_build_array(min(coalesce(current_weight, weight)), max(coalesce(current_weight, weight))), 'l', jsonb_build_array(min(length), max(length)),
           'd', jsonb_build_array(min(width), max(width)), 'h', jsonb_build_array(min(height), max(height))) into r
      from chocolates where site_id in (select visible_site_ids()) and (p_status = 'all' or status = p_status);
  else r := '{}'::jsonb;
  end if;
  return r;
end $$;
revoke all on function stock_ranges(text, text) from public, anon;
grant execute on function stock_ranges(text, text) to authenticated;
