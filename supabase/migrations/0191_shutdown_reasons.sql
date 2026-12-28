-- 0191 (owner 28-12-2026): Admin → Shutdown reasons. An Admin or the Owner adds a reason, renames it, changes its short code, or switches it off.
-- A reason is never deleted: old cycles keep pointing at it, and everything that reads history looks it up whether it is on or off.
-- floor_snapshot() already offers only the active ones (since 0007); added here: the name of the reason of a stopped, not yet resulted cycle, so
-- it still reads when that reason has been switched off meanwhile. Safe to run again. Run it before the app of this PR.
set local lock_timeout = '10s';

create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0191: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch('public.floor_snapshot()', '''shutdown_reason''', $q$'shutdown_note', c.shutdown_note, $q$,
$q$'shutdown_note', c.shutdown_note, 'shutdown_reason', (select cr.name from closure_reasons cr where cr.id = c.shutdown_reason_id), $q$);

-- p_id null = a new reason (p_name required). Otherwise only what is given changes: p_name, p_code ('' clears it), p_active.
create or replace function public.closure_reason_save(p_id uuid default null, p_name text default null, p_code text default null, p_active boolean default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare who uuid := current_person_id(); nm text := nullif(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), '');
  cd text := nullif(btrim(coalesce(p_code, '')), ''); r closure_reasons;
begin
  if not exists (select 1 from people where id = who and active and deleted_at is null and (role = 'admin' or is_owner)) then
    raise exception 'ADMIN_ONLY (only an Admin or the Owner changes the shutdown reasons)'; end if;
  if p_name is not null and nm is null then raise exception 'REASON_NAME_REQUIRED (type the name of the reason)'; end if;
  if p_id is null and nm is null then raise exception 'REASON_NAME_REQUIRED (type the name of the reason)'; end if;
  if length(nm) > 80 then raise exception 'REASON_NAME_TOO_LONG (80 letters at most)'; end if;
  if length(cd) > 20 then raise exception 'REASON_CODE_TOO_LONG (the short code is 20 letters at most)'; end if;
  perform pg_advisory_xact_lock(hashtext('closure_reasons'));   -- two phones cannot add the same name at once
  if nm is not null and exists (select 1 from closure_reasons x where lower(btrim(x.name)) = lower(nm) and x.id is distinct from p_id) then
    raise exception 'REASON_NAME_TAKEN (there is already a reason called %)', nm; end if;
  if p_id is null then
    insert into closure_reasons(code, name, active, created_by, updated_by) values (cd, nm, coalesce(p_active, true), who, who) returning * into r;
  else
    update closure_reasons set name = coalesce(nm, name), code = case when p_code is null then code else cd end, active = coalesce(p_active, active), updated_by = who
     where id = p_id returning * into r;
    if r.id is null then raise exception 'UNKNOWN_REASON (this reason is not there any more)'; end if;
  end if;
  return jsonb_build_object('id', r.id, 'name', r.name, 'code', r.code, 'active', r.active);
end $$;

revoke all on function public.closure_reason_save(uuid, text, text, boolean) from public;
do $$
declare r text;
begin
  foreach r in array array['authenticated', 'anonymous'] loop
    if exists (select 1 from pg_roles where rolname = r) and has_function_privilege(r, 'public.floor_snapshot()', 'execute') then
      execute format('grant execute on function public.closure_reason_save(uuid, text, text, boolean) to %I', r); end if;
  end loop;
end $$;

insert into closure_reasons(code, name) values ('DBTASD', 'DB Trip Auto Shut Down') on conflict (name) do nothing;
