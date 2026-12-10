-- Photos on a challan (owner 10-12-2026 "in challans option to add pictures should be there").
-- Stored in the existing photos table: entity_type = 'challan_<type>' (laser / polish / transfer / cylinder / repair), entity_id = the job.
-- New functions only; no table changes.

create or replace function challan_job_site(p_type text, p_id uuid) returns uuid language sql stable security definer set search_path = public as $$
  select case p_type
    when 'laser' then (select site_id from laser_jobs where id = p_id and deleted_at is null)
    when 'polish' then (select site_id from polish_jobs where id = p_id and deleted_at is null)
    when 'transfer' then (select site_id from dept_transfers where id = p_id and deleted_at is null)
    when 'cylinder' then (select site_id from cylinder_refills where id = p_id)
    when 'repair' then (select site_id from repair_jobs where id = p_id and deleted_at is null) end
$$;
revoke all on function challan_job_site(text, uuid) from public, anon, authenticated;

create or replace function challan_allowed() returns boolean language sql stable security definer set search_path = public as $$
  select can('laser.view') or can('polish.work') or can('stock.view') or can('utility.entry') or can('transfer.dept') or can('machine.maintenance') or can('machines.view')
$$;
revoke all on function challan_allowed() from public, anon, authenticated;

create or replace function challan_add_photos(p_type text, p_id uuid, p_photos jsonb) returns int language plpgsql security definer set search_path = public as $$
declare st uuid;
begin
  if not challan_allowed() then raise exception 'NOT_ALLOWED: challan photos'; end if;
  if p_type not in ('laser', 'polish', 'transfer', 'cylinder', 'repair') then raise exception 'BAD_TYPE: %', p_type; end if;
  st := challan_job_site(p_type, p_id);
  if st is null or st <> all(array(select visible_site_ids())) then raise exception 'NOT_FOUND: challan'; end if;
  return floor_add_photos(p_photos, st, 'challan_' || p_type, p_id, 'challan');
end $$;
revoke all on function challan_add_photos(text, uuid, jsonb) from public, anon;
grant execute on function challan_add_photos(text, uuid, jsonb) to authenticated;

create or replace function challan_photos(p_type text, p_ids uuid[]) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not challan_allowed() then raise exception 'NOT_ALLOWED: challan photos'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', ph.id, 'job', ph.entity_id, 'path', ph.storage_path, 'taken_at', ph.taken_at) order by ph.taken_at), '[]'::jsonb)
    from photos ph where ph.entity_type = 'challan_' || p_type and ph.entity_id = any(p_ids) and ph.deleted_at is null and ph.site_id in (select visible_site_ids()));
end $$;
revoke all on function challan_photos(text, uuid[]) from public, anon;
grant execute on function challan_photos(text, uuid[]) to authenticated;

-- take a wrong photo off the challan (kept in the table, hidden)
create or replace function challan_remove_photo(p_photo uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not challan_allowed() then raise exception 'NOT_ALLOWED: challan photos'; end if;
  update photos set deleted_at = now(), updated_by = current_person_id()
   where id = p_photo and entity_type like 'challan\_%' and deleted_at is null and site_id in (select visible_site_ids());
  if not found then raise exception 'NOT_FOUND: photo'; end if;
end $$;
revoke all on function challan_remove_photo(uuid) from public, anon;
grant execute on function challan_remove_photo(uuid) to authenticated;
