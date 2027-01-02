-- 0210: the Owner's sign-in and devices are the Owner's alone (P0 security, 01-01-2027).
-- Before this, any Admin could: make themselves Owner, change or switch off an Owner, set an Owner's PIN, take over an Owner's device,
-- and write people / devices straight through the Data API. Writes to those two tables now go only through the functions here.
-- Additive and safe to run twice. Rollback: supabase/rollback/0210_rollback.sql.
set lock_timeout = '10s';

alter table public.person_sessions add column if not exists revoked_at timestamptz;

create or replace function public.is_owner_person(p_person uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select is_owner from people where id = p_person), false) $$;
create or replace function public.caller_is_owner() returns boolean language sql stable security definer set search_path to 'public' as $$
  select is_owner_person(current_person_id()) $$;
/* stops anyone but an Owner when p_touches (the action reaches an Owner). With no Owner yet, an Admin can still set the first one up. */
create or replace function public.owner_only(p_touches boolean) returns void language plpgsql stable security definer set search_path to 'public' as $$
begin
  if p_touches and not caller_is_owner() and exists (select 1 from people where is_owner and active and deleted_at is null) then
    raise exception 'OWNER_ONLY (only an Owner changes an Owner, their PIN or their device)';
  end if;
end $$;

create or replace function public.admin_set_owner(p_person uuid, p_owner boolean) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare r app_role;
begin
  if not can('admin.manage') then raise exception 'NOT_ALLOWED'; end if;
  perform owner_only(true);
  select role into r from people where id = p_person and deleted_at is null;
  if r is null then raise exception 'NOT_FOUND'; end if;
  if p_owner and r <> 'admin' then raise exception 'OWNER_MUST_BE_ADMIN' using hint = 'Make the person an admin first.'; end if;
  if not p_owner and is_owner_person(p_person) and not exists (select 1 from people where is_owner and active and deleted_at is null and id <> p_person) then
    raise exception 'LAST_OWNER (make someone else the Owner first)';
  end if;
  update people set is_owner = p_owner where id = p_person;
  return jsonb_build_object('ok', true, 'owner', p_owner);
end $$;

create or replace function public.admin_person_add(p_name text, p_role text, p_site uuid) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v uuid;
begin
  if not can('admin.manage') then raise exception 'NOT_ALLOWED'; end if;
  if nullif(trim(p_name), '') is null then raise exception 'NAME_REQUIRED'; end if;
  insert into people(name, role, home_site_id) values (trim(p_name), p_role::app_role, p_site) returning id into v;
  return jsonb_build_object('ok', true, 'id', v);
end $$;

