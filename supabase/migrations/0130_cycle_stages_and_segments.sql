-- 0130 (owner 19-12-2026, PR #2): cycle SOP stages, leak tests, methane segments, heat treatment, admin overrides.
--  cycle_stages: SOP steps (pre-growth: chamber load, condition check + fixes, H2 / O-ring / plasma, O2 treatment; post-cooldown:
--    chamber open photo, back-side carbon cleaning; after the result: submit to vault / laser). Before cycle.start they belong to the
--    machine (cycle_id null) and are linked to the cycle when it starts. Action 'cycle.stage'.
--  cycle_leak_tests: 3-lap +0.0010 Torr stopwatch, phase pre / post, PASS / FAIL. Action 'leak.test'.
--  cycle_segments: active methane time. cycle.start opens segment 1 (= start_at, locked), 'cycle.stop' closes the open one,
--    'cycle.resume' opens the next, shut down closes the last. Deposition hours = Σ(end − start) of the methane segments.
--  cycle_heat_treatments: PE15 heat treatment rounds + stressmeter check until Pass. Action 'heat.round'.
--  admin_overrides: immutable log (admin, not the owner; PIN + reason) of start/shut-down time edits, skipped SOP steps, backlog mode.
--    Action 'admin.override'.
-- All saves are online-only through sync_push (sync_apply_core); every function is idempotent on its id.
-- Batch-sign (owner 19-12-2026): one operator ticks several steps and signs once (one PIN, one sync_push); 'signed_by' is that person.

create table if not exists cycle_stages (
  id uuid primary key, site_id uuid not null references sites(id), machine_id uuid not null references machines(id),
  cycle_id uuid references cycles(id), batch_id uuid references batches(id),
  stage text not null check (stage in ('chamber_load', 'condition_check', 'change_moly', 'change_pieces', 'interchange', 'h2_run', 'oring',
    'plasma_on', 'plasma_off', 'maintenance_transfer', 'o2_treatment', 'chamber_open', 'backside_clean', 'submit_vault', 'submit_laser')),
  result text check (result in ('pass', 'fail', 'done')), data jsonb not null default '{}'::jsonb, note text,
  at timestamptz not null, person_id uuid references people(id));
select app_std_table('cycle_stages');
create index if not exists cycle_stages_cycle on cycle_stages(cycle_id, at);
create index if not exists cycle_stages_machine on cycle_stages(machine_id, at) where cycle_id is null;

create table if not exists cycle_leak_tests (
  id uuid primary key, site_id uuid not null references sites(id), machine_id uuid not null references machines(id),
  cycle_id uuid references cycles(id), batch_id uuid references batches(id), phase text not null check (phase in ('pre', 'post')),
  start_torr numeric not null, end_torr numeric, laps numeric[] not null default '{}', total_s numeric,
  result text not null check (result in ('pass', 'fail')), started_at timestamptz, at timestamptz not null, note text, person_id uuid references people(id));
select app_std_table('cycle_leak_tests');
create index if not exists cycle_leak_tests_cycle on cycle_leak_tests(cycle_id, at);
create index if not exists cycle_leak_tests_machine on cycle_leak_tests(machine_id, at);

create table if not exists cycle_segments (
  id uuid primary key default gen_random_uuid(), cycle_id uuid not null references cycles(id), seq int not null,
  kind text not null default 'methane' check (kind in ('methane')), start_at timestamptz not null, end_at timestamptz,
  end_reason text check (end_reason in ('stop', 'shutdown')), note text, resume_note text, person_id uuid references people(id),
  unique (cycle_id, seq), check (end_at is null or end_at >= start_at));
select app_std_table('cycle_segments');

create table if not exists cycle_heat_treatments (
  id uuid primary key, site_id uuid not null references sites(id), cycle_id uuid not null references cycles(id), batch_id uuid references batches(id),
  round int not null, furnace text not null default 'PE15', result text not null check (result in ('pass', 'fail')), note text,
  at timestamptz not null, person_id uuid references people(id));
select app_std_table('cycle_heat_treatments');
create index if not exists cycle_heat_treatments_cycle on cycle_heat_treatments(cycle_id, round);

create table if not exists admin_overrides (
  id uuid primary key, site_id uuid references sites(id), kind text not null check (kind in ('start_at', 'shutdown_at', 'skip_step', 'backlog')),
  machine_id uuid references machines(id), cycle_id uuid references cycles(id), field text, old_value jsonb, new_value jsonb,
  reason text not null check (length(trim(reason)) > 0), at timestamptz not null, person_id uuid not null references people(id),
  device_id uuid, created_at timestamptz not null default now());
create index if not exists admin_overrides_at on admin_overrides(at desc);
create or replace function admin_overrides_immutable() returns trigger language plpgsql as $$
begin raise exception 'ADMIN_OVERRIDES_IMMUTABLE (the override log cannot be changed)'; end $$;
drop trigger if exists trg_admin_overrides_immutable on admin_overrides;
create trigger trg_admin_overrides_immutable before update or delete on admin_overrides for each row execute function admin_overrides_immutable();

do $$ declare t text; begin
  foreach t in array array['cycle_stages', 'cycle_leak_tests', 'cycle_segments', 'cycle_heat_treatments', 'admin_overrides'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

-- deposition hours: Σ methane segments; a cycle without segments (started before 0130) counts start → shut down / end / now
create or replace function cycle_deposition_hours(cid uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select round(coalesce(
    (select sum(extract(epoch from (coalesce(s.end_at, c.shutdown_at, c.end_at, now()) - s.start_at))) / 3600 from cycle_segments s where s.cycle_id = c.id and s.kind = 'methane'),
    extract(epoch from (coalesce(c.shutdown_at, c.end_at, now()) - c.start_at)) / 3600)::numeric, 3)
  from cycles c where c.id = cid $$;
revoke all on function cycle_deposition_hours(uuid) from public, anon;
grant execute on function cycle_deposition_hours(uuid) to authenticated;

-- cycles → segments: open segment 1 at start (and link the machine's pre-growth steps); follow start / shut-down time changes
create or replace function cycle_segments_sync() returns trigger language plpgsql security definer set search_path = public as $$
declare last_end timestamptz;
begin
  if tg_op = 'INSERT' then
    if new.kodllin_id is null and new.status = 'running' and new.start_at is not null then
      insert into cycle_segments(cycle_id, seq, start_at, person_id) values (new.id, 1, new.start_at, new.started_by) on conflict do nothing;
      select max(end_at) into last_end from cycles where machine_id = new.machine_id and id <> new.id and deleted_at is null;
      update cycle_stages set cycle_id = new.id, batch_id = coalesce(batch_id, new.batch_id)
       where machine_id = new.machine_id and cycle_id is null and at > coalesce(last_end, '-infinity');
      update cycle_leak_tests set cycle_id = new.id, batch_id = coalesce(batch_id, new.batch_id)
       where machine_id = new.machine_id and cycle_id is null and phase = 'pre' and at > coalesce(last_end, '-infinity');
    end if;
    return new;
  end if;
  if new.start_at is distinct from old.start_at then update cycle_segments set start_at = new.start_at where cycle_id = new.id and seq = 1; end if;
  if new.shutdown_at is not null and old.shutdown_at is null then
    update cycle_segments set end_at = greatest(start_at, new.shutdown_at), end_reason = 'shutdown' where cycle_id = new.id and end_at is null;
  elsif new.shutdown_at is not null and new.shutdown_at is distinct from old.shutdown_at then
    update cycle_segments set end_at = greatest(start_at, new.shutdown_at) where cycle_id = new.id and end_reason = 'shutdown';
  end if;
  return new;
end $$;
drop trigger if exists trg_cycle_segments on cycles;
create trigger trg_cycle_segments after insert or update of start_at, shutdown_at on cycles for each row execute function cycle_segments_sync();
-- cycles running now get their segment 1 (no stop / resume known before today)
insert into cycle_segments(cycle_id, seq, start_at, person_id)
select c.id, 1, c.start_at, c.started_by from cycles c where c.status = 'running' and c.deleted_at is null and c.start_at is not null
  and not exists (select 1 from cycle_segments s where s.cycle_id = c.id);
update cycle_segments s set end_at = greatest(s.start_at, c.shutdown_at), end_reason = 'shutdown' from cycles c
 where c.id = s.cycle_id and c.shutdown_at is not null and s.end_at is null;

create or replace function is_plain_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select p.role = 'admin' and not p.is_owner from people p where p.id = current_person_id()), false) $$;

-- the machine's running cycle, or the one named in p (cycle_id)
create or replace function sop_cycle(p jsonb) returns cycles language sql stable security definer set search_path = public as $$
  select c.* from cycles c where c.id = coalesce(nullif(p->>'cycle_id', '')::uuid,
    (select cycle_id from machine_state where machine_id = nullif(p->>'machine_id', '')::uuid)) $$;

create or replace function cycle_stage_add(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare sid uuid := coalesce(nullif(p->>'stage_id', '')::uuid, gen_random_uuid()); m machines; c cycles; v_stage text := p->>'stage';
begin
  if exists (select 1 from cycle_stages where id = sid) then return jsonb_build_object('stage_id', sid, 'already', true); end if;
  if v_stage in ('chamber_open', 'backside_clean', 'submit_vault', 'submit_laser') then
    c := sop_cycle(p); if c.id is null then raise exception 'CYCLE_NOT_FOUND'; end if;
    if v_stage in ('chamber_open', 'backside_clean') and c.shutdown_at is null then raise exception 'NOT_SHUT_DOWN (shut the cycle down first)'; end if;
    if v_stage like 'submit_%' and not exists (select 1 from cycle_heat_treatments h where h.cycle_id = c.id and h.result = 'pass')
       and not is_plain_admin() then raise exception 'STRESS_NOT_PASSED (heat treatment until the stressmeter shows Pass)'; end if;
  end if;
  select * into m from machines where id = coalesce(nullif(p->>'machine_id', '')::uuid, c.machine_id);
  if m.id is null then raise exception 'MACHINE_NOT_FOUND'; end if;
  if v_stage = 'interchange' and jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) = 0 then raise exception 'PHOTO_REQUIRED (the updated plotting photo)'; end if;
  if v_stage = 'chamber_open' and jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) = 0 then raise exception 'PHOTO_REQUIRED (the stage condition photo)'; end if;
  insert into cycle_stages(id, site_id, machine_id, cycle_id, batch_id, stage, result, data, note, at, person_id, device_id)
  values (sid, m.site_id, m.id, c.id, coalesce(nullif(p->>'batch_id', '')::uuid, c.batch_id), v_stage, nullif(p->>'result', ''),
          coalesce(p->'data', '{}'::jsonb), nullif(trim(p->>'note'), ''), p_at, coalesce((select pe.id from people pe where pe.id = nullif(p->>'signed_by', '')::uuid and pe.active), current_person_id()), (current_device()).id);
  -- the updated plotting photo after pieces are interchanged is the batch's plotting photo (shown with the batch); others stay on the step
  if v_stage = 'interchange' and nullif(p->>'batch_id', '') is not null then perform floor_add_photos(p->'photos', m.site_id, 'batch', (p->>'batch_id')::uuid, 'plotting');
  else perform floor_add_photos(p->'photos', m.site_id, 'cycle_stage', sid, v_stage); end if;
  return jsonb_build_object('stage_id', sid, 'machine', m.code, 'stage', v_stage);
end $$;

create or replace function cycle_leak_test(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := coalesce(nullif(p->>'test_id', '')::uuid, gen_random_uuid()); m machines; c cycles; v_phase text := p->>'phase'; laps numeric[];
begin
  if exists (select 1 from cycle_leak_tests where id = tid) then return jsonb_build_object('test_id', tid, 'already', true); end if;
  if v_phase = 'post' then c := sop_cycle(p); if c.id is null or c.shutdown_at is null then raise exception 'NOT_SHUT_DOWN (post-leak test is after shut down)'; end if; end if;
  select * into m from machines where id = coalesce(nullif(p->>'machine_id', '')::uuid, c.machine_id);
  if m.id is null then raise exception 'MACHINE_NOT_FOUND'; end if;
  if jnum(p, 'start_torr') is null then raise exception 'START_TORR_REQUIRED'; end if;
  select coalesce(array_agg(x::numeric), '{}') into laps from jsonb_array_elements_text(coalesce(p->'laps', '[]'::jsonb)) x;
  if p->>'result' = 'pass' and cardinality(laps) <> 3 then raise exception 'THREE_LAPS_NEEDED (a pass needs all 3 laps)'; end if;
  insert into cycle_leak_tests(id, site_id, machine_id, cycle_id, batch_id, phase, start_torr, end_torr, laps, total_s, result, started_at, at, note, person_id, device_id)
  values (tid, m.site_id, m.id, c.id, coalesce(nullif(p->>'batch_id', '')::uuid, c.batch_id), v_phase, jnum(p, 'start_torr'),
          jnum(p, 'start_torr') + 0.001 * cardinality(laps), laps, (select sum(x) from unnest(laps) x), p->>'result',
          nullif(p->>'started_at', '')::timestamptz, p_at, nullif(trim(p->>'note'), ''), coalesce((select pe.id from people pe where pe.id = nullif(p->>'signed_by', '')::uuid and pe.active), current_person_id()), (current_device()).id);
  return jsonb_build_object('test_id', tid, 'machine', m.code, 'phase', v_phase, 'result', p->>'result');
end $$;

-- accidental stop: close the open methane segment; resume: open the next one (never blocked, commonly ≤ 40 h)
create or replace function cycle_stop(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c cycles := sop_cycle(p); v_at timestamptz := coalesce(nullif(p->>'at', '')::timestamptz, p_at); s cycle_segments;
begin
  if c.id is null or c.status <> 'running' then raise exception 'CYCLE_NOT_RUNNING'; end if;
  if c.shutdown_at is not null then raise exception 'ALREADY_SHUT_DOWN'; end if;
  select * into s from cycle_segments where cycle_id = c.id and end_at is null order by seq desc limit 1;
  if s.id is null then return jsonb_build_object('cycle_id', c.id, 'already', true); end if;
  if v_at < s.start_at or v_at > now() + interval '5 minutes' then raise exception 'BAD_STOP_TIME'; end if;
  update cycle_segments set end_at = v_at, end_reason = 'stop', note = nullif(trim(p->>'note'), '') where id = s.id;
  return jsonb_build_object('cycle_id', c.id, 'stopped_at', v_at, 'segment', s.seq);
end $$;
create or replace function cycle_resume(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c cycles := sop_cycle(p); v_at timestamptz := coalesce(nullif(p->>'at', '')::timestamptz, p_at); last cycle_segments;
begin
  if c.id is null or c.status <> 'running' then raise exception 'CYCLE_NOT_RUNNING'; end if;
  if c.shutdown_at is not null then raise exception 'ALREADY_SHUT_DOWN'; end if;
  select * into last from cycle_segments where cycle_id = c.id order by seq desc limit 1;
  if last.id is not null and last.end_at is null then return jsonb_build_object('cycle_id', c.id, 'already', true); end if;
  if last.id is not null and v_at < last.end_at then raise exception 'RESUME_BEFORE_STOP'; end if;
  insert into cycle_segments(cycle_id, seq, start_at, resume_note, person_id) values (c.id, coalesce(last.seq, 0) + 1, v_at, nullif(trim(p->>'note'), ''), current_person_id());
  return jsonb_build_object('cycle_id', c.id, 'resumed_at', v_at, 'segment', coalesce(last.seq, 0) + 1);
end $$;

create or replace function heat_round(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare hid uuid := coalesce(nullif(p->>'round_id', '')::uuid, gen_random_uuid()); c cycles := sop_cycle(p); n int;
begin
  if exists (select 1 from cycle_heat_treatments where id = hid) then return jsonb_build_object('round_id', hid, 'already', true); end if;
  if c.id is null then raise exception 'CYCLE_NOT_FOUND'; end if;
  if c.status <> 'completed' then raise exception 'RESULT_FIRST (enter the result before heat treatment)'; end if;
  if p->>'result' not in ('pass', 'fail') then raise exception 'STRESS_RESULT_REQUIRED'; end if;
  if exists (select 1 from cycle_heat_treatments where cycle_id = c.id and result = 'pass') then raise exception 'STRESS_ALREADY_PASSED'; end if;
  select coalesce(max(round), 0) + 1 into n from cycle_heat_treatments where cycle_id = c.id;
  insert into cycle_heat_treatments(id, site_id, cycle_id, batch_id, round, furnace, result, note, at, person_id, device_id)
  values (hid, c.site_id, c.id, c.batch_id, n, coalesce(nullif(trim(p->>'furnace'), ''), 'PE15'), p->>'result', nullif(trim(p->>'note'), ''), p_at, current_person_id(), (current_device()).id);
  return jsonb_build_object('round_id', hid, 'round', n, 'result', p->>'result');
end $$;

-- admin (not the owner): change a locked time, skip a blocked step or enter old cycles; always with a reason, logged for good
create or replace function admin_override(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_oid uuid := coalesce(nullif(p->>'override_id', '')::uuid, gen_random_uuid()); v_kind text := p->>'kind'; c cycles; m machines;
        v_reason text := nullif(trim(p->>'reason'), ''); v_new timestamptz; v_old jsonb;
begin
  if exists (select 1 from admin_overrides where id = v_oid) then return jsonb_build_object('override_id', v_oid, 'already', true); end if;
  if not is_plain_admin() then raise exception 'ADMIN_ONLY (an admin, not the owner, makes overrides)'; end if;
  if v_reason is null then raise exception 'REASON_REQUIRED (one line: why)'; end if;
  c := sop_cycle(p);
  select * into m from machines where id = coalesce(nullif(p->>'machine_id', '')::uuid, c.machine_id);
  if v_kind = 'start_at' then
    if c.id is null then raise exception 'CYCLE_NOT_FOUND'; end if;
    v_new := (p->>'value')::timestamptz; v_old := to_jsonb(c.start_at);
    if v_new > now() then raise exception 'START_IN_FUTURE'; end if;
    if c.shutdown_at is not null and v_new >= c.shutdown_at then raise exception 'START_AFTER_SHUTDOWN'; end if;
    update cycles set start_at = v_new where id = c.id;
    update machine_state set since = v_new where machine_id = c.machine_id and cycle_id = c.id;
  elsif v_kind = 'shutdown_at' then
    if c.id is null or c.shutdown_at is null then raise exception 'NOT_SHUT_DOWN'; end if;
    v_new := (p->>'value')::timestamptz; v_old := to_jsonb(c.shutdown_at);
    if v_new <= c.start_at or v_new > now() + interval '5 minutes' then raise exception 'BAD_SHUTDOWN_TIME'; end if;
    update cycles set shutdown_at = v_new, end_at = case when end_at is not null then v_new else end_at end where id = c.id;
  elsif v_kind not in ('skip_step', 'backlog') then raise exception 'BAD_OVERRIDE_KIND';
  end if;
  insert into admin_overrides(id, site_id, kind, machine_id, cycle_id, field, old_value, new_value, reason, at, person_id, device_id)
  values (v_oid, coalesce(m.site_id, c.site_id), v_kind, m.id, c.id, nullif(p->>'field', ''), v_old, coalesce(to_jsonb(v_new), p->'value'),
          v_reason, p_at, current_person_id(), (current_device()).id);
  return jsonb_build_object('override_id', v_oid, 'kind', v_kind);
end $$;

do $$ declare f text; begin
  foreach f in array array['cycle_stage_add', 'cycle_leak_test', 'cycle_stop', 'cycle_resume', 'heat_round', 'admin_override'] loop
    execute format('revoke all on function %I(jsonb, timestamptz) from public, anon, authenticated', f);
  end loop;
end $$;
revoke all on function sop_cycle(jsonb) from public, anon, authenticated;

-- result rates (µm/h, ct/h) on the frozen deposition hours, not wall-clock start → end
create or replace function floor_cycle_end(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb := floor_cycle_end_core(p, p_at); cid uuid := (p->>'cycle_id')::uuid; c cycles; dep numeric;
begin
  if jnum(p, 'post_leak_rate') is not null then update cycles set post_leak_rate = jnum(p, 'post_leak_rate') where id = cid; end if;
  if coalesce((p->>'free_machine')::boolean, false) then
    update machine_state set batch_id = null where machine_id = (select machine_id from cycles where id = cid) and state = 'prep_needed';
  end if;
  select * into c from cycles where id = cid;
  if exists (select 1 from cycle_segments where cycle_id = cid) then
    dep := cycle_deposition_hours(cid);
    if dep > 0 and coalesce(c.run_hours, 0) > 0 and abs(dep - c.run_hours) > 0.01 then
      update cycles set avg_growth_rate = round(avg_growth_rate * run_hours / dep, 2), max_growth_rate = round(max_growth_rate * run_hours / dep, 2),
                        min_growth_rate = round(min_growth_rate * run_hours / dep, 2), run_hours = round(dep, 2) where id = cid;
    end if;
  end if;
  return r;
end $$;

-- leak test history for a machine or a batch (all roles that see machines)
create or replace function leak_history(p_machine uuid default null, p_batch uuid default null, p_limit int default 50) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'at' desc), '[]'::jsonb) from (
    select jsonb_build_object('id', t.id, 'phase', t.phase, 'result', t.result, 'start_torr', t.start_torr, 'end_torr', t.end_torr, 'laps', t.laps,
      'total_s', t.total_s, 'at', t.at, 'machine', m.code, 'cycle_no', c.cycle_no, 'run_no', coalesce(c.run_no, c.kodllin_job_no), 'by', pe.name, 'note', t.note) x
    from cycle_leak_tests t join machines m on m.id = t.machine_id left join cycles c on c.id = t.cycle_id left join people pe on pe.id = t.person_id
    where (p_machine is null or t.machine_id = p_machine) and (p_batch is null or t.batch_id = p_batch) and (p_machine is not null or p_batch is not null)
      and t.site_id = any(array(select visible_site_ids())) and t.deleted_at is null
    order by t.at desc limit greatest(1, least(p_limit, 500))) q $$;
revoke all on function leak_history(uuid, uuid, int) from public, anon;
grant execute on function leak_history(uuid, uuid, int) to authenticated;

-- heat treatment page: the cycle, its rounds and where it went
create or replace function heat_status(p_cycle uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('cycle_id', c.id, 'cycle_no', c.cycle_no, 'status', c.status, 'machine', m.code, 'batch_id', c.batch_id,
    'batch_no', b.batch_no, 'run_no', coalesce(c.run_no, c.kodllin_job_no), 'is_final', c.is_final,
    'rounds', coalesce((select jsonb_agg(jsonb_build_object('round', h.round, 'furnace', h.furnace, 'result', h.result, 'note', h.note, 'at', h.at, 'by', pe.name) order by h.round)
                        from cycle_heat_treatments h left join people pe on pe.id = h.person_id where h.cycle_id = c.id), '[]'::jsonb),
    'submitted', (select jsonb_build_object('stage', s.stage, 'at', s.at) from cycle_stages s where s.cycle_id = c.id and s.stage like 'submit_%' order by s.at desc limit 1),
    'post_leak', (select jsonb_build_object('result', t.result, 'at', t.at) from cycle_leak_tests t where t.cycle_id = c.id and t.phase = 'post' order by t.at desc limit 1))
  from cycles c join machines m on m.id = c.machine_id left join batches b on b.id = c.batch_id
  where c.id = p_cycle and c.site_id = any(array(select visible_site_ids())) $$;
revoke all on function heat_status(uuid) from public, anon;
grant execute on function heat_status(uuid) to authenticated;

-- the override log, for the owner and admins
create or replace function admin_overrides_list(p_limit int default 200) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when (select role = 'admin' from people where id = current_person_id()) then coalesce((select jsonb_agg(x order by x->>'at' desc) from (
    select jsonb_build_object('id', o.id, 'kind', o.kind, 'field', o.field, 'old', o.old_value, 'new', o.new_value, 'reason', o.reason, 'at', o.at,
      'machine', m.code, 'cycle_no', c.cycle_no, 'run_no', coalesce(c.run_no, c.kodllin_job_no), 'by', pe.name) x
    from admin_overrides o left join machines m on m.id = o.machine_id left join cycles c on c.id = o.cycle_id left join people pe on pe.id = o.person_id
    order by o.at desc limit greatest(1, least(p_limit, 1000))) q), '[]'::jsonb) else '[]'::jsonb end $$;
revoke all on function admin_overrides_list(int) from public, anon;
grant execute on function admin_overrides_list(int) to authenticated;

-- the rest of these functions is as live; only the lines below are changed
do $$ declare d text; n text; begin
  -- shut down is one tap (owner 19-12-2026): no reason needed; the time is the tap (an admin may give another, see admin_override)
  d := pg_get_functiondef('cycle_shutdown(jsonb, timestamptz)'::regprocedure);
  if position('SHUTDOWN_TIME_LOCKED' in d) = 0 then
    n := replace(d, '  if nullif(p->>''reason_id'', '''') is null then raise exception ''REASON_REQUIRED (why was it shut down?)''; end if;',
      '  if abs(extract(epoch from (v_at - p_at))) > 600 and not is_plain_admin() then raise exception ''SHUTDOWN_TIME_LOCKED (the shut-down time is the tap; an admin can change it)''; end if;');
    if n = d then raise exception 'cycle_shutdown: reason line not found'; end if;
    n := replace(n, 'shutdown_reason_id = (p->>''reason_id'')::uuid', 'shutdown_reason_id = nullif(p->>''reason_id'', '''')::uuid');
    execute n; end if;

  -- the start time is locked at Start methane: only an admin (not the owner) changes it, with a reason (admin_override logs it)
  d := pg_get_functiondef('cycle_start_time(jsonb, timestamptz)'::regprocedure);
  if position('START_LOCKED' in d) = 0 then
    n := replace(d, '  if v_new is null then raise exception ''START_TIME_REQUIRED''; end if;',
      '  if v_new is null then raise exception ''START_TIME_REQUIRED''; end if;' || chr(10) || '  if not is_plain_admin() then raise exception ''START_LOCKED (only an admin can change the start time)''; end if;');
    if n = d then raise exception 'cycle_start_time: START_TIME_REQUIRED line not found'; end if; execute n; end if;

  d := pg_get_functiondef('sync_required_permission(text)'::regprocedure);
  if position('leak.test' in d) = 0 then
    n := replace(d, 'when ''cycle.shutdown'' then ''floor.end_cycle''', 'when ''cycle.shutdown'' then ''floor.end_cycle'' when ''cycle.stage'' then ''floor.start_cycle'''
      || ' when ''leak.test'' then ''floor.start_cycle'' when ''cycle.stop'' then ''floor.end_cycle'' when ''cycle.resume'' then ''floor.end_cycle'''
      || ' when ''heat.round'' then ''floor.end_cycle'' when ''admin.override'' then ''admin.manage''');
    if n = d then raise exception 'sync_required_permission: cycle.shutdown line not found'; end if; execute n; end if;

  d := pg_get_functiondef('sync_apply_core(text, jsonb, timestamptz)'::regprocedure);
  if position('cycle_leak_test' in d) = 0 then
    n := replace(d, '  if p_kind = ''cycle.shutdown'' then return cycle_shutdown(p, p_at); end if;',
      '  if p_kind = ''cycle.shutdown'' then return cycle_shutdown(p, p_at); end if;' || chr(10)
      || '  if p_kind = ''cycle.stage'' then return cycle_stage_add(p, p_at); end if;' || chr(10)
      || '  if p_kind = ''leak.test'' then return cycle_leak_test(p, p_at); end if;' || chr(10)
      || '  if p_kind = ''cycle.stop'' then return cycle_stop(p, p_at); end if;' || chr(10)
      || '  if p_kind = ''cycle.resume'' then return cycle_resume(p, p_at); end if;' || chr(10)
      || '  if p_kind = ''heat.round'' then return heat_round(p, p_at); end if;' || chr(10)
      || '  if p_kind = ''admin.override'' then return admin_override(p, p_at); end if;');
    if n = d then raise exception 'sync_apply_core: cycle.shutdown line not found'; end if; execute n; end if;

  d := pg_get_functiondef('floor_snapshot'::regproc);
  if position('latest_defect' in d) = 0 then
    -- running cycle: segments, deposition hours, latest defect, its SOP steps and leak tests
    n := replace(d, '''shutdown_note'', c.shutdown_note,',
      '''shutdown_note'', c.shutdown_note, ''deposition_hours'', cycle_deposition_hours(c.id),'
      || ' ''segments'', (select coalesce(jsonb_agg(jsonb_build_object(''seq'', sg.seq, ''start_at'', sg.start_at, ''end_at'', sg.end_at, ''end_reason'', sg.end_reason, ''note'', sg.note) order by sg.seq), ''[]''::jsonb) from cycle_segments sg where sg.cycle_id = c.id),'
      || ' ''stages'', (select coalesce(jsonb_agg(jsonb_build_object(''id'', cs.id, ''stage'', cs.stage, ''result'', cs.result, ''data'', cs.data, ''by'', (select pe.name from people pe where pe.id = cs.person_id), ''at'', cs.at) order by cs.at), ''[]''::jsonb) from cycle_stages cs where cs.cycle_id = c.id and cs.deleted_at is null),'
      || ' ''leak_tests'', (select coalesce(jsonb_agg(jsonb_build_object(''id'', t.id, ''phase'', t.phase, ''result'', t.result, ''start_torr'', t.start_torr, ''laps'', t.laps, ''at'', t.at, ''by'', (select pe.name from people pe where pe.id = t.person_id)) order by t.at), ''[]''::jsonb) from cycle_leak_tests t where t.cycle_id = c.id and t.deleted_at is null),'
      || ' ''latest_defect'', (select jsonb_build_object(''at'', dr.at, ''defects'', dr.defects, ''events'', dr.events, ''note'', dr.note) from defect_reports dr where dr.cycle_id = c.id order by dr.at desc limit 1),');
    if n = d then raise exception 'floor_snapshot: cycle line not found'; end if;
    -- machine before a cycle: the pre-growth steps and pre-leak tests done since its last cycle ended
    d := n; n := replace(d, '''batch'', floor_batch_json(s.batch_id),',
      '''batch'', floor_batch_json(s.batch_id),'
      || ' ''prep'', case when s.cycle_id is null then jsonb_build_object('
      || '''stages'', (select coalesce(jsonb_agg(jsonb_build_object(''id'', cs.id, ''stage'', cs.stage, ''result'', cs.result, ''data'', cs.data, ''by'', (select pe.name from people pe where pe.id = cs.person_id), ''batch_id'', cs.batch_id, ''at'', cs.at) order by cs.at), ''[]''::jsonb) from cycle_stages cs'
      || '  where cs.machine_id = m.id and cs.cycle_id is null and cs.deleted_at is null and cs.at > coalesce((select max(c9.end_at) from cycles c9 where c9.machine_id = m.id and c9.deleted_at is null), ''-infinity'')),'
      || '''leak_tests'', (select coalesce(jsonb_agg(jsonb_build_object(''id'', t.id, ''phase'', t.phase, ''result'', t.result, ''start_torr'', t.start_torr, ''laps'', t.laps, ''at'', t.at, ''by'', (select pe.name from people pe where pe.id = t.person_id)) order by t.at), ''[]''::jsonb) from cycle_leak_tests t'
      || '  where t.machine_id = m.id and t.cycle_id is null and t.deleted_at is null and t.at > coalesce((select max(c9.end_at) from cycles c9 where c9.machine_id = m.id and c9.deleted_at is null), ''-infinity''))) end,');
    if n = d then raise exception 'floor_snapshot: batch line not found'; end if;
    -- completed batches whose final chocolate is still in work (available / at laser) or with an open laser / polish job: shown with a Final badge
    d := n; n := replace(d, '|| jsonb_build_object(''held_by'',', '|| jsonb_build_object(''final'', b.status = ''completed'', ''held_by'',');
    if n = d then raise exception 'floor_snapshot: held_by line not found'; end if;
    d := n; n := replace(d, 'from batches b where b.status in (''loaded'',''growing'') and b.deleted_at is null',
      'from batches b where (b.status in (''loaded'',''growing'') or (b.status = ''completed'' and (exists (select 1 from cycles fc join chocolates fch on fch.id = fc.output_chocolate_id'
      || ' where fc.batch_id = b.id and fc.status = ''completed'' and fc.deleted_at is null and fch.status in (''available'', ''at_laser'')'
      || ' and fc.cycle_no = (select max(fc2.cycle_no) from cycles fc2 where fc2.batch_id = b.id and fc2.status = ''completed'' and fc2.deleted_at is null))'
      || ' or exists (select 1 from laser_jobs lj where lj.batch_id = b.id and lj.status = ''issued'' and lj.deleted_at is null)'
      || ' or exists (select 1 from polish_jobs pj where pj.batch_id = b.id and pj.status = ''issued'' and pj.deleted_at is null)))) and b.deleted_at is null');
    if n = d then raise exception 'floor_snapshot: batches where line not found'; end if;
    execute n; end if;
end $$;
