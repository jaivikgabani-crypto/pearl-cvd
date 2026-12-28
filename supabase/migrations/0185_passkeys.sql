-- 0185 · Biometric sign-in and sign-off (passkeys: Face ID / Fingerprint), PERSONAL PHONES ONLY (PR 163)
--
-- The database cannot check an ECDSA signature, so the app's server routes (api/passkey/*) do that and then call the functions here.
-- A signed-in phone can call any function it is granted, so the two that trust a checked signature (passkey_register, passkey_auth) also
-- need a key only the server has: the Worker secret PASSKEY_SERVER_KEY. Only its SHA-256 is stored here.
-- Go live, once, in the Neon SQL editor (as the database owner), with the same value as the Worker secret (32+ random characters):
--     select public.passkey_set_server_key('<value of PASSKEY_SERVER_KEY>');
-- Until that is done passkey_status() says "not armed" and no phone shows anything about biometrics.

create table if not exists public.person_passkeys (
  id              uuid primary key default gen_random_uuid(),
  person_id       uuid not null references public.people(id),
  device_id       uuid not null references public.devices(id),
  credential_id   text not null unique check (credential_id ~ '^[A-Za-z0-9_-]+$' and length(credential_id) between 16 and 1400),
  public_key_spki text not null check (public_key_spki ~ '^[A-Za-z0-9_-]{100,200}$'),
  alg             int  not null default -7 check (alg = -7),          -- ES256 (P-256) only
  sign_count      bigint not null default 0 check (sign_count >= 0),
  label           text check (length(label) <= 80),
  created_at      timestamptz not null default now(),
  last_used_at    timestamptz,
  revoked_at      timestamptz
);
-- one working passkey per person per phone; setting it up again replaces the old one
create unique index if not exists person_passkeys_one_live on public.person_passkeys (device_id, person_id) where revoked_at is null;
create index if not exists person_passkeys_person on public.person_passkeys (person_id);

