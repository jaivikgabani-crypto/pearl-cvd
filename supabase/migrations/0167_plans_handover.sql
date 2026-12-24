-- 0167 · plans, observations and the shift handover (owner 24-12-2026)
-- 1. run_plans: what somebody must do on a running machine: shut down at a time, change a parameter, watch pieces, a maintenance check. A plan stays on until
--    it is done, cancelled, replaced by a newer one of the same kind, or the cycle ends: a later "Continue running" never wipes it. "Continue running" is no plan.
-- 2. readings keep the ticked observations (obs_tags) and the plans as written (plans); `observation`, `plan` and `plan_hours` stay for old phones and old rows.
--    A plan written by a phone on the old version becomes a run_plan too.
-- 3. handover_seen: "Seen / Got it", one tap, no PIN: who and when.
-- 4. machine_handover(): open plans, the last observation that is not "all okay", the last defect report and who has seen them; floor_snapshot carries it per running machine.
-- Additive: nothing is taken away, old phones keep working.

create table if not exists public.run_plans (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references public.sites(id), machine_id uuid not null references public.machines(id),
  cycle_id uuid not null references public.cycles(id), reading_id uuid, report_id uuid,
  kind text not null check (kind in ('shut', 'param', 'watch', 'check')), due_at timestamptz, data jsonb not null default '{}'::jsonb, note text,
  at timestamptz not null, person_id uuid references public.people(id),
  closed_at timestamptz, closed_by uuid references public.people(id), closed_how text check (closed_how in ('done', 'cancelled', 'replaced', 'ended')),
  constraint run_plans_shut_time check (kind <> 'shut' or due_at is not null));
comment on table public.run_plans is 'Open jobs of a running cycle. kind shut: due_at · param: data {param, to} · watch: data {what[], cells[], cell_ids[]} · check: data {what[]}';
create index if not exists run_plans_open on public.run_plans(cycle_id) where closed_at is null;
create index if not exists run_plans_cycle on public.run_plans(cycle_id, at);
create table if not exists public.handover_seen (
  id uuid primary key default gen_random_uuid(), site_id uuid not null references public.sites(id), machine_id uuid not null references public.machines(id),
  cycle_id uuid not null references public.cycles(id), person_id uuid not null references public.people(id), at timestamptz not null);
