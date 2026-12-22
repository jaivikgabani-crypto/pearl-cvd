-- 0150 (22-12-2026): the laser operator, not the issuer, says on which laser machines (L01–L14) a lot runs; one lot may run on several.
--  1. laser_job_machines : one row per job + machine with who put it there and who took it off, so a Day → Night move stays in the history.
--                          laser_jobs.machine_id is kept in step (the first machine still on) for phones on an older app version.
--  2. laser.machines     : { job_id, add: [], remove: [] }. Changes, not a whole list, so two phones never wipe each other's machines.
--                          Laser operator, Shift Incharge or Admin, never the owner; in-house open lots only. No PIN: nothing moves in stock.
--                          handover.confirm may carry machine_ids (Accept + machines in one save).
--  3. laser.output       : refused for a block issued for Slice / Seed Remove: it makes no new seeds and leaves the seed marked as attached.
--  4. reports            : machines in the snapshot, register, challan, loss report, stock zones (one label per lot, carats never counted twice);
--                          the lot is credited to the laser person who accepted it, else (an admin accepted for them) to the person named.
-- Safe to run twice.

-- ── 1. the table
create table if not exists public.laser_job_machines (
  id uuid primary key default gen_random_uuid(), job_id uuid not null references public.laser_jobs(id) on delete cascade,
  machine_id uuid not null references public.laser_machines(id), added_at timestamptz not null, added_by uuid references public.people(id),
  removed_at timestamptz, removed_by uuid references public.people(id), check (removed_at is null or removed_at >= added_at));
select public.app_std_table('public.laser_job_machines');
create unique index if not exists laser_job_machines_on on public.laser_job_machines(job_id, machine_id) where removed_at is null and deleted_at is null;
create index if not exists laser_job_machines_machine on public.laser_job_machines(machine_id) where removed_at is null and deleted_at is null;
drop trigger if exists trg_stamp on public.laser_job_machines;
create trigger trg_stamp before insert or update on public.laser_job_machines for each row execute function public.app_stamp();
drop trigger if exists trg_audit on public.laser_job_machines;
create trigger trg_audit after insert or update or delete on public.laser_job_machines for each row execute function public.app_audit();
alter table public.laser_job_machines enable row level security;   -- no policy: read and written only by the functions below
revoke all on public.laser_job_machines from public, anon, authenticated;

-- machines given at issue before 0150
insert into public.laser_job_machines(job_id, machine_id, added_at, added_by, created_at)
select j.id, j.machine_id, j.issued_at, j.issued_by, j.issued_at from public.laser_jobs j
 where j.machine_id is not null and j.issued_to_party is null and not exists (select 1 from public.laser_job_machines x where x.job_id = j.id);

-- ── 2. reading and changing them
-- on now (or last on, for a finished lot): [{id, code, name, by, at}] in machine order
create or replace function public.laser_job_machines_json(p_job uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'code', m.code, 'name', m.name, 'by', (select name from people where id = x.added_by), 'at', x.added_at) order by m.sort_order, m.code), '[]'::jsonb)
  from laser_job_machines x join laser_machines m on m.id = x.machine_id where x.job_id = p_job and x.removed_at is null and x.deleted_at is null $$;
-- every machine the lot ran on, also one it was moved off (a mis-tap is not in it)
create or replace function public.laser_job_machine_codes(p_job uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(code order by sort_order, code), '[]'::jsonb) from (select distinct m.code, m.sort_order
    from laser_job_machines x join laser_machines m on m.id = x.machine_id where x.job_id = p_job and x.deleted_at is null) q $$;
-- ONE label per lot, never a join per machine: "L03 Gravitas", "L02 + L05"; null when none
create or replace function public.laser_job_machine_label(p_job uuid) returns text language sql stable security definer set search_path = public as $$
  select case count(*) when 0 then null when 1 then min(m.code || ' ' || m.name) else string_agg(m.code, ' + ' order by m.sort_order, m.code) end
  from laser_job_machines x join laser_machines m on m.id = x.machine_id where x.job_id = p_job and x.removed_at is null and x.deleted_at is null $$;
-- who the work counts for: the laser person who accepted the lot, else the person named at issue; null for an outside party
create or replace function public.laser_job_operator(p_job uuid) returns uuid language sql stable security definer set search_path = public as $$
  select case when j.issued_to_party is null then coalesce(
    (select h.done_by from handovers h join people p on p.id = h.done_by and p.role = 'laser' and not coalesce(p.is_owner, false)
      where h.id = j.id and h.kind = 'laser' and h.status = 'accepted' and h.deleted_at is null), j.issued_to_person) end
  from laser_jobs j where j.id = p_job $$;

