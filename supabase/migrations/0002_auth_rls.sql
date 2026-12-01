-- Pearl CVD · Phase 1 · identity, RLS, PIN, sync
-- Model: a phone/PC signs in once as a *device* (Supabase auth user linked in `devices`).
-- A *person* acts on it after a 4-digit PIN; the app sends the person-session id in the
-- `x-person-session` header. Roles and site access come from that person, enforced here (not just in the UI).

-- ───────────────────────── identity helpers ─────────────────────────
create or replace function current_device() returns devices
language sql stable security definer set search_path = public as $$
  select d.* from devices d where d.auth_user_id = auth.uid() and d.active and d.deleted_at is null limit 1
$$;

create or replace function current_person_session_id() returns uuid
language plpgsql stable as $$
declare h text;
begin
  h := nullif(current_setting('request.headers', true), '')::json ->> 'x-person-session';
  return nullif(h, '')::uuid;
exception when others then return null;
end $$;

create or replace function current_person_id() returns uuid
language sql stable security definer set search_path = public as $$
  select s.person_id
  from person_sessions s join people p on p.id = s.person_id
  where s.id = current_person_session_id()
    and s.device_id = (current_device()).id
    and s.ended_at is null and now() < s.expires_at
    and p.active and p.deleted_at is null
$$;

create or replace function current_person_role() returns app_role
language sql stable security definer set search_path = public as $$
  select role from people where id = current_person_id()
$$;

create or replace function has_role(variadic roles app_role[]) returns boolean
language sql stable as $$ select coalesce(current_person_role() = any(roles), false) $$;

-- Sites the current request may see: admin → all; otherwise the device's site plus the person's sites.
create or replace function visible_site_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from sites where current_person_role() = 'admin'
  union select (current_device()).site_id
  union select site_id from person_sites where person_id = current_person_id()
$$;

create or replace function is_device() returns boolean
language sql stable as $$ select (current_device()).id is not null $$;

-- ───────────────────────── stamp created_by / device_id on every write ─────────────────────────
create or replace function app_stamp() returns trigger language plpgsql security definer set search_path = public as $$
declare pid uuid := current_person_id(); did uuid := (current_device()).id;
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(pid, new.created_by);
    new.device_id  := coalesce(did, new.device_id);
  end if;
  new.updated_by := coalesce(pid, new.updated_by);
  return new;
end $$;

-- Attach stamp + audit triggers and enable RLS on every standard table.
do $$
declare t text;
begin
  for t in select c.table_name from information_schema.columns c
           where c.table_schema = 'public' and c.column_name = 'kodllin_id'
  loop
    execute format('drop trigger if exists trg_stamp on %I', t);
    execute format('create trigger trg_stamp before insert or update on %I for each row execute function app_stamp()', t);
    execute format('drop trigger if exists trg_audit on %I', t);
    execute format('create trigger trg_audit after insert or update or delete on %I for each row execute function app_audit()', t);
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

alter table person_sites    enable row level security;
alter table person_sessions enable row level security;
alter table number_sequences enable row level security;
alter table audit_log       enable row level security;
alter table sync_inbox      enable row level security;
alter table settings        enable row level security;

-- ───────────────────────── policies ─────────────────────────
-- Masters (no site column): any signed-in device reads; admin writes.
do $$
declare t text;
begin
  foreach t in array array['companies','departments','colors','stress_types','size_bands','moly_types',
                           'closure_reasons','processes','parties','machine_models','cylinder_types','consumables',
                           'checklist_steps']
  loop
    execute format('create policy %I on %I for select to authenticated using (is_device())', t||'_read', t);
    execute format('create policy %I on %I for insert to authenticated with check (has_role(''admin''))', t||'_ins', t);
    execute format('create policy %I on %I for update to authenticated using (has_role(''admin'')) with check (has_role(''admin''))', t||'_upd', t);
  end loop;
end $$;

-- Site-scoped tables.
do $$
declare t text;
begin
  foreach t in array array['areas','stock_locations','machines','devices']
  loop
    execute format('create policy %I on %I for select to authenticated using (site_id in (select visible_site_ids()))', t||'_read', t);
    execute format('create policy %I on %I for insert to authenticated with check (has_role(''admin''))', t||'_ins', t);
    execute format('create policy %I on %I for update to authenticated using (has_role(''admin'')) with check (has_role(''admin''))', t||'_upd', t);
  end loop;
  -- site_id may be null = "all sites"
  foreach t in array array['recipes','shifts','checklist_templates']
  loop
    execute format('create policy %I on %I for select to authenticated using (is_device() and (site_id is null or site_id in (select visible_site_ids())))', t||'_read', t);
    execute format('create policy %I on %I for insert to authenticated with check (has_role(''admin''))', t||'_ins', t);
    execute format('create policy %I on %I for update to authenticated using (has_role(''admin'')) with check (has_role(''admin''))', t||'_upd', t);
  end loop;
