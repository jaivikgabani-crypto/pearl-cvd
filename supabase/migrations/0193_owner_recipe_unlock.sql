-- 0193 (owner 29-12-2026): an Owner sees recipe details and gas flows (CH4, N2, CO2, Ar) only after a 6-digit Authenticator code
-- (TOTP, RFC 6238), good for 6 hours on that phone or PC. Everyone else is refused as before. Additive and re-runnable.
--
-- The secret never leaves these tables except once, while the Owner is setting up. No table here has a grant or a policy.
-- Lost phone, run in the Neon SQL editor (never granted to the app):   select public.owner_totp_reset('Name as in People');
--
-- A wrong code RETURNS {ok:false}, it does not raise: an exception would roll back the failure count and there would be no limit.

create table if not exists public.owner_totp (
  person_id     uuid primary key references public.people(id) on delete cascade,
  secret_base32 text not null check (secret_base32 ~ '^[A-Z2-7]{32}$'),
  enrolled_at   timestamptz,
  enabled       boolean not null default false,
  last_step     bigint not null default 0,      -- the newest 30 s step used: a code works once
  fail_count    int not null default 0,
  locked_until  timestamptz
);
create table if not exists public.owner_recipe_unlocks (
  person_id      uuid not null references public.people(id) on delete cascade,
  device_id      uuid not null references public.devices(id) on delete cascade,
  unlocked_at    timestamptz not null,
  unlocked_until timestamptz not null,
  primary key (person_id, device_id)
);
create table if not exists public.owner_totp_audit (
  id        bigint generated always as identity primary key,
  at        timestamptz not null default now(),
  person_id uuid not null references public.people(id) on delete cascade,
  device_id uuid references public.devices(id) on delete set null,
  event     text not null check (event in ('setup', 'unlock', 'lock', 'fail', 'reset'))
);

do $$ declare t text; begin
  foreach t in array array['owner_totp', 'owner_recipe_unlocks', 'owner_totp_audit'] loop
    execute format('alter table public.%I enable row level security', t);   -- no policies: only the functions below
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on table public.%I from anonymous', t); end if;
  end loop;
end $$;

-- ── RFC 6238 ─────────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.totp_base32_decode(p text) returns bytea
language plpgsql immutable strict set search_path = public as $$
declare buf int := 0; bits int := 0; v int; out_ bytea := ''::bytea; c text;
begin
  foreach c in array string_to_array(upper(regexp_replace(p, '[\s=]', '', 'g')), null) loop
    v := strpos('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', c) - 1;
    if v < 0 then raise exception 'BAD_BASE32'; end if;
    buf := ((buf << 5) | v) & 4095; bits := bits + 5;
    if bits >= 8 then bits := bits - 8; out_ := out_ || set_byte('\x00'::bytea, 0, (buf >> bits) & 255); end if;
  end loop;
  return out_;
end $$;

create or replace function public.totp_base32_encode(p bytea) returns text
language plpgsql immutable strict set search_path = public as $$
declare buf int := 0; bits int := 0; out_ text := ''; i int;
begin
  for i in 0 .. length(p) - 1 loop
    buf := ((buf << 8) | get_byte(p, i)) & 4095; bits := bits + 8;
    while bits >= 5 loop bits := bits - 5; out_ := out_ || substr('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', ((buf >> bits) & 31) + 1, 1); end loop;
  end loop;
  if bits > 0 then out_ := out_ || substr('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', ((buf << (5 - bits)) & 31) + 1, 1); end if;
  return out_;
end $$;

-- the code of one 30 s step (HMAC-SHA1, dynamic truncation, last p_digits digits)
create or replace function public.totp_code(p_secret bytea, p_step bigint, p_digits int default 6) returns text
language plpgsql immutable strict set search_path = public as $$
declare h bytea := extensions.hmac(int8send(p_step), p_secret, 'sha1'); o int; n bigint;
begin
  o := get_byte(h, 19) & 15;
  n := ((get_byte(h, o) & 127)::bigint << 24) | (get_byte(h, o + 1)::bigint << 16) | (get_byte(h, o + 2)::bigint << 8) | get_byte(h, o + 3)::bigint;
  return lpad((n % (10 ^ p_digits)::bigint)::text, p_digits, '0');
end $$;