create or replace function public.laser_machines_sync(p_job uuid) returns void language sql security definer set search_path = public as $$
  update laser_jobs j set machine_id = q.m from (select (select x.machine_id from laser_job_machines x join laser_machines lm on lm.id = x.machine_id
      where x.job_id = p_job and x.removed_at is null and x.deleted_at is null order by x.added_at, lm.sort_order limit 1) m) q
   where j.id = p_job and j.machine_id is distinct from q.m $$;

create or replace function public.laser_machines_set(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare j laser_jobs; me uuid := current_person_id(); bad text; ad uuid[]; rm uuid[];
begin
  select * into j from laser_jobs where id = (p->>'job_id')::uuid and deleted_at is null for update;
  if j.id is null or j.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_LASER_JOB'; end if;
  if j.issued_to_party is not null then raise exception 'OUTSIDE_LASER_JOB (this lot is at an outside party: it has no machine of ours)'; end if;
  if j.status not in ('issued', 'partly_received') then raise exception 'LASER_JOB_CLOSED (this lot is no longer at the laser)'; end if;
  if exists (select 1 from handovers where id = j.id and status = 'pending_receipt' and deleted_at is null) then
    raise exception 'NOT_ACCEPTED_YET (accept the lot first, then choose its machines)'; end if;
  select coalesce(array_agg(distinct v::uuid), '{}') into ad from jsonb_array_elements_text(coalesce(p->'add', '[]'::jsonb)) v;
  select coalesce(array_agg(distinct v::uuid), '{}') into rm from jsonb_array_elements_text(coalesce(p->'remove', '[]'::jsonb)) v;
  select string_agg(q.id::text, ', ') into bad from unnest(ad) q(id) where not exists (select 1 from laser_machines m where m.id = q.id and m.active);
  if bad is not null then raise exception 'UNKNOWN_LASER_MACHINE %', bad; end if;
  if cardinality(ad) > 0 and not exists (select 1 from laser_job_inputs where job_id = j.id and status = 'pending' and vault_status is distinct from 'in_vault') then
    raise exception 'LOT_IN_VAULT (take the pieces back from the Lab Office Vault first)'; end if;
  -- taken off within 10 minutes = a wrong tap: it leaves the history too (the audit log keeps it)
  update laser_job_machines set removed_at = greatest(p_at, added_at), removed_by = me, deleted_at = case when created_at > now() - interval '10 minutes' then now() end
   where job_id = j.id and machine_id = any(rm) and not machine_id = any(ad) and removed_at is null and deleted_at is null;
  insert into laser_job_machines(job_id, machine_id, added_at, added_by) select j.id, id, p_at, me from unnest(ad) id
    on conflict (job_id, machine_id) where removed_at is null and deleted_at is null do nothing;
  perform laser_machines_sync(j.id);
  return jsonb_build_object('job_id', j.id, 'job_no', j.job_no, 'machines', laser_job_machines_json(j.id));
end $$;

-- ── 3. the saves (same functions as 0149; the changed lines carry 0150)
CREATE OR REPLACE FUNCTION public.pr3_after(p_kind text, p jsonb, r jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x jsonb;
begin
  if p_kind = 'laser.issue' and nullif(p->>'machine_id', '') is not null then
    -- only a phone on an older app version still sends a machine at issue: keep it for an in-house job, never refuse the issue for it
    insert into laser_job_machines(job_id, machine_id, added_at, added_by)
    select j.id, m.id, j.issued_at, current_person_id() from laser_jobs j join laser_machines m on m.id = (p->>'machine_id')::uuid and m.active
     where j.id = (p->>'job_id')::uuid and j.issued_to_party is null and not exists (select 1 from laser_job_machines x where x.job_id = j.id);
    perform laser_machines_sync((p->>'job_id')::uuid);
  elsif p_kind = 'polish.issue' and nullif(p->>'ghanti_id', '') is not null then
    update polish_jobs set ghanti_id = (p->>'ghanti_id')::uuid where id = (p->>'job_id')::uuid and ghanti_id is null;
  elsif p_kind = 'polish.receive' and not coalesce((r->>'already')::boolean, false) then
    for x in select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) loop
      update polish_job_pieces set pre_polish_h = coalesce(jnum(x, 'pre_polish_h'), pre_polish_h), dia_no = coalesce(nullif(trim(x->>'dia_no'), ''), dia_no)
       where job_id = (p->>'job_id')::uuid and cell_no = (x->>'cell_no')::int;
    end loop;
    update polish_jobs set acid_status = 'pending' where id = (p->>'job_id')::uuid and acid_status is null;
  elsif p_kind = 'batch.load' and coalesce((p->>'trial')::boolean, false) then
    update batches set is_trial = true where id = (p->>'batch_id')::uuid;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.handover_accepted(h handovers)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if h.kind = 'vault' then
    update laser_job_inputs set vault_status = 'in_vault' where job_id = h.job_id and vault_status = 'pending'
      and id in (select (e->>'input_id')::uuid from jsonb_array_elements(coalesce(h.pieces, '[]'::jsonb)) e);
    -- every open piece is in the vault now: the lot is off its machines (0150)
    if not exists (select 1 from laser_job_inputs where job_id = h.job_id and status = 'pending' and vault_status is distinct from 'in_vault') then
      update laser_job_machines set removed_at = greatest(h.done_at, added_at), removed_by = h.done_by where job_id = h.job_id and removed_at is null and deleted_at is null;
      perform laser_machines_sync(h.job_id);
    end if;
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.handover_confirm(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare h handovers := handover_get(p); me uuid := current_person_id();
  w numeric := nullif(p->>'weight', '')::numeric; note text := nullif(trim(coalesce(p->>'note', '')), '');
begin
  if h.status = 'accepted' then return jsonb_build_object('id', h.id, 'already', true); end if;
  if h.status <> 'pending_receipt' then raise exception 'HANDOVER_IS_% (nothing to accept)', upper(h.status); end if;
  if not handover_for_me(h, me) then
    raise exception 'ONLY_RECEIVER_CAN_ACCEPT (% must accept with their own PIN)', (select name from people where id = h.to_person); end if;
  if w is not null and w <= 0 then raise exception 'WEIGHT_MUST_BE_POSITIVE'; end if;
  update handovers set status = 'accepted', done_at = p_at, done_by = me,
    received_weight = coalesce(w, received_weight), received_note = coalesce(left(note, 300), received_note)
    where id = h.id returning * into h;
  perform handover_accepted(h);
  -- the laser person may say on which machines the lot goes, in the same save (0150); none is fine: not loaded yet
  if h.kind = 'laser' and jsonb_typeof(p->'machine_ids') = 'array' and jsonb_array_length(p->'machine_ids') > 0 then
    perform laser_machines_set(jsonb_build_object('job_id', h.id, 'add', p->'machine_ids'), p_at);
  end if;
  return jsonb_build_object('id', h.id, 'ref_no', h.ref_no, 'status', 'accepted');
end $function$;

CREATE OR REPLACE FUNCTION public.sync_required_permission(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'batch.continue' then 'floor.load_batch' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle' when 'cycle.shutdown' then 'floor.end_cycle' when 'cycle.stage' then 'floor.start_cycle' when 'leak.test' then 'floor.start_cycle' when 'cycle.stop' then 'floor.end_cycle' when 'cycle.resume' then 'floor.end_cycle' when 'cycle.reopen' then 'floor.end_cycle' when 'cycle.laser_plan' then 'floor.end_cycle' when 'packet.split' then 'stock.boxes' when 'heat.round' then 'floor.end_cycle' when 'admin.override' then 'admin.manage'
    when 'reading.add' then 'floor.reading' when 'defect.report' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
    when 'machine.photos' then 'floor.photos' when 'recipe.change' then 'admin.manage' when 'cycle.start_time' then 'floor.start_cycle'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.output' then 'laser.receive' when 'laser.machines' then 'laser.receive' when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.cancel' then 'polish.supervise'
    when 'hold.release' then 'hold.manage'
    when 'batch.finish' then 'final.record'
    when 'stock.old_chocolate' then 'stock.purchase'
    when 'box.create' then 'stock.boxes' when 'box.put' then 'stock.boxes' when 'box.take' then 'stock.boxes' when 'box.edit' then 'stock.boxes'
    when 'cylinder.issue' then 'utility.entry' when 'cylinder.receive' then 'utility.entry'
    when 'final.details' then 'final.record' when 'owner.issue' then 'owner.issue' when 'owner.cancel' then 'owner.issue'
    -- '*' = no single right: the action checks the person itself (receiver / sender, station role, plain admin)
    when 'handover.confirm' then '*' when 'handover.reject' then '*' when 'handover.recall' then '*' when 'handover.override' then '*' when 'handover.resend' then '*'
    when 'laser.vault_return' then '*' when 'laser.vault_withdraw' then '*' when 'acid.boil' then '*'
    when 'result.edit' then 'admin.manage' when 'final.approve' then '*' when 'final.keep' then '*' end $function$;

CREATE OR REPLACE FUNCTION public.sync_apply(p_kind text, p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare need text := sync_required_permission(p_kind); r jsonb; v_ask boolean := false; v_ok uuid;
begin
  -- deny by default: an action nobody gave a right to is refused, never let through
  if need is null then raise exception 'UNKNOWN_KIND %', p_kind; end if;
  -- the owner only looks (0149): one gate for every action, with the few the owner is meant to do
  if coalesce((select is_owner from people where id = current_person_id()), false)
     and p_kind not in ('owner.issue', 'owner.cancel', 'recipe.change', 'handover.confirm', 'handover.reject', 'handover.recall') then
    raise exception 'OWNER_READ_ONLY (the owner screen only looks; an admin or the floor does this)'; end if;
  if need <> '*' and not can(need) then
    raise exception 'NOT_ALLOWED: % cannot "%"', (select name from people where id = current_person_id()), (select label from permissions where code = need);
  end if;
  if p_kind = 'handover.confirm' then return handover_confirm(p, p_at); end if;
  if p_kind = 'handover.reject' then return handover_reject(p, p_at); end if;
  if p_kind = 'handover.recall' then return handover_recall(p, p_at); end if;
  if p_kind = 'handover.override' then return handover_override(p, p_at); end if;
  if p_kind = 'handover.resend' then return handover_resend(p, p_at); end if;
  perform station_guard(p_kind, p);
  if p_kind = 'laser.machines' then return laser_machines_set(p, p_at); end if;
  if p_kind = 'laser.vault_return' then return vault_return(p, p_at); end if;
  if p_kind = 'laser.vault_withdraw' then return vault_withdraw(p, p_at); end if;
  if p_kind = 'polish.issue' then perform polish_faced_check(p, p_at); end if;
  if p_kind = 'laser.output' then r := laser_output(p, p_at); perform return_after(p_kind, p, p_at); return r; end if;
  if p_kind = 'acid.boil' then return acid_boil(p, p_at); end if;
  if p_kind = 'batch.continue' then return batch_continue(p, p_at); end if;
  if p_kind = 'result.edit' then return result_edit(p, p_at); end if;
  if p_kind in ('final.approve', 'final.keep') then return final_decide(p_kind, p, p_at); end if;
  -- Final needs an Admin (0149): signed on the spot with the Admin's PIN, else it is saved as a request and the batch stays usable
  if p_kind = 'batch.finish' and not is_plain_admin() then return final_request(p, p_at); end if;
  if p_kind = 'cycle.end' and coalesce((p->>'is_final')::boolean, false) then
    v_ok := final_approver(p);
    if v_ok is null then v_ask := true; p := p || '{"is_final": false}'::jsonb; end if;
  end if;
  if p_kind = 'cycle.start' and jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) = 0 and nullif(p->>'batch_id', '') is not null then
    p := p || coalesce((select jsonb_build_object('photos', jsonb_agg(jsonb_build_object('id', md5(coalesce(p->>'cycle_id', '') || (x->>'id'))::uuid, 'path', x->>'path', 'kind', 'plotting', 'taken_at', x->>'taken_at')))
                        from batch_continuation((p->>'batch_id')::uuid) k, jsonb_array_elements(k.photos) x where k.id is not null having count(*) > 0), '{}'::jsonb);
  end if;
  perform set_config('app.handover_to', coalesce(case when p_kind = 'owner.issue' then p->>'to_person' end, ''), true);
  perform set_config('app.returned_by', coalesce(case when p_kind = 'polish.receive' then p->>'returned_by' end, ''), true);
  r := sync_apply_core(p_kind, p, p_at);
  perform pr3_after(p_kind, p, r);
  perform signer_after(p_kind, p);
  perform return_after(p_kind, p, p_at);
  if v_ask and not coalesce((r->>'already')::boolean, false) then
    update cycles set final_requested_at = p_at, final_requested_by = coalesce(ended_by, current_person_id()) where id = (p->>'cycle_id')::uuid;
    r := r || '{"final_pending": true}'::jsonb;
  elsif v_ok is not null and not coalesce((r->>'already')::boolean, false) then
    perform final_log((p->>'cycle_id')::uuid, v_ok, 'approve', 'Approved with the Admin PIN at Result', p_at);
  elsif p_kind = 'cycle.start' then   -- grown again: an open Final request is answered by the start itself
    update cycles set final_requested_at = null, final_requested_by = null
     where final_requested_at is not null and batch_id = (select batch_id from cycles where id = nullif(p->>'cycle_id', '')::uuid);
  end if;
  return r;
end $function$;

-- ── 4. snapshots, reports, the Quick receive block: one text replaced in each live definition; stops if the text is not there
create or replace function public._m0150_patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if position(p_old in d) = 0 then raise exception '0150: % not patched (text not found: %)', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

select _m0150_patch('public.laser_output(jsonb, timestamptz)', 'CUT_BLOCK_NEEDS_PIECES', '  facing := ''Same Ht Facing''', $n$  if i.piece_type = 'block' and coalesce(j.processes, '{}') && array['Slice', 'Seed Remove'] then
    raise exception 'CUT_BLOCK_NEEDS_PIECES (enter the slices or the removed seed piece by piece; a block that came back uncut has its own entry)'; end if;
  facing := 'Same Ht Facing'$n$);

select _m0150_patch('public.laser_snapshot()', '''job_machines''', '    ''vault'', coalesce(', $n$    'job_machines', coalesce((select jsonb_object_agg(j.id, laser_job_machines_json(j.id)) from laser_jobs j
      where j.status in ('issued', 'partly_received') and j.deleted_at is null and j.issued_to_party is null and j.site_id = any(array(select visible_site_ids()))
        and exists (select 1 from laser_job_machines x where x.job_id = j.id and x.removed_at is null and x.deleted_at is null)), '{}'::jsonb),
    'vault', coalesce($n$);

select _m0150_patch('public.laser_register(integer)', '''machines''', '''lab_out'', (select', $n$'machines', laser_job_machine_codes(j.id), 'lab_out', (select$n$);
select _m0150_patch('public.laser_register(integer)', 'laser_job_operator', '''laser_in'', coalesce((select name from people where id = j.taken_by),',
  $n$'laser_in', coalesce((select name from people where id = laser_job_operator(j.id) and id is distinct from j.issued_to_person), (select name from people where id = j.taken_by),$n$);

select _m0150_patch('public.process_challan(text, uuid[])', 'laser_job_operator', '''issued_by'', (select name from people where id = j.issued_by), ''taken_by'', (select name from people where id = j.taken_by),' || chr(10) || '          ''rate'', j.rate',
  $n$'issued_by', (select name from people where id = j.issued_by),
          'taken_by', coalesce((select name from people where id = laser_job_operator(j.id) and id is distinct from j.issued_to_person), (select name from people where id = j.taken_by)),
          'machines', case when j.issued_to_party is null then laser_job_machine_codes(j.id) else '[]'::jsonb end,
          'rate', j.rate$n$);

select _m0150_patch('public.laser_loss_report_core(date, date)', '''machines''', '''to'', coalesce((select name from people where id = j.issued_to_person),',
  $n$'machines', laser_job_machine_codes(j.id), 'to', coalesce((select name from people where id = laser_job_operator(j.id)),$n$);
select _m0150_patch('public.laser_loss_report_core(date, date)', 'pp.id = laser_job_operator', 'left join people pp on pp.id = j.issued_to_person', 'left join people pp on pp.id = laser_job_operator(j.id)');

select _m0150_patch('public.station_efficiency(text, integer)', 'laser_job_machines', 'exists (select 1 from laser_jobs j where j.machine_id = m.id and j.deleted_at is null',
  'exists (select 1 from laser_job_machines x join laser_jobs j on j.id = x.job_id where x.machine_id = m.id and x.removed_at is null and x.deleted_at is null and j.deleted_at is null');
select _m0150_patch('public.station_efficiency(text, integer)', 'laser_job_operator', 'from laser_jobs j left join people pe on pe.id = j.issued_to_person', 'from laser_jobs j left join people pe on pe.id = laser_job_operator(j.id)');

select _m0150_patch('public.stock_zones(integer)', 'laser_job_machine_label', 'coalesce(m.code || '' '' || m.name, case when j.issued_to_party', 'coalesce(laser_job_machine_label(j.id), case when j.issued_to_party');
select _m0150_patch('public.stock_zones(integer)', 'on j.id = i.job_id /* 0150 */', 'join laser_jobs j on j.id = i.job_id left join laser_machines m on m.id = j.machine_id', 'join laser_jobs j on j.id = i.job_id /* 0150 */');

revoke all on function public.laser_job_machines_json(uuid), public.laser_job_machine_codes(uuid), public.laser_job_machine_label(uuid), public.laser_job_operator(uuid),
  public.laser_machines_sync(uuid), public.laser_machines_set(jsonb, timestamptz), public.pr3_after(text, jsonb, jsonb), public.handover_accepted(handovers),
  public.handover_confirm(jsonb, timestamptz), public.sync_apply(text, jsonb, timestamptz) from public, anon, authenticated;
drop function public._m0150_patch(regprocedure, text, text, text);