end $$;

create policy sites_read on sites for select to authenticated using (id in (select visible_site_ids()));
create policy sites_ins  on sites for insert to authenticated with check (has_role('admin'));
create policy sites_upd  on sites for update to authenticated using (has_role('admin')) with check (has_role('admin'));

-- People: devices see people of their visible sites (for the name picker); admin writes.
-- pin_hash is never readable through the table (column grant below); devices get it via device_bootstrap().
create policy people_read on people for select to authenticated using (
  is_device() and (has_role('admin')
    or home_site_id in (select visible_site_ids())
    or id in (select person_id from person_sites where site_id in (select visible_site_ids()))));
create policy people_ins on people for insert to authenticated with check (has_role('admin'));
create policy people_upd on people for update to authenticated using (has_role('admin')) with check (has_role('admin'));
revoke select, insert, update on people from anon, authenticated;
grant select (id, name, role, department_id, home_site_id, mobile, active, created_at, updated_at, deleted_at, kodllin_id,
              pin_failed_count, pin_locked_until)
  on people to authenticated;
grant insert (name, role, department_id, home_site_id, mobile, active),
      update (name, role, department_id, home_site_id, mobile, active, deleted_at)
  on people to authenticated;

create policy person_sites_read on person_sites for select to authenticated using (is_device());
create policy person_sites_write on person_sites for all to authenticated using (has_role('admin')) with check (has_role('admin'));

create policy person_sessions_read on person_sessions for select to authenticated
  using (device_id = (current_device()).id or has_role('admin'));
create policy audit_read on audit_log for select to authenticated using (has_role('admin'));
create policy sync_inbox_read on sync_inbox for select to authenticated
  using (device_id = (current_device()).id or has_role('admin','supervisor'));
create policy settings_read on settings for select to authenticated using (is_device());
create policy settings_write on settings for all to authenticated using (has_role('admin')) with check (has_role('admin'));
-- number_sequences: no policies → only security-definer functions touch it.

-- ───────────────────────── RPCs ─────────────────────────
-- Everything a phone needs to work offline: its device + site, the people who may act on it (with PIN hashes).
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
                 'id', p.id, 'name', p.name, 'role', p.role, 'pin_hash', p.pin_hash,
                 'has_pin', p.pin_hash is not null, 'locked_until', p.pin_locked_until) order by p.name)
               from people p
               where p.active and p.deleted_at is null
                 and (p.home_site_id = d.site_id or p.role = 'admin'
                      or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = d.site_id))), '[]'::jsonb),
    'server_time', now()
  ) into res;
  return res;
end $$;

-- Online PIN check → opens a person session (12 h). 5 wrong PINs lock the person for 5 minutes.
create or replace function open_person_session(p_session_id uuid, p_person_id uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d devices; p people;
begin
  d := current_device();
  if d.id is null then raise exception 'NOT_A_DEVICE'; end if;
  select * into p from people where id = p_person_id and active and deleted_at is null for update;
  if p.id is null then raise exception 'UNKNOWN_PERSON'; end if;
  if p.pin_locked_until is not null and p.pin_locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'LOCKED', 'locked_until', p.pin_locked_until);
  end if;
  if p.pin_hash is null then return jsonb_build_object('ok', false, 'error', 'NO_PIN'); end if;
  if crypt(p_pin, p.pin_hash) <> p.pin_hash then
    update people set pin_failed_count = pin_failed_count + 1,
                      pin_locked_until = case when pin_failed_count + 1 >= 5 then now() + interval '5 minutes' end
     where id = p.id;
    return jsonb_build_object('ok', false, 'error', 'WRONG_PIN', 'tries_left', greatest(0, 4 - p.pin_failed_count));
  end if;
  update people set pin_failed_count = 0, pin_locked_until = null where id = p.id;
  insert into person_sessions(id, person_id, device_id, expires_at)
  values (p_session_id, p.id, d.id, now() + interval '12 hours')
  on conflict (id) do nothing;
  return jsonb_build_object('ok', true, 'person_id', p.id, 'role', p.role, 'expires_at', now() + interval '12 hours');
end $$;

create or replace function close_person_session(p_session_id uuid) returns void
language sql security definer set search_path = public as $$
  update person_sessions set ended_at = now() where id = p_session_id and device_id = (current_device()).id
$$;