-- ── who ──────────────────────────────────────────────────────────────────────────────────────────────────
-- the signed-in person when they are an active Owner on a working device, else null
create or replace function public.owner_totp_me() returns uuid
language sql stable security definer set search_path = public as $$
  select id from people where id = current_person_id() and is_owner and role = 'admin' and active and deleted_at is null
     and (current_device()).id is not null
$$;

create or replace function public.owner_recipe_unlocked() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from owner_recipe_unlocks u where u.person_id = owner_totp_me() and u.device_id = (current_device()).id and u.unlocked_until > now())
$$;

-- the one place a code is checked: rate limit (5 wrong -> 15 min), ±1 step, never the same step twice. The row is locked.
create or replace function public.owner_totp_check(p_me uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t owner_totp; now_step bigint := floor(extract(epoch from now()) / 30); s bigint; key_ bytea; code_ text := regexp_replace(coalesce(p_code, ''), '\s', '', 'g'); hit bigint; used boolean := false; dev uuid := (current_device()).id;
begin
  select * into t from owner_totp where person_id = p_me for update;
  if t.person_id is null then return jsonb_build_object('ok', false, 'error', 'NOT_ENROLLED'); end if;
  if t.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'LOCKED', 'retry_seconds', ceil(extract(epoch from t.locked_until - now()))::int);
  end if;
  if code_ ~ '^[0-9]{6}$' then
    key_ := totp_base32_decode(t.secret_base32);
    for s in now_step - 1 .. now_step + 1 loop
      if totp_code(key_, s) = code_ then
        if s > t.last_step then hit := s; exit; else used := true; end if;
      end if;
    end loop;
  end if;
  if hit is not null then
    update owner_totp set last_step = hit, fail_count = 0, locked_until = null where person_id = p_me;
    return jsonb_build_object('ok', true);
  end if;
  -- a right code typed twice is no guess: not counted
  if used then return jsonb_build_object('ok', false, 'error', 'CODE_USED'); end if;
  update owner_totp set fail_count = case when t.fail_count >= 4 then 0 else t.fail_count + 1 end,
         locked_until = case when t.fail_count >= 4 then now() + interval '15 minutes' end where person_id = p_me;
  insert into owner_totp_audit(person_id, device_id, event) values (p_me, dev, 'fail');
  if t.fail_count >= 4 then return jsonb_build_object('ok', false, 'error', 'LOCKED', 'retry_seconds', 900); end if;
  return jsonb_build_object('ok', false, 'error', 'BAD_CODE', 'attempts_left', 4 - t.fail_count);
end $$;