/* rename, switch off / on, remove. Only what is given changes. Switching off or removing ends the person's sign-ins for good. */
create or replace function public.admin_person_set(p_person uuid, p_name text default null, p_active boolean default null, p_remove boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare p people;
begin
  if not can('admin.manage') then raise exception 'NOT_ALLOWED'; end if;
  select * into p from people where id = p_person and deleted_at is null for update;
  if p.id is null then raise exception 'NOT_FOUND'; end if;
  perform owner_only(p.is_owner);
  if p.is_owner and (p_active is false or p_remove) and not exists (select 1 from people where is_owner and active and deleted_at is null and id <> p.id) then
    raise exception 'LAST_OWNER (make someone else the Owner first)';
  end if;
  if p_name is not null and nullif(trim(p_name), '') is null then raise exception 'NAME_REQUIRED'; end if;
  update people set name = coalesce(trim(p_name), name), active = coalesce(p_active, active),
                    deleted_at = case when p_remove then now() else deleted_at end where id = p.id;
  if p_active is false or p_remove then
    update person_sessions set ended_at = coalesce(ended_at, now()), revoked_at = now() where person_id = p.id and revoked_at is null;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_device_add(p jsonb) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare d devices;
begin
  if coalesce(current_person_role()::text, '') <> 'admin' then raise exception 'ADMIN_ONLY'; end if;
  insert into devices(auth_user_id, site_id, label, kind, created_by, updated_by)
  values ((p->>'auth_user_id')::uuid, (p->>'site_id')::uuid, p->>'label', coalesce(p->>'kind', 'phone'), current_person_id(), current_person_id())
  returning * into d;
  return jsonb_build_object('id', d.id, 'label', d.label);
end $$;

create or replace function public.admin_device_state(p_device uuid, p_action text) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare d devices;
begin
  if coalesce(current_person_role()::text, '') <> 'admin' then raise exception 'ADMIN_ONLY'; end if;
  if p_action not in ('off', 'on', 'remove') then raise exception 'BAD_ACTION'; end if;
  select * into d from devices where id = p_device and deleted_at is null for update;
  if d.id is null then raise exception 'UNKNOWN_DEVICE'; end if;
  perform owner_only(coalesce(d.area = 'owner', false) or is_owner_person(d.person_id));
  update devices set active = (p_action = 'on'), deleted_at = case when p_action = 'remove' then now() else deleted_at end, updated_by = current_person_id() where id = d.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.device_configure(p jsonb) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare d devices; who people; m text := coalesce(p->>'mode', 'shared'); a text := p->>'area';
        r text[] := array(select jsonb_array_elements_text(coalesce(p->'roles', '[]'::jsonb)));
begin
  if coalesce(current_person_role()::text, '') <> 'admin' then raise exception 'ADMIN_ONLY'; end if;
  select * into d from devices where id = (p->>'device_id')::uuid and deleted_at is null for update;
  if d.id is null then raise exception 'UNKNOWN_DEVICE'; end if;
  perform owner_only(coalesce(d.area = 'owner', false) or coalesce(a = 'owner', false) or is_owner_person(d.person_id) or is_owner_person(nullif(p->>'person_id', '')::uuid));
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
  -- people signed in there who are no longer allowed: their sessions end now, and nothing they send later is taken
  update person_sessions s set ended_at = now(), revoked_at = now() from people pp
   where s.device_id = d.id and s.ended_at is null and pp.id = s.person_id and not device_allows((select dd from devices dd where dd.id = d.id), pp);
  return (select to_jsonb(x) - 'auth_user_id' from devices x where x.id = d.id);
end $$;

create or replace function public.reset_person_pin(p_person_id uuid) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare p people; me app_role := current_person_role();
begin
  select * into p from people where id = p_person_id for update;
  if not coalesce(me = 'admin' or (me = 'supervisor' and p.role <> 'admin'), false) then raise exception 'NOT_ALLOWED'; end if;
  perform owner_only(p.is_owner);
  update people set pin_hash = null, pin_failed_count = 0, pin_locked_until = null, updated_by = current_person_id()
   where id = p.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.set_person_pin(p_person_id uuid, p_new_pin text) returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare p people; d devices; me app_role := current_person_role();
begin
  if p_new_pin !~ '^\d{4}$' then raise exception 'PIN_MUST_BE_4_DIGITS'; end if;
  d := current_device();
  if d.id is null then raise exception 'NOT_A_DEVICE'; end if;
  select * into p from people where id = p_person_id and active and deleted_at is null for update;
  if p.id is null then raise exception 'UNKNOWN_PERSON'; end if;
  -- an Owner's PIN: by an Owner, or their first one on their own personal device
  perform owner_only(p.is_owner and not coalesce(p.pin_hash is null and d.mode = 'personal' and d.person_id = p.id, false));
  -- a first PIN is set by the person on a device they may use (owner 09-12-2026); an admin / plant head may reset from their own device
  if me is null and not device_allows(d, p) then raise exception 'NOT_ALLOWED_ON_DEVICE'; end if;
  if not coalesce(p.pin_hash is null or me = 'admin' or (me = 'supervisor' and p.role <> 'admin'), false) then
    raise exception 'NOT_ALLOWED';
  end if;
  update people set pin_hash = crypt(p_new_pin, gen_salt('bf', 10)), pin_failed_count = 0, pin_locked_until = null,
                    updated_by = coalesce(current_person_id(), p.id)
   where id = p.id;
  return jsonb_build_object('ok', true);
end $$;

/* A PIN checked by the server for a sign-off, where the phone holds no hash (an Admin on a shared phone). Same tries and lock as sign-in. */
create or replace function public.verify_person_pin(p_person_id uuid, p_pin text) returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare d devices; p people;
begin
  d := current_device();
  if d.id is null then raise exception 'NOT_A_DEVICE'; end if;
  select * into p from people where id = p_person_id and active and deleted_at is null for update;
  if p.id is null then raise exception 'UNKNOWN_PERSON'; end if;
  if not device_allows(d, p) then return jsonb_build_object('ok', false, 'error', 'NOT_ALLOWED_ON_DEVICE'); end if;
  if p.pin_locked_until is not null and p.pin_locked_until > now() then return jsonb_build_object('ok', false, 'error', 'LOCKED', 'locked_until', p.pin_locked_until); end if;
  if p.pin_hash is null then return jsonb_build_object('ok', false, 'error', 'NO_PIN'); end if;
  if coalesce(crypt(p_pin, p.pin_hash), '') <> p.pin_hash then
    update people set pin_failed_count = pin_failed_count + 1,
                      pin_locked_until = case when pin_failed_count + 1 >= 5 then now() + interval '5 minutes' end where id = p.id;
    return jsonb_build_object('ok', false, 'error', 'WRONG_PIN', 'tries_left', greatest(0, 4 - p.pin_failed_count));
  end if;
  update people set pin_failed_count = 0, pin_locked_until = null where id = p.id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.scrap_piece(p_type text, p_id uuid, p_reason text, p_undo boolean default false) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare cur text;
begin
  if not can('stock.scrap') then raise exception 'NOT_ALLOWED: scrap'; end if;
  if caller_is_owner() then raise exception 'NOT_ALLOWED: the owner only looks'; end if;
  if not p_undo and nullif(trim(p_reason), '') is null then raise exception 'REASON_REQUIRED'; end if;
  perform set_config('app.event_note', coalesce(p_reason, ''), true);
  if p_type = 'seed' then
    select status into cur from seeds where id = p_id and site_id = any(array(select visible_site_ids())) for update;
    if cur is null then raise exception 'NOT_FOUND'; end if;
    if not p_undo and cur <> 'available' then raise exception 'ONLY_AVAILABLE_PIECES_CAN_BE_SCRAPPED (is %)', cur; end if;
    if p_undo and cur <> 'scrapped' then raise exception 'NOT_SCRAPPED'; end if;
    update seeds set status = case when p_undo then 'available' else 'scrapped' end, scrap_reason = case when p_undo then null else p_reason end where id = p_id;
  elsif p_type = 'block' then
    select status into cur from blocks where id = p_id and site_id = any(array(select visible_site_ids())) for update;
    if cur is null then raise exception 'NOT_FOUND'; end if;
    if not p_undo and cur <> 'available' then raise exception 'ONLY_AVAILABLE_PIECES_CAN_BE_SCRAPPED (is %)', cur; end if;
    if p_undo and cur <> 'scrapped' then raise exception 'NOT_SCRAPPED'; end if;
    update blocks set status = case when p_undo then 'available' else 'scrapped' end, scrap_reason = case when p_undo then null else p_reason end where id = p_id;
  elsif p_type = 'moly' then
    select status into cur from molies where id = p_id and site_id = any(array(select visible_site_ids())) for update;
    if cur is null then raise exception 'NOT_FOUND'; end if;
    if p_undo and cur <> 'scrapped' then raise exception 'NOT_SCRAPPED'; end if;
    -- a moly under a batch that waits or grows is never scrapped from here
    if not p_undo and not moly_is_free(p_id, null) then raise exception 'MOLY_ON_A_BATCH (change the molies of that batch first)'; end if;
    update molies set status = case when p_undo then 'available' else 'scrapped' end, scrap_reason = case when p_undo then null else p_reason end where id = p_id;
  else raise exception 'BAD_TYPE'; end if;
  perform set_config('app.event_note', '', true);
  return jsonb_build_object('ok', true);
end $$;

-- sync_push: nothing from a revoked sign-in, a removed person or an impossible time. device_bootstrap: no Admin PIN hash on a shared device.
-- Patched in place (each anchor must be there exactly once), so later changes to the rest of these two stay.
do $m$
declare src text; a text; b text; pair text[]; f regprocedure;
begin
  foreach f in array array['public.sync_push(jsonb)'::regprocedure] loop
    src := pg_get_functiondef(f);
    if position('/* 0210 */' in src) = 0 then
      foreach pair slice 1 in array array[
        ['from people p where p.id = (it->''payload''->>''person_id'')::uuid and p.active and device_allows(d, p)',
         'from people p where p.id = (it->''payload''->>''person_id'')::uuid and p.active and p.deleted_at is null and device_allows(d, p) /* 0210 */'],
        ['        insert into person_sessions(id, person_id, device_id, started_at, expires_at, offline_verified)',
         E'        if at < now() - interval ''90 days'' or at > now() + interval ''1 day'' then raise exception ''BAD_DEVICE_TIME (check the date on this phone)''; end if; /* 0210 */\n        insert into person_sessions(id, person_id, device_id, started_at, expires_at, offline_verified)'],
        ['where s.id = nullif(it->>''person_session_id'','''')::uuid and s.device_id = d.id',
         'where s.id = nullif(it->>''person_session_id'','''')::uuid and s.revoked_at is null and at <= now() + interval ''1 day'' /* 0210 */ and s.device_id = d.id']] loop
        a := pair[1]; b := pair[2];
        if (length(src) - length(replace(src, a, ''))) <> length(a) then raise exception '0210: sync_push anchor not found once: %', a; end if;
        src := replace(src, a, b);
      end loop;
      execute src;
    end if;
  end loop;
  src := pg_get_functiondef('public.device_bootstrap(text)'::regprocedure);
  if position('/* 0210 */' in src) = 0 then
    a := '''pin_hash'', p.pin_hash,';
    if (length(src) - length(replace(src, a, ''))) <> length(a) then raise exception '0210: device_bootstrap anchor not found once'; end if;
    execute replace(src, a, '''pin_hash'', case when d.mode = ''shared'' and p.role = ''admin'' then null else p.pin_hash end /* 0210 */,');
  end if;
end $m$;

revoke execute on function public.owner_only(boolean), public.is_owner_person(uuid), public.caller_is_owner() from public;

-- people and devices are written only through the functions above (reading stays as it was)
revoke insert, update on public.people, public.devices from public, authenticated;
do $g$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke insert, update on public.people, public.devices from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'anonymous') then revoke insert, update on public.people, public.devices from anonymous; end if;
end $g$;

notify pgrst, 'reload schema';
