-- 0148 (21-12-2026): shift roster, laser operators list, PIN signer credit.
-- 1. people.shift: 'day' (08:00–20:00 IST) | 'night' (20:00–08:00 IST) | 'both' | 'off' (on leave). Existing staff start as 'both',
--    so nobody drops out of any list until the Admin assigns shifts. Changed only through person_set_shift (Admin, never the
--    read-only owner); each change is kept in shift_changes (who changed whose shift, old → new, when).
-- 2. device_bootstrap people carry 'shift' (Quick-Sign chips put the current shift first).
-- 3. laser_snapshot 'operators' = the active laser-role staff (not the owner) with their shift, straight from the server. Issue.tsx
--    used to filter them against boot.people, which on an Admin / Lab device has no laser people → empty "Choose operator…".
-- 4. reading.add / cycle.shutdown / cycle.end payload signed_by (the operator who entered their own PIN on a shared phone) is
--    credited: readings.created_by, cycles.shutdown_by, cycles.ended_by (same rule as cycle.start in 0146: active, not the owner).

-- ── 1. shift roster
alter table public.people add column if not exists shift text not null default 'both';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'people_shift_check') then
    alter table public.people add constraint people_shift_check check (shift in ('day', 'night', 'both', 'off'));
  end if;
end $$;
grant select (shift) on public.people to authenticated;

create table if not exists public.shift_changes (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.people(id),
  old_shift text,
  new_shift text not null,
  changed_by uuid references public.people(id),
  device_id uuid,
  changed_at timestamptz not null default now()
);
create index if not exists shift_changes_person_idx on public.shift_changes(person_id, changed_at desc);
alter table public.shift_changes enable row level security;
drop policy if exists shift_changes_read on public.shift_changes;
create policy shift_changes_read on public.shift_changes for select using (is_device());
grant select on public.shift_changes to authenticated;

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
revoke all on function public.person_set_shift(uuid, text) from public, anon;
grant execute on function public.person_set_shift(uuid, text) to authenticated;

-- ── 2. device_bootstrap: + shift
create or replace function public.device_bootstrap(p_app_version text default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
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
    'server_time', now()
  ) into res;
  return res;
end $function$;

-- ── 3. laser board: the operators a job can be issued to, from the server (any device that opens the laser board)
create or replace function public.laser_snapshot() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if current_person_role()::text = 'polish' then raise exception 'NOT_ALLOWED (laser board: not the polish station)'; end if;
  return laser_snapshot_core() || jsonb_build_object(
    'operators', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'shift', p.shift) order by p.name) from people p
                  where p.active and p.deleted_at is null and p.role = 'laser' and not coalesce(p.is_owner, false)
                    and (p.home_site_id = any(array(select visible_site_ids()))
                         or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = any(array(select visible_site_ids()))))), '[]'::jsonb),
    'machines', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code, 'name', name, 'caps', caps, 'note', note) order by sort_order) from laser_machines where active), '[]'::jsonb),
    'vault', coalesce((select jsonb_object_agg(job_id, jsonb_build_object('pending', np, 'in_vault', nv)) from (
      select i.job_id, count(*) filter (where i.vault_status = 'pending') np, count(*) filter (where i.vault_status = 'in_vault') nv
      from laser_job_inputs i join laser_jobs j on j.id = i.job_id
      where i.vault_status is not null and i.status = 'pending' and j.site_id = any(array(select visible_site_ids())) group by i.job_id) v), '{}'::jsonb),
    'vault_admins', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from people where role = 'admin' and not is_owner and active and deleted_at is null), '[]'::jsonb));
end $$;

-- ── 4. PIN signer credit (after the core save; a replay with the same payload sets the same person)
create or replace function public.signer_after(p_kind text, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare who uuid;
begin
  if p_kind not in ('reading.add', 'cycle.shutdown', 'cycle.end') or coalesce(p->>'signed_by', '') !~* '^[0-9a-f-]{36}$' then return; end if;
  select pe.id into who from people pe where pe.id = (p->>'signed_by')::uuid and pe.active and pe.deleted_at is null and not coalesce(pe.is_owner, false);
  if who is null then return; end if;
  if p_kind = 'reading.add' then update readings set created_by = who where id = nullif(p->>'reading_id', '')::uuid and created_by is distinct from who;
  elsif p_kind = 'cycle.shutdown' then update cycles set shutdown_by = who where id = nullif(p->>'cycle_id', '')::uuid and shutdown_at is not null and shutdown_by is distinct from who;
  else update cycles set ended_by = who where id = nullif(p->>'cycle_id', '')::uuid and status = 'completed' and ended_by is distinct from who;
  end if;
end $$;
revoke all on function public.signer_after(text, jsonb) from public, anon, authenticated;

do $$
declare d text := pg_get_functiondef('public.sync_apply'::regproc); n text;
begin
  if position('signer_after' in d) > 0 then return; end if;
  n := replace(d, 'perform pr3_after(p_kind, p, r);', 'perform pr3_after(p_kind, p, r);' || chr(10) || '  perform signer_after(p_kind, p);');
  if n = d then raise exception '0148: sync_apply not patched'; end if;
  execute n;
end $$;