create or replace function public.owner_totp_open(p_me uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare till timestamptz := now() + interval '6 hours';
begin
  insert into owner_recipe_unlocks(person_id, device_id, unlocked_at, unlocked_until) values (p_me, (current_device()).id, now(), till)
  on conflict (person_id, device_id) do update set unlocked_at = excluded.unlocked_at, unlocked_until = excluded.unlocked_until;
  return till;
end $$;

-- ── what the app calls ───────────────────────────────────────────────────────────────────────────────────
create or replace function public.owner_totp_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := owner_totp_me(); till timestamptz;
begin
  if me is null then raise exception 'NOT_ALLOWED'; end if;
  select unlocked_until into till from owner_recipe_unlocks where person_id = me and device_id = (current_device()).id and unlocked_until > now();
  return jsonb_build_object('enrolled', exists (select 1 from owner_totp where person_id = me and enabled),
    'unlocked', till is not null, 'unlocked_until', till, 'seconds_left', coalesce(floor(extract(epoch from till - now()))::int, 0));
end $$;

create or replace function public.owner_totp_begin_setup() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := owner_totp_me(); secret text; label text;
begin
  if me is null then raise exception 'NOT_ALLOWED'; end if;
  if exists (select 1 from owner_totp where person_id = me and enabled) then raise exception 'ALREADY_ENROLLED'; end if;
  secret := totp_base32_encode(extensions.gen_random_bytes(20));
  -- the failure count and the wait stay: starting again is not a way round them
  insert into owner_totp(person_id, secret_base32) values (me, secret)
  on conflict (person_id) do update set secret_base32 = excluded.secret_base32, last_step = 0 where not owner_totp.enabled;
  -- percent-encode the name, byte by byte
  select string_agg(case when chr(b) ~ '^[A-Za-z0-9._~-]$' and b < 128 then chr(b) else '%' || upper(lpad(to_hex(b), 2, '0')) end, '' order by i) into label
    from (select i, get_byte(n, i) as b from (select convert_to(trim(name), 'UTF8') as n from people where id = me) x, generate_series(0, length(x.n) - 1) i) y
   where b > 0;
  return jsonb_build_object('secret', secret, 'otpauth_uri',
    'otpauth://totp/Pearl%20CVD:' || coalesce(label, 'Owner') || '?secret=' || secret || '&issuer=Pearl%20CVD');
end $$;

create or replace function public.owner_totp_confirm_setup(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := owner_totp_me(); r jsonb; till timestamptz;
begin
  if me is null then raise exception 'NOT_ALLOWED'; end if;
  if exists (select 1 from owner_totp where person_id = me and enabled) then raise exception 'ALREADY_ENROLLED'; end if;
  r := owner_totp_check(me, p_code);
  if not (r->>'ok')::boolean then return r; end if;
  update owner_totp set enabled = true, enrolled_at = now() where person_id = me;
  till := owner_totp_open(me);
  insert into owner_totp_audit(person_id, device_id, event) values (me, (current_device()).id, 'setup'), (me, (current_device()).id, 'unlock');
  return r || jsonb_build_object('unlocked_until', till);
end $$;

create or replace function public.owner_totp_unlock(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := owner_totp_me(); r jsonb; till timestamptz;
begin
  if me is null then raise exception 'NOT_ALLOWED'; end if;
  if not exists (select 1 from owner_totp where person_id = me and enabled) then return jsonb_build_object('ok', false, 'error', 'NOT_ENROLLED'); end if;
  r := owner_totp_check(me, p_code);
  if not (r->>'ok')::boolean then return r; end if;
  till := owner_totp_open(me);
  insert into owner_totp_audit(person_id, device_id, event) values (me, (current_device()).id, 'unlock');
  return r || jsonb_build_object('unlocked_until', till);
end $$;

create or replace function public.owner_totp_lock() returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := owner_totp_me();
begin
  if me is null then raise exception 'NOT_ALLOWED'; end if;
  delete from owner_recipe_unlocks where person_id = me and device_id = (current_device()).id;
  if found then insert into owner_totp_audit(person_id, device_id, event) values (me, (current_device()).id, 'lock'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- lost phone: the database owner only. The Owner then sets up again.
create or replace function public.owner_totp_reset(p_person_name text) returns text
language plpgsql security definer set search_path = public as $$
declare ids uuid[];
begin
  select array_agg(id) into ids from people where is_owner and deleted_at is null and lower(trim(name)) = lower(trim(p_person_name));
  if ids is null then raise exception 'OWNER_NOT_FOUND: no Owner is named %', p_person_name; end if;
  if cardinality(ids) > 1 then raise exception 'MORE_THAN_ONE_OWNER_WITH_THAT_NAME'; end if;
  delete from owner_recipe_unlocks where person_id = ids[1];
  delete from owner_totp where person_id = ids[1];
  insert into owner_totp_audit(person_id, event) values (ids[1], 'reset');
  return 'Reset. ' || p_person_name || ' can set up the Authenticator again.';
end $$;

-- ── the gate on live telemetry (replaces 0187): the gases and the recipe leave the database only for an unlocked Owner ──
create or replace function public.telemetry_hidden() returns text[]
language sql stable security definer set search_path = public as $$
  select case when owner_recipe_unlocked() then '{}'::text[] else array['ch4', 'n2', 'co2', 'ar'] end
$$;

do $$ declare f text; begin
  foreach f in array array['totp_base32_decode(text)', 'totp_base32_encode(bytea)', 'totp_code(bytea, bigint, int)', 'owner_totp_me()',
      'owner_recipe_unlocked()', 'owner_totp_check(uuid, text)', 'owner_totp_open(uuid)', 'owner_totp_status()', 'owner_totp_begin_setup()',
      'owner_totp_confirm_setup(text)', 'owner_totp_unlock(text)', 'owner_totp_lock()', 'owner_totp_reset(text)', 'telemetry_hidden()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function public.%s from anonymous', f); end if;
  end loop;
end $$;
grant execute on function public.owner_totp_status() to authenticated;
grant execute on function public.owner_totp_begin_setup() to authenticated;
grant execute on function public.owner_totp_confirm_setup(text) to authenticated;
grant execute on function public.owner_totp_unlock(text) to authenticated;
grant execute on function public.owner_totp_lock() to authenticated;
