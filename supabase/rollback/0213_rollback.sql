-- Rollback of 0213: the four functions as they were (0014, 0148, 0149, 0002), the trigger gone, removed people as they were.
-- Sign-ins of removed people that 0213 ended stay ended.
drop trigger if exists trg_people_removed_is_off on public.people;
drop function if exists public.people_removed_is_off();

create or replace function public.set_person_permission(p_person uuid, p_code text, p_allowed boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not can('admin.manage') then raise exception 'NOT_ALLOWED'; end if;
  if p_allowed is null then delete from person_permissions where person_id = p_person and code = p_code;
  else insert into person_permissions(person_id, code, allowed, updated_by) values (p_person, p_code, p_allowed, current_person_id())
       on conflict (person_id, code) do update set allowed = excluded.allowed, updated_at = now(), updated_by = excluded.updated_by;
  end if;
  return jsonb_build_object('ok', true, 'now', person_can(p_person, p_code));
end $$;

create or replace function public.person_set_shift(p_person uuid, p_shift text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare old text; me uuid := current_person_id();
begin
  if not can('admin.manage') then raise exception 'NOT_ALLOWED'; end if;
  if coalesce((select is_owner from people where id = me), false) then raise exception 'NOT_ALLOWED (the owner view is read-only)'; end if;
  if p_shift is null or p_shift not in ('day', 'night', 'both', 'off') then raise exception 'BAD_SHIFT'; end if;
  select shift into old from people where id = p_person and deleted_at is null;
  if not found then raise exception 'NOT_FOUND'; end if;
  if old is distinct from p_shift then
    update people set shift = p_shift where id = p_person;
    insert into shift_changes(person_id, old_shift, new_shift, changed_by, device_id) values (p_person, old, p_shift, me, (current_device()).id);
  end if;
  return jsonb_build_object('ok', true, 'shift', p_shift, 'old', old);
end $$;

create or replace function public.person_can(p_person uuid, p_code text) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select case when p.role = 'admin' then not (p.is_owner and p_code = 'stock.boxes')
              else coalesce((select pp.allowed from person_permissions pp where pp.person_id = p.id and pp.code = p_code),
                            exists (select 1 from role_permissions rp where rp.role = p.role and rp.code = p_code)) end
  from people p where p.id = p_person and p.active
$$;
create or replace function public.current_person_role() returns app_role
language sql stable security definer set search_path = public as $$
  select role from people where id = current_person_id()
$$;
drop function if exists public.has_owner();

do $r$ begin
  if to_regclass('public.people_removed_0213') is null then return; end if;
  update people p set active = b.was_active, is_owner = b.was_owner from public.people_removed_0213 b where b.person_id = p.id;
  insert into person_permissions
  select (jsonb_populate_record(null::person_permissions, x)).* from public.people_removed_0213 b, jsonb_array_elements(b.perms) x
  on conflict (person_id, code) do nothing;
  drop table public.people_removed_0213;
end $r$;

delete from public._migrations where name = '0213_pr5b_permission_hygiene.sql';
notify pgrst, 'reload schema';
