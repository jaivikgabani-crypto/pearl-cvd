-- Rollback for 0210_owner_security.sql: the functions as they were after 0209, and the direct writes given back.
-- Run by hand, in one transaction. The column person_sessions.revoked_at stays (unused).
set lock_timeout = '10s';
CREATE OR REPLACE FUNCTION public.admin_set_owner(p_person uuid, p_owner boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r app_role;
begin
  if not can('admin.manage') then raise exception 'NOT_ALLOWED'; end if;
  select role into r from people where id = p_person and deleted_at is null;
  if r is null then raise exception 'NOT_FOUND'; end if;
  if p_owner and r <> 'admin' then raise exception 'OWNER_MUST_BE_ADMIN' using hint = 'Make the person an admin first.'; end if;
  update people set is_owner = p_owner where id = p_person;
  return jsonb_build_object('ok', true, 'owner', p_owner);
end $function$
;

CREATE OR REPLACE FUNCTION public.device_configure(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
end $function$
;

CREATE OR REPLACE FUNCTION public.reset_person_pin(p_person_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p people; me app_role := current_person_role();
begin
  select * into p from people where id = p_person_id for update;
  if not (me = 'admin' or (me = 'supervisor' and p.role <> 'admin')) then raise exception 'NOT_ALLOWED'; end if;
  update people set pin_hash = null, pin_failed_count = 0, pin_locked_until = null, updated_by = current_person_id()
   where id = p.id;
  return jsonb_build_object('ok', true);
end $function$
;

CREATE OR REPLACE FUNCTION public.set_person_pin(p_person_id uuid, p_new_pin text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare p people; me app_role := current_person_role();
begin
  if p_new_pin !~ '^\d{4}$' then raise exception 'PIN_MUST_BE_4_DIGITS'; end if;
  if (current_device()).id is null then raise exception 'NOT_A_DEVICE'; end if;
  select * into p from people where id = p_person_id and active and deleted_at is null for update;
  if p.id is null then raise exception 'UNKNOWN_PERSON'; end if;
  -- a first PIN is set by the person on a device they may use (owner 09-12-2026); an admin / plant head may reset from their own device
  if me is null and not device_allows((current_device()), p) then raise exception 'NOT_ALLOWED_ON_DEVICE'; end if;
  if not (p.pin_hash is null or me = 'admin' or (me = 'supervisor' and p.role <> 'admin')) then
    raise exception 'NOT_ALLOWED';
  end if;
  update people set pin_hash = crypt(p_new_pin, gen_salt('bf', 10)), pin_failed_count = 0, pin_locked_until = null,
                    updated_by = coalesce(current_person_id(), p.id)
   where id = p.id;
  return jsonb_build_object('ok', true);
end $function$
;

CREATE OR REPLACE FUNCTION public.scrap_piece(p_type text, p_id uuid, p_reason text, p_undo boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare cur text;
begin
  if not can('stock.scrap') then raise exception 'NOT_ALLOWED: scrap'; end if;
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
    update molies set status = case when p_undo then 'available' else 'scrapped' end, scrap_reason = case when p_undo then null else p_reason end where id = p_id;
  else raise exception 'BAD_TYPE'; end if;
  perform set_config('app.event_note', '', true);
  return jsonb_build_object('ok', true);
end $function$
;

CREATE OR REPLACE FUNCTION public.sync_push(p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d devices; it jsonb; prev sync_inbox; out jsonb := '[]'::jsonb; res jsonb; st text; err text; pid uuid; at timestamptz;
begin
  d := current_device();
  if d.id is null then raise exception 'NOT_A_DEVICE'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    select * into prev from sync_inbox where client_id = (it->>'client_id')::uuid;
    if prev.client_id is not null then
      out := out || jsonb_build_array(jsonb_build_object('client_id', prev.client_id, 'status', prev.status, 'result', prev.result, 'error', prev.error, 'replay', true));
      continue;
    end if;
    st := 'applied'; err := null; res := null;
    at := coalesce((it->>'device_time')::timestamptz, now());
    begin
      if it->>'kind' = 'person_session.open_offline' then
        if not exists (select 1 from people p where p.id = (it->'payload'->>'person_id')::uuid and p.active and device_allows(d, p)
                       and (p.home_site_id = d.site_id or p.role = 'admin' or d.mode = 'personal'
                            or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = d.site_id))) then
          raise exception 'PERSON_NOT_ALLOWED_ON_DEVICE';
        end if;
        insert into person_sessions(id, person_id, device_id, started_at, expires_at, offline_verified)
        values ((it->'payload'->>'session_id')::uuid, (it->'payload'->>'person_id')::uuid, d.id, at, at + interval '12 hours', true)
        on conflict (id) do nothing;
        res := jsonb_build_object('session_id', it->'payload'->>'session_id');
      elsif it->>'kind' = 'ping' then
        res := jsonb_build_object('pong', now());
      else
        -- every floor action needs the person who did it (a session of THIS device, valid at the time it happened)
        select s.person_id into pid from person_sessions s join people p on p.id = s.person_id
         where s.id = nullif(it->>'person_session_id','')::uuid and s.device_id = d.id and p.active and device_allows(d, p)
           and at <= s.expires_at + interval '1 hour' and (s.ended_at is null or at <= s.ended_at + interval '1 hour') and p.deleted_at is null   /* 0194 ended */
           -- a session opened ONLINE starts at the server's time: work dated earlier on the phone (clock behind, or entered late from a sheet)
           -- is accepted up to 90 days back (owner 07-12-2026). An offline session starts at the phone's own time, so it keeps the 5-minute rule.
           and at >= s.started_at - case when s.offline_verified then interval '5 minutes' else interval '90 days' end;
        if pid is null then raise exception 'NO_VALID_PERSON_SESSION'; end if;
        perform set_config('app.sync_person_id', pid::text, true);
        perform set_config('app.created', '[]', true); /* 0181 begin */
        perform box_context(it->>'kind', it->'payload'); /* 0190 begin */
        res := sync_apply(it->>'kind', it->'payload', at);
        if it->>'kind' = 'box.create' then perform set_config('app.box_new', coalesce(res->>'box_id', ''), true); end if;
        perform box_after(it->>'kind', it->'payload');
        perform trial_guard(it->>'kind', it->'payload'); /* 0209 */
        if jsonb_typeof(res) = 'object' and coalesce(current_setting('app.created', true), '[]') <> '[]' then res := res || jsonb_build_object('created', current_setting('app.created', true)::jsonb); end if;
        perform set_config('app.created', '', true);
        if res is null then raise exception 'UNKNOWN_KIND %', it->>'kind'; end if;
        perform set_config('app.sync_person_id', '', true);
      end if;
    exception when others then
      st := 'conflict'; err := sqlerrm;
      perform set_config('app.sync_person_id', '', true);
    end;
    insert into sync_inbox(client_id, device_id, person_session_id, kind, payload, device_time, status, error, result)
    values ((it->>'client_id')::uuid, d.id, nullif(it->>'person_session_id','')::uuid, it->>'kind',
            coalesce(it->'payload','{}'::jsonb), at, st, err, res);
    out := out || jsonb_build_array(jsonb_build_object('client_id', it->>'client_id', 'status', st, 'result', res, 'error', err));
  end loop;
  return out;
end $function$
;

CREATE OR REPLACE FUNCTION public.device_bootstrap(p_app_version text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
                 'has_pin', p.pin_hash is not null, 'locked_until', p.pin_locked_until, 'shift', p.shift,
                 'perms', (select coalesce(jsonb_agg(pm.code order by pm.code), '[]'::jsonb) from permissions pm where person_can(p.id, pm.code))) order by p.name)
               from people p
               where p.active and p.deleted_at is null and device_allows(d, p)
                 and (p.home_site_id = d.site_id or p.role = 'admin' or d.mode = 'personal'
                      or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = d.site_id))), '[]'::jsonb),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role, 'owner', coalesce(p.is_owner, false), 'shift', p.shift) order by p.name)
               from people p where p.active and p.deleted_at is null
                 and (p.home_site_id = d.site_id or p.role = 'admin' or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = d.site_id))), '[]'::jsonb),
    'server_time', now()
  ) into res;
  return res;
end $function$
;

grant insert (name, role, home_site_id, department_id, mobile, active) on public.people to authenticated;
grant update (name, role, home_site_id, department_id, mobile, active, deleted_at) on public.people to authenticated;
grant insert, update on public.devices to authenticated;
do $g$ begin if exists (select 1 from pg_roles where rolname = 'anon') then grant insert, update on public.devices to anon; end if; end $g$;
drop function if exists public.verify_person_pin(uuid, text), public.admin_person_add(text, text, uuid), public.admin_person_set(uuid, text, boolean, boolean),
  public.admin_device_add(jsonb), public.admin_device_state(uuid, text), public.owner_only(boolean), public.caller_is_owner(), public.is_owner_person(uuid);
delete from public._migrations where name = '0210_owner_security.sql';