create index if not exists handover_seen_cycle on public.handover_seen(cycle_id, at desc);
do $$ declare t text; begin
  foreach t in array array['run_plans', 'handover_seen'] loop
    perform app_std_table(t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (site_id in (select visible_site_ids()))', t || '_read', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

alter table public.readings add column if not exists obs_tags text[], add column if not exists plans jsonb;
alter table public.defect_reports add column if not exists plans jsonb;
alter table public.readings drop constraint if exists readings_plan_check;
alter table public.readings add constraint readings_plan_check check (plan in ('continue', 'shut_after', 'shut_now', 'change_param', 'call_supervisor', 'watch_pieces', 'maintenance'));
alter table public.defect_reports drop constraint if exists defect_reports_plan_check;
alter table public.defect_reports add constraint defect_reports_plan_check check (plan in ('continue', 'shut_after', 'shut_now', 'change_param', 'call_supervisor', 'watch_pieces', 'maintenance'));

-- "Okay", "Plasma stable · Pieces clean": nothing to hand over (same words as isOkay() in src/lib/runFeed.ts)
create or replace function public.obs_is_okay(p text) returns boolean language sql immutable set search_path = public as $$
  select coalesce(trim(p), '') = '' or not exists (select 1 from unnest(string_to_array(p, ' · ')) x
    where trim(x) !~* '^(ok(ay)?|fine|normal|good|all (ok(ay)?|good|fine)|stable|clean|pcs ok|no (issue|problem|change)s?|(plasma|gas) stable|pieces clean)[.! ]*$') $$;

-- who signed: the operator whose PIN was typed, else the person signed in (rule of signer_after)
create or replace function public.signer_of(p jsonb) returns uuid language sql stable security definer set search_path = public as $$
  select coalesce((select pe.id from people pe where pe.id = case when coalesce(p->>'signed_by', '') ~* '^[0-9a-f-]{36}$' then (p->>'signed_by')::uuid end
                     and pe.active and pe.deleted_at is null and not coalesce(pe.is_owner, false)), current_person_id()) $$;

-- ── plans: written with a reading, with a defect report, or on their own
create or replace function public.run_plans_save(p_cycle cycles, p jsonb, p_at timestamptz, p_reading uuid default null, p_report uuid default null)
 returns integer language plpgsql security definer set search_path to 'public' as $function$
declare x jsonb; v_kind text; v_due timestamptz; v_data jsonb; v_id uuid; v_who uuid := signer_of(p); n int := 0; v_list jsonb; v_old text := p->>'plan'; v_src uuid := coalesce(p_reading, p_report); v_late boolean;
begin
  if jsonb_typeof(p->'plans') = 'array' then v_list := p->'plans';
  elsif v_old in ('shut_after', 'shut_now', 'change_param', 'call_supervisor') and v_src is not null then   -- a phone on the old version
    v_list := jsonb_build_array(jsonb_build_object('id', md5(v_src::text || v_old)::uuid, 'kind', case v_old when 'change_param' then 'param' when 'call_supervisor' then 'check' else 'shut' end,
      'due_at', case when v_old = 'shut_now' then p_at when v_old = 'shut_after' then p_at + make_interval(mins => (coalesce(nullif(p->>'plan_hours', '')::numeric, 0) * 60)::int) end,
      'data', case when v_old = 'call_supervisor' then '{"what": ["Call Shift Incharge"]}'::jsonb else '{}'::jsonb end));
  else return 0; end if;
  if jsonb_array_length(v_list) > 6 then raise exception 'TOO_MANY_PLANS'; end if;
  for x in select e from jsonb_array_elements(v_list) e loop
    v_kind := x->>'kind'; v_due := nullif(x->>'due_at', '')::timestamptz; v_data := case when jsonb_typeof(x->'data') = 'object' then x->'data' else '{}'::jsonb end;
    if v_kind is null or v_kind not in ('shut', 'param', 'watch', 'check') then raise exception 'BAD_PLAN %', v_kind; end if;
    if v_kind = 'shut' and v_due is null then raise exception 'PLAN_NEEDS_TIME (when should it be shut down?)'; end if;
    if v_kind = 'shut' and v_due > p_at + interval '60 days' then raise exception 'PLAN_TIME_TOO_FAR'; end if;
    v_id := coalesce(nullif(x->>'id', '')::uuid, gen_random_uuid());
    if exists (select 1 from run_plans where id = v_id) then continue; end if;
    -- the newer one replaces the older one of the same kind (for a parameter: of the same parameter)
    update run_plans set closed_at = p_at, closed_by = v_who, closed_how = 'replaced'
     where cycle_id = p_cycle.id and kind = v_kind and closed_at is null and at <= p_at and (v_kind <> 'param' or data->>'param' is not distinct from v_data->>'param');
    v_late := exists (select 1 from run_plans where cycle_id = p_cycle.id and kind = v_kind and closed_at is null and (v_kind <> 'param' or data->>'param' is not distinct from v_data->>'param'));   -- entered late: a newer one is on
    insert into run_plans(id, site_id, machine_id, cycle_id, reading_id, report_id, kind, due_at, data, note, at, person_id, device_id, closed_at, closed_how)
    values (v_id, p_cycle.site_id, p_cycle.machine_id, p_cycle.id, p_reading, p_report, v_kind, case when v_kind = 'shut' then v_due end, v_data, nullif(trim(x->>'note'), ''), p_at, v_who, (current_device()).id,
            case when v_late then now() end, case when v_late then 'replaced' end);
    n := n + 1;
  end loop;
  return n;
end $function$;

create or replace function public.run_plans_close(p_cycle uuid, p_list jsonb, p_at timestamptz, p_who uuid) returns integer language plpgsql security definer set search_path to 'public' as $function$
declare n int;
begin
  if jsonb_typeof(p_list) is distinct from 'array' then return 0; end if;
  update run_plans r set closed_at = p_at, closed_by = p_who, closed_how = case when x->>'how' = 'cancelled' then 'cancelled' else 'done' end
    from jsonb_array_elements(p_list) x where r.id = (x->>'id')::uuid and r.cycle_id = p_cycle and r.closed_at is null;
  get diagnostics n = row_count; return n;
end $function$;

-- plan.add / plan.close / handover.seen: on the machine's running cycle
create or replace function public.run_handover_act(p_kind text, p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare c cycles; n int;
begin
  select cy.* into c from machine_state s join cycles cy on cy.id = s.cycle_id where s.machine_id = (p->>'machine_id')::uuid and cy.status = 'running' and cy.deleted_at is null;
  if c.id is null then raise exception 'CYCLE_NOT_RUNNING'; end if;
  if c.site_id <> all(array(select visible_site_ids())) then raise exception 'MACHINE_ON_OTHER_SITE'; end if;
  if nullif(p->>'cycle_id', '') is not null and c.id <> (p->>'cycle_id')::uuid then raise exception 'CYCLE_NOT_RUNNING (a new cycle runs on this machine now)'; end if;
  if p_kind = 'plan.add' then
    if c.shutdown_at is not null then raise exception 'ALREADY_SHUT_DOWN'; end if;
    n := run_plans_save(c, p, p_at); if n = 0 and jsonb_array_length(coalesce(p->'plans', '[]'::jsonb)) = 0 then raise exception 'NO_PLAN'; end if;
    return jsonb_build_object('added', n);
  elsif p_kind = 'plan.close' then
    return jsonb_build_object('closed', run_plans_close(c.id, jsonb_build_array(jsonb_build_object('id', p->>'plan_id', 'how', p->>'how')), p_at, signer_of(p)));
  else
    insert into handover_seen(id, site_id, machine_id, cycle_id, person_id, at, device_id)
    values (coalesce(nullif(p->>'seen_id', '')::uuid, gen_random_uuid()), c.site_id, c.machine_id, c.id, current_person_id(), p_at, (current_device()).id) on conflict (id) do nothing;
    return jsonb_build_object('seen', true);
  end if;
end $function$;

-- what the next shift must know about a running cycle. The app decides what is unread (src/lib/shiftHandover.ts)
create or replace function public.machine_handover(p_cycle uuid) returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select jsonb_build_object(
    'plans', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'due_at', r.due_at, 'data', r.data, 'note', r.note, 'at', r.at, 'by', pe.name, 'by_id', r.person_id) order by r.due_at nulls last, r.at)
                         from run_plans r left join people pe on pe.id = r.person_id where r.cycle_id = p_cycle and r.closed_at is null and r.deleted_at is null), '[]'::jsonb),
    'note', (select jsonb_build_object('id', q.id, 'at', q.taken_at, 'text', q.observation, 'tags', q.obs_tags, 'by', pe.name, 'by_id', q.created_by)
               from (select r.id, r.taken_at, r.observation, r.obs_tags, r.created_by from cycles c join readings r on r.machine_id = c.machine_id and r.taken_at >= greatest(c.start_at, now() - interval '24 hours')
                      where c.id = p_cycle and r.cycle_id = c.id and r.deleted_at is null and not obs_is_okay(r.observation) order by r.taken_at desc limit 1) q left join people pe on pe.id = q.created_by),
    'report', (select jsonb_build_object('id', d.id, 'at', d.at, 'defects', d.defects, 'events', d.events, 'note', d.note, 'by', pe.name, 'by_id', d.person_id)
                 from defect_reports d left join people pe on pe.id = d.person_id where d.cycle_id = p_cycle and d.deleted_at is null and d.at >= now() - interval '24 hours' order by d.at desc limit 1),
    'seen', coalesce((select jsonb_agg(jsonb_build_object('at', q.at, 'by', q.name, 'by_id', q.person_id) order by q.at desc) from (
               select distinct on (h.person_id) h.person_id, h.at, pe.name from handover_seen h left join people pe on pe.id = h.person_id
                where h.cycle_id = p_cycle and h.at >= now() - interval '36 hours' order by h.person_id, h.at desc) q), '[]'::jsonb)) $function$;