create table if not exists public.webauthn_challenges (
  challenge  text primary key,
  person_id  uuid not null references public.people(id),
  device_id  uuid not null references public.devices(id),
  purpose    text not null check (purpose in ('register', 'auth')),
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists webauthn_challenges_expiry on public.webauthn_challenges (expires_at);
create index if not exists webauthn_challenges_device on public.webauthn_challenges (device_id, purpose);

create table if not exists public.passkey_server_key (
  id         boolean primary key default true check (id),             -- one row
  key_sha256 text not null,
  set_at     timestamptz not null default now()
);

alter table public.person_passkeys     enable row level security;
alter table public.webauthn_challenges enable row level security;    -- no policies: only the functions below
alter table public.passkey_server_key  enable row level security;    -- no policies: only the functions below

do $$ declare t text; begin
  foreach t in array array['person_passkeys', 'webauthn_challenges', 'passkey_server_key'] loop
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on table public.%I from anonymous', t); end if;
  end loop;
end $$;
-- read only, like person_sessions: the phone its own, an admin all
grant select on public.person_passkeys to authenticated;
drop policy if exists person_passkeys_read on public.person_passkeys;
create policy person_passkeys_read on public.person_passkeys for select to authenticated
  using (device_id = (current_device()).id or has_role('admin'));

-- ── internal ─────────────────────────────────────────────────────────────────────────────────────────────
-- the calling phone, only when it is a personal phone whose person may still use it
create or replace function public.passkey_device() returns public.devices
language plpgsql stable security definer set search_path = public as $$
declare d devices;
begin
  d := current_device();
  if d.id is null then raise exception 'NOT_A_DEVICE'; end if;
  if d.mode is distinct from 'personal' or d.person_id is null then raise exception 'NOT_PERSONAL_DEVICE'; end if;
  if not exists (select 1 from people p where p.id = d.person_id and p.active and p.deleted_at is null and device_allows(d, p)) then
    raise exception 'PERSON_NOT_ALLOWED_ON_DEVICE'; end if;
  return d;
end $$;

create or replace function public.passkey_check_server(p_key text) returns void
language plpgsql stable security definer set search_path = public as $$
declare h text;
begin
  select key_sha256 into h from passkey_server_key;
  if h is null then raise exception 'PASSKEY_NOT_CONFIGURED'; end if;
  if p_key is null or encode(sha256(convert_to(p_key, 'UTF8')), 'hex') <> h then raise exception 'PASSKEY_SERVER_ONLY'; end if;
end $$;

-- run by the database owner only (never granted)
create or replace function public.passkey_set_server_key(p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if length(coalesce(p_key, '')) < 32 then raise exception 'KEY_TOO_SHORT (32 characters or more)'; end if;
  insert into passkey_server_key(id, key_sha256) values (true, encode(sha256(convert_to(p_key, 'UTF8')), 'hex'))
  on conflict (id) do update set key_sha256 = excluded.key_sha256, set_at = now();
end $$;

-- one use, not expired, made for this phone, this person and this purpose
create or replace function public.passkey_use_challenge(p_challenge text, p_device uuid, p_person uuid, p_purpose text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update webauthn_challenges set used_at = now()
   where challenge = p_challenge and device_id = p_device and person_id = p_person and purpose = p_purpose
     and used_at is null and expires_at > now();
  if not found then raise exception 'BAD_CHALLENGE'; end if;
end $$;

-- ── called by the phone or the server routes ─────────────────────────────────────────────────────────────
-- what a phone needs to know; a shared phone learns only that it is not one for biometrics
create or replace function public.passkey_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d devices;
begin
  d := current_device();
  if d.id is null then raise exception 'NOT_A_DEVICE'; end if;
  if d.mode is distinct from 'personal' or d.person_id is null then
    return jsonb_build_object('eligible', false, 'armed', false, 'credentials', '[]'::jsonb); end if;
  return jsonb_build_object('eligible', true, 'armed', exists (select 1 from passkey_server_key), 'person_id', d.person_id, 'device_id', d.id,
    'credentials', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'credential_id', k.credential_id, 'public_key_spki', k.public_key_spki,
        'sign_count', k.sign_count, 'label', k.label, 'created_at', k.created_at, 'last_used_at', k.last_used_at))
      from person_passkeys k where k.device_id = d.id and k.person_id = d.person_id and k.revoked_at is null), '[]'::jsonb));
end $$;

