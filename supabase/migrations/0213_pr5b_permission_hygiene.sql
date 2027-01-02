-- 0213 (PR 5B): giving a right and changing a shift are the Owner's; a removed person keeps no role.
-- Before this, anyone with admin.manage could switch any right on (their own included), and a removed person still counted in
-- person_can / current_person_role, and could stay "active" or "Owner".
--   set_person_permission: an Owner's rights are changed only by an Owner; a change that GIVES a right needs an Owner. Taking away stays open to Admins.
--   person_set_shift: only an Owner (this replaces 0148, where the Admin changed shifts and the Owner only looked).
--   With no active Owner yet, an Admin may still do both (the owner_only rule of 0210).
-- Additive and safe to run twice. Rollback: supabase/rollback/0213_rollback.sql.
set lock_timeout = '10s';

create or replace function public.has_owner() returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from people where is_owner and active and deleted_at is null) $$;
revoke execute on function public.has_owner() from public;

create or replace function public.set_person_permission(p_person uuid, p_code text, p_allowed boolean) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare p people; had boolean; gets boolean;
begin
  if not can('admin.manage') then raise exception 'NOT_ALLOWED'; end if;
  select * into p from people where id = p_person and deleted_at is null for update;
  if p.id is null then raise exception 'NOT_FOUND'; end if;
  perform owner_only(p.is_owner);
  -- the right as the role and the person's own switch give it, also for a switched-off person (it counts again when they are back)
  had := p.role = 'admin' or coalesce((select allowed from person_permissions where person_id = p.id and code = p_code),
                                      exists (select 1 from role_permissions where role = p.role and code = p_code));
  gets := p.role = 'admin' or coalesce(p_allowed, exists (select 1 from role_permissions where role = p.role and code = p_code));
  if gets and not had and not caller_is_owner() and has_owner() then raise exception 'OWNER_ONLY (only an Owner gives a right)'; end if;
  if p_allowed is null then delete from person_permissions where person_id = p.id and code = p_code;
  else insert into person_permissions(person_id, code, allowed, updated_by) values (p.id, p_code, p_allowed, current_person_id())
       on conflict (person_id, code) do update set allowed = excluded.allowed, updated_at = now(), updated_by = excluded.updated_by;
  end if;
  return jsonb_build_object('ok', true, 'now', person_can(p.id, p_code));
end $$;

create or replace function public.person_set_shift(p_person uuid, p_shift text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare old text; me uuid := current_person_id();
begin
  if not can('admin.manage') then raise exception 'NOT_ALLOWED'; end if;
  if not caller_is_owner() and has_owner() then raise exception 'OWNER_ONLY (only an Owner changes a shift)'; end if;
  if p_shift is null or p_shift not in ('day', 'night', 'both', 'off') then raise exception 'BAD_SHIFT'; end if;
  select shift into old from people where id = p_person and deleted_at is null;
  if not found then raise exception 'NOT_FOUND'; end if;
  if old is distinct from p_shift then
    update people set shift = p_shift where id = p_person;
    insert into shift_changes(person_id, old_shift, new_shift, changed_by, device_id) values (p_person, old, p_shift, me, (current_device()).id);
  end if;
  return jsonb_build_object('ok', true, 'shift', p_shift, 'old', old);
end $$;

-- a removed person has no right and no role
create or replace function public.person_can(p_person uuid, p_code text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select case when p.role = 'admin' then not (p.is_owner and p_code = 'stock.boxes')   -- the owner only looks
              else coalesce((select pp.allowed from person_permissions pp where pp.person_id = p.id and pp.code = p_code),
                            exists (select 1 from role_permissions rp where rp.role = p.role and rp.code = p_code)) end
  from people p where p.id = p_person and p.active and p.deleted_at is null
$$;
create or replace function public.current_person_role() returns app_role
language sql stable security definer set search_path to 'public' as $$
  select role from people where id = current_person_id() and deleted_at is null
$$;

create or replace function public.people_removed_is_off() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if new.deleted_at is not null then new.active := false; new.is_owner := false; end if;
  return new;
end $$;
drop trigger if exists trg_people_removed_is_off on public.people;
create trigger trg_people_removed_is_off before insert or update on public.people
  for each row execute function public.people_removed_is_off();

-- people removed before this: keep what they had (for the rollback), then switch it off
create table if not exists public.people_removed_0213 (
  person_id uuid primary key, was_active boolean not null, was_owner boolean not null, perms jsonb not null default '[]'::jsonb, at timestamptz not null default now());
alter table public.people_removed_0213 enable row level security;
revoke all on public.people_removed_0213 from public, authenticated;

insert into public.people_removed_0213(person_id, was_active, was_owner, perms)
select p.id, p.active, coalesce(p.is_owner, false),
       coalesce((select jsonb_agg(to_jsonb(pp)) from person_permissions pp where pp.person_id = p.id), '[]'::jsonb)
  from people p
 where p.deleted_at is not null and (p.active or p.is_owner or exists (select 1 from person_permissions pp where pp.person_id = p.id))
on conflict (person_id) do nothing;
delete from person_permissions pp using people p where p.id = pp.person_id and p.deleted_at is not null;
update people set active = false, is_owner = false where deleted_at is not null and (active or is_owner);
update person_sessions s set ended_at = coalesce(s.ended_at, now()), revoked_at = now()
  from people p where p.id = s.person_id and p.deleted_at is not null and s.revoked_at is null;

notify pgrst, 'reload schema';
