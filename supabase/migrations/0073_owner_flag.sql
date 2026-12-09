-- Owner (owner 08-12-2026): a working screen per person — laser, polish, lab, admin, owner. The owner is an admin
-- (all rights, as today) marked as owner: the app opens the owner screen for them. Rights do not change.
alter table people add column if not exists is_owner boolean not null default false;
alter table people drop constraint if exists people_owner_is_admin;
alter table people add constraint people_owner_is_admin check (not is_owner or role = 'admin');

-- the phone's people list carries the mark
create or replace function device_bootstrap(p_app_version text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d devices; res jsonb;
begin
  d := current_device();
  if d.id is null then raise exception 'NOT_A_DEVICE' using hint = 'This account is not registered as a device.'; end if;
  update devices set last_seen_at = now(), app_version = coalesce(p_app_version, app_version) where id = d.id;
  select jsonb_build_object(
    'device', to_jsonb(d),
    'site', (select to_jsonb(s) from sites s where s.id = d.site_id),
    'people', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', p.id, 'name', p.name, 'role', p.role, 'owner', p.is_owner, 'pin_hash', p.pin_hash,
                 'has_pin', p.pin_hash is not null, 'locked_until', p.pin_locked_until,
                 'perms', (select coalesce(jsonb_agg(pm.code order by pm.code), '[]'::jsonb) from permissions pm where person_can(p.id, pm.code))) order by p.name)
               from people p
               where p.active and p.deleted_at is null
                 and (p.home_site_id = d.site_id or p.role = 'admin'
                      or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = d.site_id))), '[]'::jsonb),
    'server_time', now()
  ) into res;
  return res;
end $$;

-- admin marks / unmarks the owner (only an admin can be the owner)
create or replace function admin_set_owner(p_person uuid, p_owner boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r app_role;
begin
  if not can('admin.manage') then raise exception 'NOT_ALLOWED'; end if;
  select role into r from people where id = p_person and deleted_at is null;
  if r is null then raise exception 'NOT_FOUND'; end if;
  if p_owner and r <> 'admin' then raise exception 'OWNER_MUST_BE_ADMIN' using hint = 'Make the person an admin first.'; end if;
  update people set is_owner = p_owner where id = p_person;
  return jsonb_build_object('ok', true, 'owner', p_owner);
end $$;
revoke all on function admin_set_owner(uuid, boolean) from public, anon;
grant execute on function admin_set_owner(uuid, boolean) to authenticated;

-- changing an owner to another role takes the owner mark away (instead of an error)
create or replace function people_owner_follows_role() returns trigger language plpgsql as $$
begin
  if new.role <> 'admin' then new.is_owner := false; end if;
  return new;
end $$;
drop trigger if exists trg_people_owner_follows_role on people;
create trigger trg_people_owner_follows_role before insert or update of role, is_owner on people for each row execute function people_owner_follows_role();