do $$ declare f text; begin
  foreach f in array array['run_plans_save(cycles, jsonb, timestamptz, uuid, uuid)', 'run_plans_close(uuid, jsonb, timestamptz, uuid)', 'run_handover_act(text, jsonb, timestamptz)', 'machine_handover(uuid)', 'signer_of(jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f); end loop;
end $$;

create or replace function public.sync_apply_core(p_kind text, p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb;
begin
  if p_kind = 'defect.report' then
    r := defect_report(p, p_at);
    if jsonb_typeof(p->'plans') = 'array' and jsonb_array_length(p->'plans') > 0 then update defect_reports set plans = p->'plans' where id = (r->>'report_id')::uuid; end if;
    perform run_plans_save(c, p, p_at, null, (r->>'report_id')::uuid) from defect_reports d join cycles c on c.id = d.cycle_id where d.id = (r->>'report_id')::uuid and c.status = 'running' and c.shutdown_at is null;
    return r;
  end if;
  if p_kind in ('plan.add', 'plan.close', 'handover.seen') then return run_handover_act(p_kind, p, p_at); end if;
  if p_kind = 'cycle.shutdown' then
    r := cycle_shutdown(p, p_at);
    update run_plans set closed_at = p_at, closed_by = signer_of(p), closed_how = case kind when 'shut' then 'done' else 'ended' end where cycle_id = nullif(p->>'cycle_id', '')::uuid and closed_at is null;
    return r;
  end if;
  if p_kind = 'cycle.stage' then return cycle_stage_add(p, p_at); end if;
  if p_kind = 'leak.test' then return cycle_leak_test(p, p_at); end if;
  if p_kind = 'cycle.stop' then return cycle_stop(p, p_at); end if;
  if p_kind = 'cycle.resume' then return cycle_resume(p, p_at); end if;
  if p_kind = 'cycle.reopen' then return cycle_reopen(p, p_at); end if;
  if p_kind = 'cycle.laser_plan' then return cycle_laser_plan(p, p_at); end if;
  if p_kind = 'packet.split' then return packet_split(p, p_at); end if;
  if p_kind = 'heat.round' then return heat_round(p, p_at); end if;
  if p_kind = 'admin.override' then return admin_override(p, p_at); end if;
  if p_kind = 'utility.add' then return utility_add(p, p_at); end if;
  if p_kind = 'laser.receive_separate' then r := laser_receive_separate(p, p_at); return r || laser_separate_packet(p, p_at); end if;
  if p_kind = 'polish.issue' then return polish_issue(p, p_at); end if;
  if p_kind = 'polish.receive' then return polish_receive(p, p_at); end if;
  if p_kind = 'polish.cancel' then return polish_cancel(p, p_at); end if;
  if p_kind = 'hold.release' then return hold_release(p, p_at); end if;
  if p_kind = 'hold.decide' then return hold_decide(p, p_at); end if;
  if p_kind = 'batch.finish' then return batch_finish(p, p_at); end if;
  if p_kind = 'batch.pieces' then return batch_pieces(p, p_at); end if;
  if p_kind = 'stock.old_chocolate' then return old_chocolate_add(p, p_at); end if;
  if p_kind = 'box.create' then return box_create(p, p_at); end if;
  if p_kind = 'box.put' then return box_put(p, p_at); end if;
  if p_kind = 'box.take' then return box_take(p, p_at); end if;
  if p_kind = 'box.edit' then return box_edit(p, p_at); end if;
  if p_kind = 'cylinder.issue' then return cylinder_issue(p, p_at); end if;
  if p_kind = 'cylinder.receive' then return cylinder_receive(p, p_at); end if;
  if p_kind = 'recipe.change' then return recipe_change(p, p_at); end if;
  if p_kind = 'cycle.start_time' then return cycle_start_time(p, p_at); end if;
  if p_kind = 'maintenance.start' then return maintenance_start(p, p_at); end if;
  if p_kind = 'maintenance.end' then return maintenance_end(p, p_at); end if;
  if p_kind = 'maintenance.part' then return maintenance_part(p, p_at); end if;
  if p_kind = 'repair.send' then return repair_send(p, p_at); end if;
  if p_kind = 'repair.back' then return repair_back(p, p_at); end if;
  if p_kind = 'final.details' then return final_details(p, p_at); end if;
  if p_kind = 'owner.issue' then return owner_issue(p, p_at); end if;
  if p_kind = 'owner.cancel' then return owner_issue_cancel(p, p_at); end if;
  r := sync_apply_floor(p_kind, p, p_at);
  if p_kind = 'reading.add' then
    if nullif(trim(p->>'observation'), '') is not null or nullif(p->>'plan', '') is not null then
      update readings set observation = nullif(trim(p->>'observation'), ''), plan = nullif(p->>'plan', ''), plan_hours = nullif(p->>'plan_hours', '')::numeric,
             obs_tags = case when jsonb_typeof(p->'obs_tags') = 'array' then array(select jsonb_array_elements_text(p->'obs_tags')) end,
             plans = case when jsonb_typeof(p->'plans') = 'array' and jsonb_array_length(p->'plans') > 0 then p->'plans' end
       where id = (p->>'reading_id')::uuid;
    end if;
    perform run_plans_close(rd.cycle_id, p->'plans_close', p_at, signer_of(p)), run_plans_save(c, p, rd.taken_at, rd.id)
       from readings rd join cycles c on c.id = rd.cycle_id where rd.id = (p->>'reading_id')::uuid and c.status = 'running' and c.shutdown_at is null;
    -- a parameter plan is done once a reading shows the value
    update run_plans r2 set closed_at = rd.taken_at, closed_by = signer_of(p), closed_how = 'done' from readings rd
     where rd.id = (p->>'reading_id')::uuid and r2.cycle_id = rd.cycle_id and r2.kind = 'param' and r2.closed_at is null and r2.at < rd.taken_at and r2.data->>'to' ~ '^[0-9.]+$'
       and (to_jsonb(rd)->>(r2.data->>'param'))::numeric = (r2.data->>'to')::numeric;
  end if;
  if p_kind = 'cycle.end' then   -- ended without a shutdown first
    update run_plans set closed_at = p_at, closed_by = signer_of(p), closed_how = case kind when 'shut' then 'done' else 'ended' end where cycle_id = nullif(p->>'cycle_id', '')::uuid and closed_at is null;
  end if;
  if p_kind = 'cycle.end' and r ? 'cycle_id' and r->>'result' = 'pieces' then r := r || jsonb_build_object('new_blocks', cycle_pieces_to_blocks((r->>'cycle_id')::uuid, p_at)); end if;
  if p_kind = 'cycle.end' and coalesce((p->>'is_final')::boolean, false) and r ? 'cycle_id' then perform final_pieces_finished((r->>'cycle_id')::uuid); end if;
  if p_kind = 'laser.receive_facing' and 'Seed Remove' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}')) then
    perform block_seed_remove(i.piece_id, p_at, i.job_id) from laser_job_inputs i
     where i.job_id = (p->>'job_id')::uuid and i.piece_type = 'block' and i.id in (select (x->>'input_id')::uuid from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) x);
  end if;
  return r;