-- the challenge is made here (never chosen by the caller), 5 minutes, one use. Registering needs the person signed in (PIN) on this phone.
create or replace function public.passkey_challenge(p_purpose text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d devices; c text; who people;
begin
  d := passkey_device();
  if p_purpose is null or p_purpose not in ('register', 'auth') then raise exception 'BAD_PURPOSE'; end if;
  if p_purpose = 'register' and current_person_id() is distinct from d.person_id then raise exception 'SIGN_IN_FIRST'; end if;
  delete from webauthn_challenges where expires_at < now() - interval '1 day';
  if (select count(*) from webauthn_challenges where device_id = d.id and used_at is null and expires_at > now()) >= 40 then
    raise exception 'TOO_MANY_CHALLENGES (wait 5 minutes or use the PIN)'; end if;
  c := rtrim(translate(encode(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=');
  insert into webauthn_challenges(challenge, person_id, device_id, purpose, expires_at)
  values (c, d.person_id, d.id, p_purpose, now() + interval '5 minutes');
  select * into who from people where id = d.person_id;
  return jsonb_build_object('challenge', c, 'person_id', d.person_id, 'person_name', who.name);
end $$;

-- the public key to check a signature against (this phone's own, not switched off)
create or replace function public.passkey_material(p_credential_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d devices; k person_passkeys;
begin
  d := passkey_device();
  select * into k from person_passkeys where credential_id = p_credential_id and device_id = d.id and person_id = d.person_id and revoked_at is null;
  if k.id is null then raise exception 'PASSKEY_UNKNOWN'; end if;
  return jsonb_build_object('public_key_spki', k.public_key_spki, 'sign_count', k.sign_count);
end $$;

create or replace function public.passkey_register(p_server_key text, p_challenge text, p_credential_id text, p_public_key_spki text,
  p_sign_count bigint, p_label text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d devices; k person_passkeys;
begin
  perform passkey_check_server(p_server_key);
  d := passkey_device();
  if current_person_id() is distinct from d.person_id then raise exception 'SIGN_IN_FIRST'; end if;
  perform passkey_use_challenge(p_challenge, d.id, d.person_id, 'register');
  update person_passkeys set revoked_at = now() where device_id = d.id and person_id = d.person_id and revoked_at is null;
  insert into person_passkeys(person_id, device_id, credential_id, public_key_spki, sign_count, label)
  values (d.person_id, d.id, p_credential_id, p_public_key_spki, p_sign_count, left(nullif(trim(p_label), ''), 80))
  returning * into k;
  return jsonb_build_object('id', k.id, 'credential_id', k.credential_id, 'public_key_spki', k.public_key_spki, 'sign_count', k.sign_count,
    'label', k.label, 'created_at', k.created_at, 'person_id', k.person_id, 'device_id', k.device_id);
end $$;

-- after the server checked the signature: opens the same 12 h person session as a PIN sign-in
create or replace function public.passkey_auth(p_server_key text, p_challenge text, p_credential_id text, p_sign_count bigint, p_session_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d devices; k person_passkeys; who people;
begin
  perform passkey_check_server(p_server_key);
  d := passkey_device();
  perform passkey_use_challenge(p_challenge, d.id, d.person_id, 'auth');
  select * into k from person_passkeys where credential_id = p_credential_id and device_id = d.id and person_id = d.person_id and revoked_at is null for update;
  if k.id is null then raise exception 'PASSKEY_UNKNOWN'; end if;
  -- the counter only goes up; phones that keep no counter (iPhone) always send 0
  if p_sign_count is null or (not (p_sign_count = 0 and k.sign_count = 0) and p_sign_count <= k.sign_count) then raise exception 'SIGN_COUNT_REPLAY'; end if;
  select * into who from people where id = d.person_id;
  insert into person_sessions(id, person_id, device_id, expires_at)
  values (p_session_id, d.person_id, d.id, now() + interval '12 hours')
  on conflict (id) do nothing;
  update person_passkeys set sign_count = p_sign_count, last_used_at = now() where id = k.id;
  return jsonb_build_object('ok', true, 'person_id', who.id, 'role', who.role, 'expires_at', now() + interval '12 hours');
end $$;

-- switching off only takes access away, so no server key: the person on their own phone, or an admin
create or replace function public.passkey_revoke(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d devices; me uuid := current_person_id(); k person_passkeys;
begin
  d := current_device();
  if d.id is null then raise exception 'NOT_A_DEVICE'; end if;
  if me is null then raise exception 'SIGN_IN_FIRST'; end if;
  select * into k from person_passkeys where id = p_id;
  if k.id is null or not (has_role('admin') or (k.device_id = d.id and k.person_id = me)) then raise exception 'PASSKEY_UNKNOWN'; end if;
  update person_passkeys set revoked_at = now() where id = k.id and revoked_at is null;
end $$;

-- a phone given to someone else, made shared, or removed loses its passkeys (they do not come back if it is changed back)
create or replace function public.passkey_device_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update person_passkeys set revoked_at = now()
   where device_id = new.id and revoked_at is null
     and (new.mode is distinct from 'personal' or person_id is distinct from new.person_id or new.deleted_at is not null);
  return new;
end $$;
drop trigger if exists passkey_device_changed on public.devices;
create trigger passkey_device_changed after update of mode, person_id, deleted_at on public.devices
  for each row execute function public.passkey_device_changed();

-- ── rights: everything closed, then only what a signed-in phone may call
do $$ declare f record; begin
  for f in select p.oid::regprocedure fn, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'passkey\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f.fn);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function %s from anonymous', f.fn); end if;
    if f.proname in ('passkey_status', 'passkey_challenge', 'passkey_material', 'passkey_register', 'passkey_auth', 'passkey_revoke') then
      execute format('grant execute on function %s to authenticated', f.fn); end if;
  end loop;
end $$;
