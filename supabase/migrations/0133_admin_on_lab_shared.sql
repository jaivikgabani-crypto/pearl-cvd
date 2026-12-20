-- 0133 Admin on Lab shared devices (owner 20-12-2026)
-- A non-owner admin (Deenanath) may sign in on a shared LAB device when 'admin' is ticked for it, with the same account
-- and PIN as on his personal phone. The owner (is_owner) never signs in on any shared device. Laser / polish shared
-- devices still refuse admin. device_allows drives the people list, PIN sign-in, synced actions and current_person_id().
create or replace function device_allows(d devices, p people) returns boolean
language sql stable as $$
  select case
    when d.id is null or p.id is null then false
    when d.area is null then true                                   -- not set up yet: old rule
    when d.mode = 'personal' then p.id = d.person_id
    when coalesce(p.is_owner, false) then false                     -- owner: never on a shared device
    when p.role = 'admin' then d.area = 'lab' and 'admin' = any(d.roles)
    else p.role::text = any(d.roles)
  end
$$;

create or replace function device_configure(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d devices; who people; m text := coalesce(p->>'mode', 'shared'); a text := p->>'area';
        r text[] := array(select jsonb_array_elements_text(coalesce(p->'roles', '[]'::jsonb)));
begin
  if coalesce(current_person_role()::text, '') <> 'admin' then raise exception 'ADMIN_ONLY'; end if;
  select * into d from devices where id = (p->>'device_id')::uuid and deleted_at is null for update;
  if d.id is null then raise exception 'UNKNOWN_DEVICE'; end if;
  if a is null or a not in ('lab', 'laser', 'polish', 'admin', 'owner') then raise exception 'AREA_REQUIRED (lab, laser, polish, admin or owner)'; end if;
  if m = 'personal' then
    select * into who from people where id = nullif(p->>'person_id', '')::uuid and active and deleted_at is null;
    if who.id is null then raise exception 'PICK_THE_PERSON'; end if;
    if not (who.role in ('admin', 'supervisor') or who.is_owner) then raise exception 'PERSONAL_DEVICE_IS_FOR_OWNER_ADMIN_OR_PLANT_HEAD'; end if;
    if a = 'owner' and not who.is_owner then raise exception 'OWNER_DEVICE_NEEDS_THE_OWNER'; end if;
    if a = 'admin' and who.role <> 'admin' then raise exception 'ADMIN_DEVICE_NEEDS_AN_ADMIN'; end if;
    update devices set mode = 'personal', area = a, person_id = who.id, roles = '{}', updated_at = now() where id = d.id;
  elsif m = 'shared' then
    if a not in ('lab', 'laser', 'polish') then raise exception 'SHARED_DEVICE_IS_FOR_LAB_LASER_OR_POLISH'; end if;
    if cardinality(r) = 0 then raise exception 'TICK_WHO_CAN_SIGN_IN'; end if;
    if exists (select 1 from unnest(r) x where x not in ('operator', 'supervisor', 'laser', 'polish', 'viewer', 'admin'))
       or (a <> 'lab' and 'admin' = any(r)) then raise exception 'ADMIN_NEVER_ON_SHARED_DEVICE'; end if;
    update devices set mode = 'shared', area = a, person_id = null, roles = r, updated_at = now() where id = d.id;
  else raise exception 'BAD_MODE'; end if;
  -- people signed in there who are no longer allowed: their sessions end now
  update person_sessions s set ended_at = now() from people pp
   where s.device_id = d.id and s.ended_at is null and pp.id = s.person_id and not device_allows((select dd from devices dd where dd.id = d.id), pp);
  return (select to_jsonb(x) - 'auth_user_id' from devices x where x.id = d.id);
end $$;
revoke all on function device_configure(jsonb) from public, anon;
grant execute on function device_configure(jsonb) to authenticated;