end $function$;

create or replace function public.sync_required_permission(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'batch.continue' then 'floor.load_batch' when 'batch.pieces' then 'floor.start_cycle' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle' when 'cycle.shutdown' then 'floor.end_cycle' when 'cycle.stage' then 'floor.start_cycle' when 'leak.test' then 'floor.start_cycle' when 'cycle.stop' then 'floor.end_cycle' when 'cycle.resume' then 'floor.end_cycle' when 'cycle.reopen' then 'floor.end_cycle' when 'cycle.laser_plan' then 'floor.end_cycle' when 'packet.split' then 'stock.boxes' when 'heat.round' then 'floor.end_cycle' when 'admin.override' then 'admin.manage'
    when 'reading.add' then 'floor.reading' when 'defect.report' then 'floor.reading' when 'plan.add' then 'floor.reading' when 'plan.close' then 'floor.reading' when 'handover.seen' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
    when 'machine.photos' then 'floor.photos' when 'recipe.change' then 'admin.manage' when 'cycle.start_time' then 'floor.start_cycle'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.send' then 'laser.receive' when 'laser.resend' then 'laser.receive' when 'laser.output' then 'laser.receive' when 'laser.machines' then 'laser.receive' when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.send' then 'polish.work' when 'polish.resend' then 'polish.work' when 'polish.cancel' then 'polish.supervise'
    when 'hold.release' then 'hold.manage' when 'hold.decide' then 'hold.manage'
    when 'batch.finish' then 'final.record'
    when 'stock.old_chocolate' then 'stock.purchase'
    when 'box.create' then 'stock.boxes' when 'box.put' then 'stock.boxes' when 'box.take' then 'stock.boxes' when 'box.edit' then 'stock.boxes'
    when 'cylinder.issue' then 'utility.entry' when 'cylinder.receive' then 'utility.entry'
    when 'final.details' then 'final.record' when 'owner.issue' then 'owner.issue' when 'owner.cancel' then 'owner.issue'
    -- '*' = no single right: the action checks the person itself (receiver / sender, station role, plain admin)
    when 'handover.confirm' then '*' when 'handover.reject' then '*' when 'handover.recall' then '*' when 'handover.override' then '*' when 'handover.resend' then '*'
    when 'laser.vault_return' then '*' when 'laser.vault_withdraw' then '*' when 'acid.boil' then '*'
    when 'defect.clear' then '*' when 'layout.correct' then '*'   -- 0153: shift incharge or plain admin, checked in the action
    when 'result.edit' then 'admin.manage' when 'final.approve' then '*' when 'final.keep' then '*' end $function$;

create or replace function public.run_pages()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with cy as materialized (
    select m.id mid, x.*, row_number() over (partition by m.id order by (x.status = 'running') desc, x.rn) pick
      from machines m cross join lateral (
        select c.id, c.batch_id, c.cycle_no, c.run_no, c.kodllin_job_no, c.status, c.start_at, c.end_at, c.run_hours, c.avg_growth_rate, c.net_height, c.end_reason_id,
               c.avg_batch_height, c.started_by_name, c.weight_entering, c.output_weight, c.shutdown_at, c.shutdown_reason_id, c.shutdown_note, c.shutdown_by,
               row_number() over (order by c.start_at desc nulls last) rn
          from cycles c where c.machine_id = m.id and c.deleted_at is null order by c.start_at desc nulls last limit 21) x
     where m.deleted_at is null),
  cur as materialized (
    select cy.*, cycle_feed(cy.id) fd,
           (select to_jsonb(q) from (select id, completed_at, operator_name from checklist_runs k where k.machine_id = cy.mid and k.deleted_at is null and k.completed_at is not null
              and k.completed_at <= cy.start_at and k.completed_at >= cy.start_at - interval '7 days' order by k.completed_at desc limit 1) q) cl
      from cy where pick = 1),
  rd as materialized (select r.* from cur join readings r on r.cycle_id = cur.id where r.deleted_at is null),
  dr as materialized (select d.cycle_id, d.id, d.at, d.defects, d.cells, d.defect_cells, d.events, d.note, d.plan, d.plan_hours, d.plans, d.person_id
                        from cur join defect_reports d on d.cycle_id = cur.id where d.deleted_at is null)
  select jsonb_build_object('who', (select coalesce(jsonb_object_agg(id, name), '{}') from people), 'reasons', (select coalesce(jsonb_object_agg(id, name), '{}') from closure_reasons), 'machines', coalesce(jsonb_agg(jsonb_build_object(
    'machine_id', cur.mid, 'cycle_id', cur.id,
    'runs', (select jsonb_agg(to_jsonb(cy) - 'mid' - 'rn' - 'pick' order by cy.rn) from cy where cy.mid = cur.mid),
    'r', (select coalesce(jsonb_agg(to_jsonb(rd) order by rd.taken_at), '[]') from rd where rd.cycle_id = cur.id),
    'dr', (select coalesce(jsonb_agg(to_jsonb(dr) - 'cycle_id' order by dr.at), '[]') from dr where dr.cycle_id = cur.id),
    'b', (select to_jsonb(q) from (select batch_no, ident_run, total_pieces, total_weight, no_of_moly, moly_stacking_text, seed_size, seed_make, holder_size, deposition_area_pct, recipe_id, loaded_at
            from batches where id = cur.batch_id) q),
    'ph', (select coalesce(jsonb_agg(to_jsonb(q)), '[]') from (
            (select 1 o, id, entity_id, entity_type, storage_path, kind, taken_at, created_by from photos where entity_type = 'cycle' and entity_id = cur.id and deleted_at is null)
            union all (select 2, id, entity_id, entity_type, storage_path, kind, taken_at, created_by from photos where entity_type in ('reading', 'defect_report') and deleted_at is null
              and entity_id in ((select z.id from rd z where z.cycle_id = cur.id order by z.taken_at desc limit 80) union all (select dr.id from dr where dr.cycle_id = cur.id)))
            union all (select 3, id, entity_id, entity_type, storage_path, kind, taken_at, created_by from photos where entity_type = 'machine' and entity_id = cur.mid and deleted_at is null order by taken_at desc limit 8)
            union all (select 4, id, entity_id, entity_type, storage_path, kind, taken_at, created_by from photos where entity_type = 'cycle_stage' and deleted_at is null
              and entity_id in (select (s->>'id')::uuid from jsonb_array_elements(cur.fd->'stages') s)) order by o) q),
    'ch', (select coalesce(jsonb_agg(jsonb_build_object('start_height', start_height)), '[]') from cycle_cell_heights where cycle_id = cur.id),
    'bc', (select coalesce(jsonb_agg(jsonb_build_object('start_height', start_height, 'released_at', released_at)), '[]') from batch_cells where batch_id = cur.batch_id and deleted_at is null),
    'lk', leak_history(p_machine => cur.mid, p_limit => 80), 'ht', heat_status(cur.id), 'fd', cur.fd, 'cl', cur.cl,
    'cs', (select coalesce(jsonb_agg(jsonb_build_object('done_by_name', done_by_name)), '[]') from checklist_run_steps where run_id = (cur.cl->>'id')::uuid and deleted_at is null),
    'recipe', (select name from recipes where id = (select recipe_id from batches where id = cur.batch_id)))), '[]'))
  from cur $function$;

create or replace function public.floor_snapshot()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'server_time', now(),
    'machines', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'code', m.code, 'site_id', m.site_id, 'capacity_kw', m.capacity_kw, 'area', a.name, 'area_sort', a.sort_order,
        'state', s.state, 'since', s.since, 'down_reason', s.down_reason, 'checklist_run_id', s.checklist_run_id,
        'checklist_done', (select coalesce(jsonb_agg(rs.step_no order by rs.step_no), '[]'::jsonb) from checklist_run_steps rs
                           join checklist_runs r on r.id = rs.run_id where r.id = s.checklist_run_id),
        'checklist_signed', (select coalesce(jsonb_agg(jsonb_build_object('step_no', rs.step_no, 'at', rs.done_at, 'by', pe.name) order by rs.done_at desc), '[]'::jsonb)
                             from checklist_run_steps rs left join people pe on pe.id = rs.done_by where rs.run_id = s.checklist_run_id and rs.deleted_at is null),
        'checklist_complete', (select r.status = 'completed' from checklist_runs r where r.id = s.checklist_run_id),
        'batch', floor_batch_json(s.batch_id), 'prep', case when s.cycle_id is null then jsonb_build_object('stages', (select coalesce(jsonb_agg(jsonb_build_object('id', cs.id, 'stage', cs.stage, 'result', cs.result, 'data', cs.data, 'by', (select pe.name from people pe where pe.id = cs.person_id), 'batch_id', cs.batch_id, 'at', cs.at) order by cs.at), '[]'::jsonb) from cycle_stages cs  where cs.machine_id = m.id and cs.cycle_id is null and cs.deleted_at is null and cs.at > coalesce((select max(c9.end_at) from cycles c9 where c9.machine_id = m.id and c9.deleted_at is null), '-infinity')),'leak_tests', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'phase', t.phase, 'result', t.result, 'start_torr', t.start_torr, 'laps', t.laps, 'batch_id', t.batch_id, 'at', t.at, 'by', (select pe.name from people pe where pe.id = t.person_id)) order by t.at), '[]'::jsonb) from cycle_leak_tests t  where t.machine_id = m.id and t.cycle_id is null and t.deleted_at is null and t.at > coalesce((select max(c9.end_at) from cycles c9 where c9.machine_id = m.id and c9.deleted_at is null), '-infinity'))) end,
        'cycle', (select jsonb_build_object('id', c.id, 'cycle_no', c.cycle_no, 'run_no', coalesce(c.run_no, c.kodllin_job_no), 'start_at', c.start_at, 'input_type', c.input_type, 'shutdown_at', c.shutdown_at, 'shutdown_reason_id', c.shutdown_reason_id, 'shutdown_note', c.shutdown_note, 'deposition_hours', cycle_deposition_hours(c.id), 'segments', (select coalesce(jsonb_agg(jsonb_build_object('seq', sg.seq, 'start_at', sg.start_at, 'end_at', sg.end_at, 'end_reason', sg.end_reason, 'note', sg.note) order by sg.seq), '[]'::jsonb) from cycle_segments sg where sg.cycle_id = c.id), 'stages', (select coalesce(jsonb_agg(jsonb_build_object('id', cs.id, 'stage', cs.stage, 'result', cs.result, 'data', cs.data, 'by', (select pe.name from people pe where pe.id = cs.person_id), 'at', cs.at) order by cs.at), '[]'::jsonb) from cycle_stages cs where cs.cycle_id = c.id and cs.deleted_at is null), 'leak_tests', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'phase', t.phase, 'result', t.result, 'start_torr', t.start_torr, 'laps', t.laps, 'batch_id', t.batch_id, 'at', t.at, 'by', (select pe.name from people pe where pe.id = t.person_id)) order by t.at), '[]'::jsonb) from cycle_leak_tests t where t.cycle_id = c.id and t.deleted_at is null), 'latest_defect', (select jsonb_build_object('at', dr.at, 'defects', dr.defects, 'events', dr.events, 'note', dr.note) from defect_reports dr where dr.cycle_id = c.id order by dr.at desc limit 1),
                     -- up to 8 different remarks that name a defect, serious words first, so a newer "ok" reading never hides an older crack
                     'defect_remarks', (select coalesce(jsonb_agg(jsonb_build_object('at', q.at, 'remark', q.remark) order by q.at desc), '[]'::jsonb) from (
                        select max(rr.taken_at) at, trim(rr.remark) remark from readings rr
                         where rr.machine_id = m.id and rr.taken_at >= c.start_at and rr.deleted_at is null and coalesce(rr.cycle_id, c.id) = c.id
                           and rr.remark ~* 'crack|break|broken|mov|heat|hot|arc|trip|dot|grit|inclusion|cloud|poly|rim|dull|red|brown|black|flicker|unstable'
                         group by trim(rr.remark) order by (trim(rr.remark) ~* 'crack|break|broken|mov|heat|hot|arc|trip') desc, max(rr.taken_at) desc limit 8) q),
                     -- every defect report of this cycle by piece (cell id), and what was marked "not there" (0153)
                     'defect_log', (select coalesce(jsonb_agg(jsonb_build_object('id', dr.id, 'at', dr.at, 'by', pe.name, 'defects', dr.defects, 'cells', dr.defect_cell_ids, 'note', dr.note) order by dr.at), '[]'::jsonb)
                                      from defect_reports dr left join people pe on pe.id = dr.person_id where dr.cycle_id = c.id and dr.deleted_at is null and (dr.defects <> '{}'::jsonb or dr.defect_cell_ids <> '{}'::jsonb)),
                     'defect_clears', (select coalesce(jsonb_agg(jsonb_build_object('cell_id', dc.cell_id, 'defect', dc.defect, 'at', dc.at, 'by', pe.name, 'note', dc.note) order by dc.at), '[]'::jsonb)
                                         from defect_clears dc left join people pe on pe.id = dc.person_id where dc.cycle_id = c.id and dc.deleted_at is null),
                     'start_heights', (select jsonb_object_agg(bc.cell_no::text, ch.start_height) from cycle_cell_heights ch
                                        join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = c.id),
                     'weight_entering', coalesce(c.weight_entering, case when c.input_type = 'batch' then /* rule of batch_weight_now() */ coalesce((select case when lc.output_type = 'chocolate' and lc.output_chocolate_id is not null then (select coalesce(current_weight, weight) from chocolates where id = lc.output_chocolate_id)
                  when lc.output_weight is not null then lc.output_weight - coalesce((select sum(lj.loss_weight) from laser_jobs lj where lj.batch_id = c.batch_id and lj.status in ('received', 'partly_received')
                                                                                      and lj.issued_at >= lc.end_at and lj.deleted_at is null), 0) end
                from cycles lc where lc.batch_id = c.batch_id and lc.status = 'completed' and lc.deleted_at is null order by lc.cycle_no desc limit 1),
               /* 0160 */ (select nullif(greatest(b0.total_weight - coalesce((select sum(start_weight) from batch_cells where batch_id = b0.id and held_at_cycle is not null), 0), 0), 0)
                  from batches b0 where b0.id = c.batch_id and not exists (select 1 from cycles x where x.batch_id = b0.id and x.status = 'completed' and x.deleted_at is null)),
               (select sum(start_weight) from batch_cells where batch_id = c.batch_id and held_at_cycle is null))
                                             else (select coalesce(current_weight, weight) from chocolates where id = c.input_chocolate_id) end))
                  from cycles c where c.id = s.cycle_id),
        'runs_this_month', run_seq_max(m.id),
        'handover', case when s.state = 'operational' and s.cycle_id is not null then machine_handover(s.cycle_id) end,
        'last_reading', (select to_jsonb(r) - 'created_by' - 'updated_by' - 'device_id' - 'kodllin_id' - 'deleted_at'
                         from readings r where r.machine_id = m.id order by r.taken_at desc limit 1)
      ) order by m.sort_order, m.code)
      from machines m join machine_state s on s.machine_id = m.id left join areas a on a.id = m.area_id
      where m.deleted_at is null and m.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    -- batches not growing right now: new ones (never started) and ones waiting for their next cycle
    'batches', coalesce((select jsonb_agg(floor_batch_json(b.id) || jsonb_build_object('final', b.status = 'completed', 'held_by', (select mm.code from machine_state ms join machines mm on mm.id = ms.machine_id where ms.batch_id = b.id limit 1))
                  order by b.loaded_at desc)
                from batches b where (b.status in ('loaded','growing') or (b.status = 'completed' and (exists (select 1 from cycles fc join chocolates fch on fch.id = fc.output_chocolate_id where fc.batch_id = b.id and fc.status = 'completed' and fc.deleted_at is null and fch.status in ('available', 'at_laser') and fc.cycle_no = (select max(fc2.cycle_no) from cycles fc2 where fc2.batch_id = b.id and fc2.status = 'completed' and fc2.deleted_at is null)) or exists (select 1 from laser_jobs lj where lj.batch_id = b.id and lj.status = 'issued' and lj.deleted_at is null) or exists (select 1 from polish_jobs pj where pj.batch_id = b.id and pj.status = 'issued' and pj.deleted_at is null)))) and b.deleted_at is null and b.site_id = any(array(select visible_site_ids()))
                  and not exists (select 1 from cycles c where c.batch_id = b.id and c.status = 'running')
                  -- hide old IMPORTED (Kodllin) batches never closed: app batches always show, however long they wait between cycles (PE17 waited 32 and 44 days)
                  and (b.kodllin_id is null or b.machine_id is null or coalesce((select max(c.end_at) from cycles c where c.batch_id = b.id and c.deleted_at is null), b.loaded_at) > now() - interval '30 days')
                  -- a chocolate cut into blocks (used up) ends the batch; a chocolate SEPARATED into its pieces (output = pieces) does not
                  and not exists (select 1 from cycles c join chocolates ch on ch.id = c.output_chocolate_id
                                  where c.batch_id = b.id and c.status = 'completed' and c.output_type = 'chocolate' and ch.status = 'consumed'
                                    and c.cycle_no = (select max(c2.cycle_no) from cycles c2 where c2.batch_id = b.id and c2.status = 'completed'))), '[]'::jsonb),
    'final_requests', final_requests(),
    'recipes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort_order) from recipes where deleted_at is null), '[]'::jsonb),
    'reasons', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'code', r.code,
                  'uses', (select count(*) from cycles c where c.end_reason_id = r.id and c.end_at > now() - interval '60 days')) order by r.name)
                from closure_reasons r where r.active), '[]'::jsonb),
    'checklist_steps', coalesce((select jsonb_agg(jsonb_build_object('step_no', cs.step_no, 'title', cs.title) order by cs.step_no)
                from checklist_steps cs join checklist_templates t on t.id = cs.template_id
                where t.name = 'Machine Cleaning' and t.active and (t.site_id = (current_device()).site_id or t.site_id is null)), '[]'::jsonb),
    'colors', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from colors), '[]'::jsonb),
    'stress', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from stress_types), '[]'::jsonb),
    'molies', coalesce((select jsonb_agg(jsonb_build_object('id', mo.id, 'moly_no', mo.moly_no, 'kind', t.kind, 'diameter', t.diameter,
                  'thickness', t.thickness, 'button', t.button_details, 'code', t.code, 'was_used', case when mo.status = 'in_use' then true end) order by mo.moly_no)
                from molies mo left join moly_types t on t.id = mo.moly_type_id
                where mo.site_id = any(array(select visible_site_ids())) and moly_is_free(mo.id)), '[]'::jsonb)
  )
$function$;