-- Set a PIN. Allowed when: the person has no PIN yet (first use, on a device of their site),
-- or the current person is admin, or a supervisor resetting a non-admin.
create or replace function set_person_pin(p_person_id uuid, p_new_pin text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p people; me app_role := current_person_role();
begin
  if p_new_pin !~ '^\d{4}$' then raise exception 'PIN_MUST_BE_4_DIGITS'; end if;
  if (current_device()).id is null then raise exception 'NOT_A_DEVICE'; end if;
  select * into p from people where id = p_person_id and active and deleted_at is null for update;
  if p.id is null then raise exception 'UNKNOWN_PERSON'; end if;
  if not (p.pin_hash is null or me = 'admin' or (me = 'supervisor' and p.role <> 'admin')) then
    raise exception 'NOT_ALLOWED';
  end if;
  update people set pin_hash = crypt(p_new_pin, gen_salt('bf', 10)), pin_failed_count = 0, pin_locked_until = null,
                    updated_by = coalesce(current_person_id(), p.id)
   where id = p.id;
  return jsonb_build_object('ok', true);
end $$;

-- Supervisor/admin clears a PIN so the person sets a new one on next use.
create or replace function reset_person_pin(p_person_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p people; me app_role := current_person_role();
begin
  select * into p from people where id = p_person_id for update;
  if not (me = 'admin' or (me = 'supervisor' and p.role <> 'admin')) then raise exception 'NOT_ALLOWED'; end if;
  update people set pin_hash = null, pin_failed_count = 0, pin_locked_until = null, updated_by = current_person_id()
   where id = p.id;
  return jsonb_build_object('ok', true);
end $$;

-- Idempotent offline push. Each item: {client_id, kind, payload, device_time, person_session_id}.
-- Re-sending an item returns the stored result and changes nothing.
create or replace function sync_push(p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d devices; it jsonb; prev sync_inbox; out jsonb := '[]'::jsonb; res jsonb; st text; err text;
begin
  d := current_device();
  if d.id is null then raise exception 'NOT_A_DEVICE'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    select * into prev from sync_inbox where client_id = (it->>'client_id')::uuid;
    if prev.client_id is not null then
      out := out || jsonb_build_array(jsonb_build_object('client_id', prev.client_id, 'status', prev.status,
                                                          'result', prev.result, 'error', prev.error, 'replay', true));
      continue;
    end if;
    st := 'applied'; err := null; res := null;
    begin
      case it->>'kind'
        when 'ping' then
          res := jsonb_build_object('pong', now());
        when 'person_session.open_offline' then
          -- PIN was checked on the phone against the cached bcrypt hash.
          if not exists (select 1 from people p where p.id = (it->'payload'->>'person_id')::uuid and p.active
                         and (p.home_site_id = d.site_id or p.role = 'admin'
                              or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = d.site_id))) then
            raise exception 'PERSON_NOT_ALLOWED_ON_DEVICE';
          end if;
          insert into person_sessions(id, person_id, device_id, started_at, expires_at, offline_verified)
          values ((it->'payload'->>'session_id')::uuid, (it->'payload'->>'person_id')::uuid, d.id,
                  (it->>'device_time')::timestamptz, (it->>'device_time')::timestamptz + interval '12 hours', true)
          on conflict (id) do nothing;
          res := jsonb_build_object('session_id', it->'payload'->>'session_id');
        else
          raise exception 'UNKNOWN_KIND %', it->>'kind';
      end case;
    exception when others then
      st := 'conflict'; err := sqlerrm;   -- never dropped: kept for the admin "Sync conflicts" list
    end;
    insert into sync_inbox(client_id, device_id, person_session_id, kind, payload, device_time, status, error, result)
    values ((it->>'client_id')::uuid, d.id, nullif(it->>'person_session_id','')::uuid, it->>'kind',
            coalesce(it->'payload','{}'::jsonb), coalesce((it->>'device_time')::timestamptz, now()), st, err, res);
    out := out || jsonb_build_array(jsonb_build_object('client_id', it->>'client_id', 'status', st, 'result', res, 'error', err));
  end loop;
  return out;
end $$;

-- Next suggested machine code for a site, e.g. PE31 (continues the global series for that prefix).
create or replace function suggest_machine_code(p_site_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select s.machine_code_prefix || lpad((coalesce(max(nullif(regexp_replace(m.code, '^' || s.machine_code_prefix, ''), '')::int), 0) + 1)::text, 2, '0')
  from sites s left join machines m on m.code ~ ('^' || s.machine_code_prefix || '\d+$')
  where s.id = p_site_id group by s.machine_code_prefix
$$;

revoke all on function device_bootstrap(text), open_person_session(uuid, uuid, text), close_person_session(uuid),
                       set_person_pin(uuid, text), reset_person_pin(uuid), sync_push(jsonb), suggest_machine_code(uuid)
  from public, anon;
grant execute on function device_bootstrap(text), open_person_session(uuid, uuid, text), close_person_session(uuid),
                          set_person_pin(uuid, text), reset_person_pin(uuid), sync_push(jsonb), suggest_machine_code(uuid)
  to authenticated;
