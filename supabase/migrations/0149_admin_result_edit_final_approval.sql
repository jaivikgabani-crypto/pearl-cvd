-- 0149 (22-12-2026): admin result correction, Final approval, one laser board, tighter write gates.
--  1. result.edit   : an Admin (never the owner) corrects a completed cycle: weight, heights, reason, end time, Final, Chocolate <-> Separate.
--                     One transaction, every figure recomputed, full before / after + reason kept in admin_overrides (append-only).
--  2. final.approve / final.keep : a Final marked by anyone but an Admin is saved as a request (cycles.final_requested_at); the batch is
--                     not closed until an Admin approves. An Admin PIN at Result approves at once. "Mark batch finished" follows the same rule.
--  3. handovers     : a laser job may be accepted / sent back by anyone on the laser team (own PIN, handovers.done_by), not only the named person.
--  4. sync_apply    : deny by default, the owner is read-only through one gate, boxes and packets have their own right (stock.boxes).
--  5. snapshots     : cycle-wide defect remarks, cleaning signers, open Final requests, who accepted each laser job, the site's staff list.
--  6. dashboard     : machine use counts each hour once (overlapping cycles gave PE01 172 %).
-- Safe to run twice. Nothing here changes existing rows except the new right's rows.

-- ── 0. helper used only inside this file: replace one text in a function's live definition; stops if the text is not there
create or replace function public._m0149_patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if position(p_old in d) = 0 then raise exception '0149: % not patched (text not found: %)', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── 1. columns, checks, the new right
alter table public.cycles add column if not exists final_requested_at timestamptz;
alter table public.cycles add column if not exists final_requested_by uuid references public.people(id);
create index if not exists cycles_final_requested on public.cycles(final_requested_at) where final_requested_at is not null;
do $$ begin
  -- cycles is read by column grants on some set-ups: give the new columns the same readers
  if has_column_privilege('authenticated', 'public.cycles', 'is_final', 'select') then
    grant select (final_requested_at, final_requested_by) on public.cycles to authenticated; end if;
end $$;
alter table public.admin_overrides drop constraint if exists admin_overrides_kind_check;
alter table public.admin_overrides add constraint admin_overrides_kind_check
  check (kind in ('start_at', 'shutdown_at', 'skip_step', 'backlog', 'polish_unfaced', 'handover_receipt', 'result_edit', 'final_approval'));

insert into public.permissions(code, label, grp, sort_order) values ('stock.boxes', 'Boxes & packets: make, put in, take out, split', 'Stock', 34)
  on conflict (code) do nothing;
insert into public.role_permissions(role, code)
  select r::app_role, 'stock.boxes' from unnest(array['operator', 'supervisor', 'laser', 'polish', 'admin']) r on conflict do nothing;
-- someone whose stock right was taken away could not use boxes before: keep it so
insert into public.person_permissions(person_id, code, allowed)
  select person_id, 'stock.boxes', false from public.person_permissions where code = 'stock.view' and not allowed on conflict do nothing;

CREATE OR REPLACE FUNCTION public.person_can(p_person uuid, p_code text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when p.role = 'admin' then not (p.is_owner and p_code = 'stock.boxes')   -- the owner only looks
              else coalesce((select pp.allowed from person_permissions pp where pp.person_id = p.id and pp.code = p_code),
                            exists (select 1 from role_permissions rp where rp.role = p.role and rp.code = p_code)) end
  from people p where p.id = p_person and p.active
$function$;

-- ── 2. every action → the right it needs (null = unknown → refused)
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
    when 'laser.output' then 'laser.receive' when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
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

CREATE OR REPLACE FUNCTION public.station_guard(p_kind text, p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r text := (select role::text from people where id = current_person_id()); own boolean := coalesce((select is_owner from people where id = current_person_id()), false);
begin
  if p_kind in ('admin.override', 'result.edit') then
    if not is_plain_admin() then raise exception 'ADMIN_ONLY (only an admin can make a special override)'; end if;
  elsif p_kind = 'acid.boil' then
    if own or coalesce(r, '') not in ('operator', 'polish', 'supervisor', 'admin') then raise exception 'ROLE_LOCKED (acid boiling: lab operator, polish operator, shift incharge or admin)'; end if;
  elsif p_kind like 'laser.%' then
    if own or coalesce(r, '') not in ('laser', 'admin', 'supervisor') then raise exception 'ROLE_LOCKED (laser work: laser operator, admin or shift incharge)'; end if;
  elsif p_kind like 'polish.%' then
    -- the laser may send its own faced output straight to polish (Receive → polish)
    if own or not (coalesce(r, '') in ('polish', 'admin', 'supervisor') or (r = 'laser' and p_kind = 'polish.issue' and nullif(p->>'from_laser_job', '') is not null)) then
      raise exception 'ROLE_LOCKED (polish work: polish operator, admin or shift incharge)'; end if;
  end if;
  if p_kind in ('polish.issue', 'laser.issue', 'owner.issue') and nullif(p->>'batch_id', '') is not null and batch_acid_pending((p->>'batch_id')::uuid) then
    raise exception 'ACID_BOILING_PENDING (boil the polished pieces in acid first)'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.acid_boil(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j polish_jobs; rr text;
begin
  if exists (select 1 from acid_boilings where id = (p->>'id')::uuid) then return jsonb_build_object('id', p->>'id', 'already', true); end if;
  select * into j from polish_jobs where id = (p->>'job_id')::uuid for update;
  if j.id is null or j.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_POLISH_JOB'; end if;
  if j.status <> 'received' then raise exception 'POLISH_NOT_RECEIVED (receive the polish job first)'; end if;
  if j.acid_status = 'done' then return jsonb_build_object('job_id', j.id, 'already', true); end if;
  select role::text into rr from people where id = (p->>'receiver_id')::uuid and active and not coalesce(is_owner, false);
  if coalesce(rr, '') not in ('operator', 'polish', 'supervisor', 'admin') then raise exception 'RECEIVER_NOT_ALLOWED (lab operator, polish operator, shift incharge or admin)'; end if;
  insert into acid_boilings(id, polish_job_id, receiver_id, note, at, person_id)
  values ((p->>'id')::uuid, j.id, (p->>'receiver_id')::uuid, nullif(trim(p->>'note'), ''), p_at, current_person_id());
  update polish_jobs set acid_status = 'done' where id = j.id;
  perform floor_add_photos(p->'photos', j.site_id, 'polish_job', j.id, 'acid');
  return jsonb_build_object('job_id', j.id, 'acid', 'done');
end $function$;

-- ── 3. result figures from the piece heights: one rule, the same as floor_cycle_end_core (start and final over the SAME pieces)
create or replace function public.cycle_recalc(p_cycle uuid) returns void language plpgsql security definer set search_path = public as $$
declare c cycles; abh numeric; ag numeric; mx numeric; mn numeric; mss numeric; net numeric;
begin
  select * into c from cycles where id = p_cycle;
  select avg(start_height) filter (where final_height > 0), avg(final_height) filter (where final_height > 0),
         max(final_height) filter (where final_height > 0), min(final_height) filter (where final_height > 0)
    into abh, ag, mx, mn from cycle_cell_heights where cycle_id = c.id;
  if ag is null then return; end if;   -- no final height: nothing to compute from, the stored figures stay
  net := ag - abh;
  select max(start_width) into mss from batch_cells where batch_id = c.batch_id;
  update cycles set avg_batch_height = round(abh, 2), avg_growth = round(ag, 2), net_height = round(net, 2),
    avg_growth_rate = case when run_hours > 0 then round(net * 1000 / run_hours, 2) end,
    max_growth_rate = case when run_hours > 0 then round((mx - abh) * 1000 / run_hours, 2) end,
    min_growth_rate = case when run_hours > 0 then round((mn - abh) * 1000 / run_hours, 2) end,
    max_seed_size = round(mss, 2), mkb_pct = case when mss > 0 then round(net * 100 / mss, 2) end
  where id = c.id;
end $$;

-- the whole result as it stands, for the before / after of an edit
create or replace function public.result_facts(p_cycle uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('output', c.output_type, 'output_weight', c.output_weight, 'weight_entering', c.weight_entering, 'net_weight', c.net_weight,
    'is_final', c.is_final, 'end_at', c.end_at, 'shutdown_at', c.shutdown_at, 'run_hours', c.run_hours, 'end_reason', (select name from closure_reasons where id = c.end_reason_id),
    'avg_start_height', c.avg_batch_height, 'avg_final_height', c.avg_growth, 'net_height', c.net_height, 'avg_growth_rate', c.avg_growth_rate, 'max_growth_rate', c.max_growth_rate,
    'min_growth_rate', c.min_growth_rate, 'mkb_pct', c.mkb_pct, 'ct_per_hour', case when c.run_hours > 0 then round(c.net_weight / c.run_hours, 4) end,
    'chocolate_no', (select chocolate_no from chocolates where id = c.output_chocolate_id), 'chocolate_weight', (select weight from chocolates where id = c.output_chocolate_id),
    'heights', (select jsonb_object_agg(bc.cell_no::text, h.final_height) from cycle_cell_heights h join batch_cells bc on bc.id = h.cell_id where h.cycle_id = c.id))
  from cycles c where c.id = p_cycle $$;

-- what can no longer be corrected, and why (null = free). The edit screen shows these and result_edit enforces the same ones.
create or replace function public.result_edit_locks(p_cycle uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c cycles; ch chocolates; nxt int; at_laser boolean; handed boolean; polish boolean; used boolean; lasered boolean; v_final text; v_out text; v_w text;
begin
  select * into c from cycles where id = p_cycle;
  if c.id is null or c.status <> 'completed' then return '{}'::jsonb; end if;
  select * into ch from chocolates where id = c.output_chocolate_id;
  select min(cycle_no) into nxt from cycles where batch_id = c.batch_id and cycle_no > c.cycle_no and deleted_at is null and status <> 'cancelled';
  at_laser := ch.id is not null and exists (select 1 from laser_job_inputs i join laser_jobs j on j.id = i.job_id
                                            where i.piece_id = ch.id and i.status in ('pending', 'received') and j.deleted_at is null);
  lasered := at_laser or exists (select 1 from laser_jobs j where j.batch_id = c.batch_id and j.issued_at >= c.end_at and j.status <> 'cancelled' and j.deleted_at is null);
  handed := exists (select 1 from owner_issue_pieces op join owner_issues oi on oi.id = op.issue_id where op.batch_id = c.batch_id and oi.status <> 'cancelled' and oi.deleted_at is null);
  polish := exists (select 1 from polish_jobs where batch_id = c.batch_id and status = 'issued' and deleted_at is null);
  used := exists (select 1 from batch_cells bc left join seeds s on s.id = bc.seed_id left join blocks k on k.id = bc.block_id
                   where bc.batch_id = c.batch_id and bc.held_at_cycle is null and bc.released_at is null
                     and coalesce(k.status, s.status) in ('at_laser', 'at_polish', 'issued', 'scrapped')
                      or (bc.batch_id = c.batch_id and bc.held_at_cycle is null and bc.released_at is null and c.output_type = 'pieces' and coalesce(k.status, s.status) = 'consumed'));
  v_final := case when nxt is not null then 'Cycle ' || nxt || ' has already started'
                  when handed then 'Already handed over to the owner'
                  when polish then 'At polish: receive it first'
                  when used then 'A piece is at the laser / polish or already used' end;
  v_out := coalesce(v_final, case when lasered then case when ch.id is not null then ch.chocolate_no || ' has already been issued to the laser' else 'Already issued to the laser' end
                                  when exists (select 1 from polish_jobs where batch_id = c.batch_id and issued_at >= c.end_at and status <> 'cancelled' and deleted_at is null) then 'Already polished'
                                  when exists (select 1 from batch_continuations where batch_id = c.batch_id and after_cycle = c.cycle_no and deleted_at is null) then 'Already measured for the next cycle' end);
  v_w := case when at_laser then ch.chocolate_no || ' has been issued to the laser: its loss is counted from this weight' end;
  return jsonb_strip_nulls(jsonb_build_object('is_final', v_final, 'output', v_out, 'weight', v_w));
end $$;

-- the batch is finished (same steps as the Final tick at Result). A chocolate at the laser is fine: it comes back as finished pieces.
create or replace function public.cycle_make_final(p_cycle uuid) returns void language plpgsql security definer set search_path = public as $$
declare c cycles;
begin
  select * into c from cycles where id = p_cycle for update;
  if exists (select 1 from cycles where batch_id = c.batch_id and deleted_at is null and (status = 'running' or (status = 'completed' and cycle_no > c.cycle_no))) then
    raise exception 'NEXT_CYCLE_STARTED (this batch is already growing again)'; end if;
  if exists (select 1 from polish_jobs where batch_id = c.batch_id and status = 'issued' and deleted_at is null) then raise exception 'BATCH_AT_POLISH (receive it from polish first)'; end if;
  if c.output_type = 'pieces' and exists (select 1 from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = c.batch_id and bc.held_at_cycle is null and k.status = 'at_laser') then
    raise exception 'BATCH_AT_LASER (receive it from the laser first)'; end if;
  update cycles set is_final = true, final_requested_at = null, final_requested_by = null where id = c.id;
  update batches set status = 'completed' where id = c.batch_id;
  update molies set status = 'available' where status = 'in_use' and id in (select moly_id from batch_molies where batch_id = c.batch_id);
  update machine_state set batch_id = null where batch_id = c.batch_id and state <> 'operational';
  if c.output_type = 'pieces' then
    update seeds set status = 'finished' where status in ('in_batch', 'available') and id in (select seed_id from batch_cells where batch_id = c.batch_id and held_at_cycle is null and released_at is null);
    update blocks set status = 'finished' where status in ('in_batch', 'available') and id in (select block_id from batch_cells where batch_id = c.batch_id and held_at_cycle is null and released_at is null);
  else   -- grown into one chocolate: the pieces are inside it
    update seeds set status = 'consumed', grow_count = grow_count + 1 where status = 'in_batch' and id in (select seed_id from batch_cells where batch_id = c.batch_id and held_at_cycle is null);
    update blocks set status = 'consumed', grow_count = grow_count + 1 where status = 'in_batch' and id in (select block_id from batch_cells where batch_id = c.batch_id and held_at_cycle is null);
  end if;
end $$;

-- Final taken off again: the batch waits for its next cycle. A moly that went into another batch meanwhile leaves this one (picked again at Start cycle).
create or replace function public.cycle_undo_final(p_cycle uuid) returns void language plpgsql security definer set search_path = public as $$
declare c cycles;
begin
  select * into c from cycles where id = p_cycle for update;
  update cycles set is_final = false, final_requested_at = null, final_requested_by = null where id = c.id;
  update batches set status = 'growing' where id = c.batch_id;
  delete from batch_molies bm using molies mo where bm.batch_id = c.batch_id and mo.id = bm.moly_id
    and (mo.status = 'scrapped' or (mo.status = 'in_use' and exists (select 1 from batch_molies o join batches ob on ob.id = o.batch_id
         where o.moly_id = mo.id and o.batch_id <> c.batch_id and ob.status in ('loaded', 'growing') and ob.deleted_at is null)));
  update molies set status = 'in_use' where status = 'available' and id in (select moly_id from batch_molies where batch_id = c.batch_id);
  update seeds set status = 'in_batch', grow_count = case when status = 'consumed' then greatest(grow_count - 1, 0) else grow_count end
   where status in ('finished', 'available', 'consumed') and id in (select seed_id from batch_cells where batch_id = c.batch_id and held_at_cycle is null and released_at is null);
  update blocks set status = 'in_batch', grow_count = case when status = 'consumed' then greatest(grow_count - 1, 0) else grow_count end
   where status in ('finished', 'available', 'consumed') and id in (select block_id from batch_cells where batch_id = c.batch_id and held_at_cycle is null and released_at is null);
end $$;

-- ── 4. Admin edit of a result
create or replace function public.result_edit(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid := coalesce(nullif(p->>'override_id', '')::uuid, gen_random_uuid()); v_reason text := nullif(trim(p->>'reason'), '');
  c cycles; nx cycles; ch chocolates; lk jsonb; was jsonb; now_ jsonb; h jsonb; v_cell uuid; v_old numeric; v_new numeric; v_w numeric; v_out text; v_fin boolean; v_end timestamptz;
  v_seg timestamptz; v_avg_old numeric; v_avg numeric; v_fields text[] := '{}'; v_heights boolean := false; v_touched boolean := false;
begin
  if exists (select 1 from admin_overrides where id = v_id) then return jsonb_build_object('override_id', v_id, 'cycle_id', p->>'cycle_id', 'already', true); end if;
  if not is_plain_admin() then raise exception 'ADMIN_ONLY (an admin, not the owner, corrects a result)'; end if;
  if v_reason is null then raise exception 'REASON_REQUIRED (one line: why)'; end if;
  select * into c from cycles where id = nullif(p->>'cycle_id', '')::uuid and deleted_at is null for update;
  if c.id is null or c.site_id not in (select visible_site_ids()) then raise exception 'CYCLE_NOT_FOUND'; end if;
  if c.status <> 'completed' then raise exception 'NO_RESULT_YET (the cycle has no result to correct)'; end if;
  perform 1 from batches where id = c.batch_id for update;
  lk := result_edit_locks(c.id); was := result_facts(c.id);
  v_out := coalesce(nullif(p->>'output', ''), c.output_type); v_fin := coalesce((p->>'is_final')::boolean, c.is_final);
  if v_out not in ('chocolate', 'pieces') then raise exception 'BAD_OUTPUT'; end if;
  v_w := coalesce(jnum(p, 'output_weight'), c.output_weight); v_avg_old := c.avg_growth;
  select * into nx from cycles where batch_id = c.batch_id and cycle_no > c.cycle_no and deleted_at is null and status <> 'cancelled' order by cycle_no limit 1 for update;

  -- what is locked is refused as a whole: nothing is half saved
  if v_fin is distinct from c.is_final then
    if lk ? 'is_final' then raise exception 'FINAL_LOCKED (%)', lk->>'is_final'; end if; v_fields := v_fields || 'Final'::text; end if;
  if v_out <> c.output_type then
    if lk ? 'output' then raise exception 'OUTPUT_LOCKED (%)', lk->>'output'; end if; v_fields := v_fields || 'Ended as'::text; end if;
  if v_w is distinct from c.output_weight then
    if lk ? 'weight' then raise exception 'WEIGHT_LOCKED (%)', lk->>'weight'; end if;
    if v_w <= 0 then raise exception 'WEIGHT_MUST_BE_POSITIVE'; end if; v_fields := v_fields || 'Weight'::text; end if;

  -- reason and end time
  if nullif(p->>'end_reason_id', '') is not null and (p->>'end_reason_id')::uuid is distinct from c.end_reason_id then
    if not exists (select 1 from closure_reasons where id = (p->>'end_reason_id')::uuid) then raise exception 'UNKNOWN_REASON'; end if;
    update cycles set end_reason_id = (p->>'end_reason_id')::uuid, shutdown_reason_id = case when shutdown_at is not null then (p->>'end_reason_id')::uuid else shutdown_reason_id end where id = c.id;
    v_fields := v_fields || 'End reason'::text; end if;
  v_end := nullif(p->>'end_at', '')::timestamptz;
  -- the form shows minutes: the same minute is no change
  if v_end is not null and date_trunc('minute', v_end) is distinct from date_trunc('minute', c.end_at) then
    if v_end <= c.start_at then raise exception 'END_BEFORE_START'; end if;
    if v_end > now() + interval '5 minutes' then raise exception 'END_TIME_IN_THE_FUTURE'; end if;
    if exists (select 1 from cycles o where o.id <> c.id and o.deleted_at is null and o.status <> 'cancelled' and o.start_at >= c.end_at and o.start_at < v_end
               and (o.batch_id = c.batch_id or o.machine_id = c.machine_id)) then raise exception 'END_AFTER_NEXT_START (the next cycle had already started)'; end if;
    select max(start_at) into v_seg from cycle_segments where cycle_id = c.id and deleted_at is null;
    if v_seg is not null and v_end <= v_seg then raise exception 'END_BEFORE_LAST_RESUME (methane was resumed after that time)'; end if;
    -- shut down first, then the result: the growth ends at the shut-down, so both move together (its trigger moves the last segment)
    update cycles set end_at = v_end, shutdown_at = case when shutdown_at is not null then v_end end where id = c.id;
    update cycles set run_hours = case when exists (select 1 from cycle_segments where cycle_id = c.id) then round(cycle_deposition_hours(c.id), 2)
                                       else round((extract(epoch from v_end - c.start_at) / 3600)::numeric, 2) end where id = c.id;
    v_fields := v_fields || 'End time'::text; v_heights := true; end if;

  -- heights: the cell's final height; carried on where the same figure was used next (the block's size, the next cycle's start height)
  perform set_config('app.importing', 'on', true);   -- a correction is not a new measurement in the piece history
  for h in select value from jsonb_array_elements(coalesce(p->'heights', '[]'::jsonb)) loop
    v_new := jnum(h, 'final');
    select cch.cell_id, cch.final_height into v_cell, v_old from cycle_cell_heights cch join batch_cells bc on bc.id = cch.cell_id
     where cch.cycle_id = c.id and bc.cell_no = (h->>'cell_no')::int;
    if v_cell is null then raise exception 'UNKNOWN_CELL %', h->>'cell_no'; end if;
    if coalesce(v_new, 0) <= 0 or v_new > 50 then raise exception 'HEIGHT_REQUIRED cell %', h->>'cell_no'; end if;
    if v_new is distinct from v_old then
      update cycle_cell_heights set final_height = v_new where cycle_id = c.id and cell_id = v_cell;
      if nx.id is null then
        update blocks k set height = v_new, size_band_id = coalesce(band_for_height(v_new), size_band_id) from batch_cells bc
         where bc.id = v_cell and k.id = bc.block_id and k.height = v_old and k.status in ('in_batch', 'finished', 'available');
      else
        update cycle_cell_heights set start_height = v_new where cycle_id = nx.id and cell_id = v_cell and start_height = v_old;
        if found then v_touched := true; end if;
      end if;
      v_heights := true; if not 'Heights' = any(v_fields) then v_fields := v_fields || 'Heights'::text; end if;
    end if;
  end loop;
  perform set_config('app.importing', 'off', true);
  if v_heights then perform cycle_recalc(c.id); end if;
  select avg_growth into v_avg from cycles where id = c.id;

  -- Final is taken off before a change of form and put back after it, so the pieces' states always follow one path
  if c.is_final and (not v_fin or v_out <> c.output_type) then perform cycle_undo_final(c.id); end if;

  perform set_config('app.event_note', 'Corrected by Admin: ' || left(v_reason, 200), true);
  if v_out <> c.output_type and v_out = 'pieces' then
    update chocolates set status = 'consumed', current_weight = 0, deleted_at = now() where id = c.output_chocolate_id;
    update cycles set output_type = 'pieces', output_chocolate_id = null where id = c.id;
    perform cycle_pieces_to_blocks(c.id, p_at);
  elsif v_out <> c.output_type then
    -- the same chocolate comes back when this cycle had one before (its printed CH number stays right), else a new number
    select * into ch from chocolates where origin_cycle_id = c.id and deleted_at is not null order by deleted_at desc limit 1;
    if ch.id is not null then
      update chocolates set deleted_at = null, status = 'available', weight = v_w, current_weight = v_w, height = v_avg where id = ch.id;
    else
      insert into chocolates(chocolate_no, barcode, site_id, batch_id, origin_cycle_id, weight, current_weight, height, color_id, stress_id, total_pieces, status)
      values ('CH_' || next_number('chocolate_no'), '5' || lpad(next_number('barcode_chocolate')::text, 9, '0'), c.site_id, c.batch_id, c.id, v_w, v_w, v_avg,
              (select id from colors where code = 'WHITE'), (select id from stress_types where code = 'T2'), (select total_pieces from batches where id = c.batch_id), 'available')
      returning * into ch;
    end if;
    update cycles set output_type = 'chocolate', output_chocolate_id = ch.id where id = c.id;
  elsif c.output_chocolate_id is not null and v_out = 'chocolate' then
    -- the linked chocolate follows while the laser has not touched it (the weight lock above); a faced height stays
    update chocolates set weight = v_w, current_weight = case when current_weight is not distinct from c.output_weight then v_w else current_weight end,
           height = case when height is not distinct from v_avg_old then v_avg else height end
     where id = c.output_chocolate_id and not (lk ? 'weight');
  end if;
  perform set_config('app.event_note', '', true);

  update cycles set output_weight = v_w, net_weight = case when v_w is not null and weight_entering is not null then v_w - weight_entering else net_weight end where id = c.id;
  -- the next cycle went in with this weight: its weight in (and what it grew) follows
  if nx.id is not null and nx.weight_entering is not null and nx.weight_entering = c.output_weight and v_w <> c.output_weight then
    update cycles set weight_entering = v_w, net_weight = case when output_weight is not null then output_weight - v_w else net_weight end where id = nx.id; end if;
  if v_touched and nx.status = 'completed' then perform cycle_recalc(nx.id); end if;

  if v_fin and not (select is_final from cycles where id = c.id) then perform cycle_make_final(c.id);
  elsif c.final_requested_at is not null and not v_fin and v_fields && array['Final'] then update cycles set final_requested_at = null, final_requested_by = null where id = c.id; end if;
  if cardinality(v_fields) = 0 then raise exception 'NOTHING_CHANGED'; end if;

  now_ := result_facts(c.id);
  insert into admin_overrides(id, site_id, kind, machine_id, cycle_id, field, old_value, new_value, reason, at, person_id, device_id)
  values (v_id, c.site_id, 'result_edit', c.machine_id, c.id, array_to_string(v_fields, ', '), was, now_, left(v_reason, 300), p_at, current_person_id(), (current_device()).id);
  return jsonb_build_object('override_id', v_id, 'cycle_id', c.id, 'fields', to_jsonb(v_fields), 'chocolate_no', now_->>'chocolate_no', 'result', now_);
end $$;

-- ── 5. Final approval
-- the Admin behind a Final: the Admin who entered their PIN for it on this phone (PINs are checked on the phone, like signed_by), else the
-- signer. An operator who signs on a phone where an Admin is signed in is not an approval.
create or replace function public.final_approver(p jsonb) returns uuid language sql stable security definer set search_path = public as $$
  with adm as (select pe.id from people pe where pe.active and pe.deleted_at is null and pe.role = 'admin' and not coalesce(pe.is_owner, false))
  select coalesce((select id from adm where id::text = p->>'final_approved_by'),
    case when nullif(p->>'signed_by', '') is not null then (select id from adm where id::text = p->>'signed_by')
         when is_plain_admin() then current_person_id() end) $$;

create or replace function public.final_log(p_cycle uuid, p_by uuid, p_what text, p_reason text, p_at timestamptz) returns void language sql security definer set search_path = public as $$
  insert into admin_overrides(id, site_id, kind, machine_id, cycle_id, field, old_value, new_value, reason, at, person_id, device_id)
  select gen_random_uuid(), c.site_id, 'final_approval', c.machine_id, c.id, p_what,
         jsonb_strip_nulls(jsonb_build_object('requested_at', c.final_requested_at, 'requested_by', (select name from people where id = c.final_requested_by))),
         jsonb_build_object('is_final', p_what = 'approve', 'avg_final_height', c.avg_growth, 'cycle_no', c.cycle_no), left(p_reason, 300), p_at, p_by, (current_device()).id
  from cycles c where c.id = p_cycle $$;

create or replace function public.final_decide(p_kind text, p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare c cycles; v_by uuid := final_approver(p); v_ok boolean := p_kind = 'final.approve'; v_reason text := nullif(trim(p->>'reason'), '');
begin
  if v_by is null then raise exception 'ADMIN_ONLY (an admin approves a Final with their own PIN)'; end if;
  select * into c from cycles where id = nullif(p->>'cycle_id', '')::uuid and deleted_at is null for update;
  if c.id is null or c.site_id not in (select visible_site_ids()) then raise exception 'CYCLE_NOT_FOUND'; end if;
  if c.final_requested_at is null then
    if c.is_final = v_ok then return jsonb_build_object('cycle_id', c.id, 'is_final', c.is_final, 'already', true); end if;
    raise exception 'ALREADY_DECIDED (this Final request is closed; use Edit result to change it)'; end if;
  perform final_log(c.id, v_by, case when v_ok then 'approve' else 'keep' end, coalesce(v_reason, case when v_ok then 'Approved as Final' else 'Kept for the next cycle' end), p_at);
  if v_ok then perform cycle_make_final(c.id);
  else update cycles set final_requested_at = null, final_requested_by = null where id = c.id; end if;
  return jsonb_build_object('cycle_id', c.id, 'batch_id', c.batch_id, 'is_final', v_ok);
end $$;

-- "Mark batch finished" by anyone but an Admin: the same request
create or replace function public.final_request(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare b batches; lc cycles;
begin
  select * into b from batches where id = nullif(p->>'batch_id', '')::uuid and deleted_at is null for update;
  if b.id is null or b.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_BATCH'; end if;
  if b.status = 'completed' then return jsonb_build_object('batch_id', b.id, 'already', true); end if;
  if exists (select 1 from cycles where batch_id = b.id and status = 'running' and deleted_at is null) then raise exception 'BATCH_IS_GROWING (end the cycle first)'; end if;
  select * into lc from cycles where batch_id = b.id and status = 'completed' and deleted_at is null order by cycle_no desc limit 1;
  if lc.id is null then raise exception 'NO_CYCLE_YET (a batch is finished after its last cycle)'; end if;
  update cycles set final_requested_at = coalesce(final_requested_at, p_at), final_requested_by = coalesce(final_requested_by, current_person_id()) where id = lc.id;
  return jsonb_build_object('batch_id', b.id, 'cycle_id', lc.id, 'cycle_no', lc.cycle_no, 'final_pending', true);
end $$;

-- open requests for the Admin desk
create or replace function public.final_requests() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('cycle_id', c.id, 'batch_id', c.batch_id, 'batch_no', b.batch_no, 'machine', m.code, 'ident_machine', (select code from machines where id = b.ident_machine_id),
      'ident_run', coalesce(b.ident_run, c.run_no, c.kodllin_job_no), 'cycle_no', c.cycle_no, 'avg_final', c.avg_growth, 'output', c.output_type, 'weight', c.output_weight,
      'chocolate_no', (select chocolate_no from chocolates where id = c.output_chocolate_id), 'at', c.final_requested_at, 'by', (select name from people where id = c.final_requested_by))
      order by c.final_requested_at), '[]'::jsonb)
  from cycles c join batches b on b.id = c.batch_id join machines m on m.id = c.machine_id
  where c.final_requested_at is not null and c.deleted_at is null and b.deleted_at is null and c.site_id = any(array(select visible_site_ids())) $$;

-- ── 6. the laser team shares its jobs: anyone on it may accept or send back (not the sender themselves); other handovers stay personal
create or replace function public.handover_for_me(h handovers, me uuid) returns boolean language sql stable security definer set search_path = public as $$
  select me is not null and (h.to_person = me or (h.kind = 'laser' and h.from_person is distinct from me and exists (
    select 1 from people p where p.id = me and p.role = 'laser' and p.active and p.deleted_at is null and not coalesce(p.is_owner, false)
      and (p.home_site_id = h.site_id or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = h.site_id))))) $$;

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
  return jsonb_build_object('id', h.id, 'ref_no', h.ref_no, 'status', 'accepted');
end $function$;

CREATE OR REPLACE FUNCTION public.handover_reject(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare h handovers := handover_get(p); me uuid := current_person_id(); why text := nullif(trim(coalesce(p->>'reason', '')), '');
begin
  if h.status = 'rejected' then return jsonb_build_object('id', h.id, 'already', true); end if;
  if h.status <> 'pending_receipt' then raise exception 'HANDOVER_IS_% (nothing to reject)', upper(h.status); end if;
  if not handover_for_me(h, me) then
    raise exception 'ONLY_RECEIVER_CAN_REJECT (% must do it on their phone)', (select name from people where id = h.to_person); end if;
  if why is null then raise exception 'REASON_REQUIRED (what does not match)'; end if;
  update handovers set status = 'rejected', done_at = p_at, done_by = me, reason = why where id = h.id;
  perform handover_undo(h, 'Rejected by ' || (select name from people where id = me) || ': ' || why, p_at);
  return jsonb_build_object('id', h.id, 'ref_no', h.ref_no, 'status', 'rejected');
end $function$;

select _m0149_patch('public.my_handovers(uuid)', 'handover_for_me', '''mine'', h.to_person = me,', '''mine'', coalesce(handover_for_me(h, me), false), ''to_me'', h.to_person = me,');
select _m0149_patch('public.scan_lookup(text)', 'handover_for_me', 'h.status = ''pending_receipt'' and h.to_person = me', 'h.status = ''pending_receipt'' and handover_for_me(h, me)');
select _m0149_patch('public.laser_snapshot()', '''accepted''', '    ''vault_admins'',', $n$    -- who accepted each open job (handovers.done_by: with a shared team it need not be the named person)
    'accepted', coalesce((select jsonb_object_agg(h.id, jsonb_build_object('by', (select name from people where id = h.done_by), 'at', h.done_at))
      from handovers h join laser_jobs j on j.id = h.id where h.kind = 'laser' and h.status = 'accepted' and h.deleted_at is null and j.deleted_at is null
       and j.status in ('issued', 'partly_received') and j.site_id = any(array(select visible_site_ids()))), '{}'::jsonb),
    'vault_admins',$n$);

-- ── 7. the site's staff for pickers and names: no PIN, no rights, whatever people this device may sign in
select _m0149_patch('public.device_bootstrap(text)', '''staff''', '    ''server_time'', now()', $n$    'staff', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role, 'owner', coalesce(p.is_owner, false), 'shift', p.shift) order by p.name)
               from people p where p.active and p.deleted_at is null
                 and (p.home_site_id = d.site_id or p.role = 'admin' or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = d.site_id))), '[]'::jsonb),
    'server_time', now()$n$);

-- ── 8. floor snapshot: cleaning signers, the cycle's defect remarks (one parser stays in the app: lib/runInsight), open Final requests
select _m0149_patch('public.floor_snapshot()', '''checklist_signed''', '        ''checklist_complete'',', $n$        'checklist_signed', (select coalesce(jsonb_agg(jsonb_build_object('step_no', rs.step_no, 'at', rs.done_at, 'by', pe.name) order by rs.done_at desc), '[]'::jsonb)
                             from checklist_run_steps rs left join people pe on pe.id = rs.done_by where rs.run_id = s.checklist_run_id and rs.deleted_at is null),
        'checklist_complete',$n$);
select _m0149_patch('public.floor_snapshot()', '''defect_remarks''', '                     ''start_heights'',', $n$                     -- up to 8 different remarks that name a defect, serious words first, so a newer "ok" reading never hides an older crack
                     'defect_remarks', (select coalesce(jsonb_agg(jsonb_build_object('at', q.at, 'remark', q.remark) order by q.at desc), '[]'::jsonb) from (
                        select max(rr.taken_at) at, trim(rr.remark) remark from readings rr
                         where rr.machine_id = m.id and rr.taken_at >= c.start_at and rr.deleted_at is null and coalesce(rr.cycle_id, c.id) = c.id
                           and rr.remark ~* 'crack|break|broken|mov|heat|hot|arc|trip|dot|grit|inclusion|cloud|poly|rim|dull|red|brown|black|flicker|unstable'
                         group by trim(rr.remark) order by (trim(rr.remark) ~* 'crack|break|broken|mov|heat|hot|arc|trip') desc, max(rr.taken_at) desc limit 8) q),
                     'start_heights',$n$);
select _m0149_patch('public.floor_snapshot()', '''final_requests''', '    ''recipes'', coalesce(', '    ''final_requests'', final_requests(),' || chr(10) || '    ''recipes'', coalesce(');
select _m0149_patch('public.floor_batch_json(uuid)', '''final_pending''', '''is_final'', lc.is_final,', '''is_final'', lc.is_final, ''cycle_id'', lc.id, ''final_pending'', lc.final_requested_at is not null, ''avg_final'', lc.avg_growth,');

-- ── 9. batch result: how the cycle ended, what can still be corrected, and who corrected it
select _m0149_patch('public.batch_result(text)', '''edits''', '        ''run_pcs'',', $n$        'output', c.output_type, 'output_weight', c.output_weight, 'is_final', c.is_final, 'end_reason_id', c.end_reason_id, 'machine_id', c.machine_id, 'machine', (select code from machines where id = c.machine_id),
        'weight_entering', c.weight_entering, 'net_weight', c.net_weight, 'separated_from', case when c.output_type = 'pieces' then (select chocolate_no from chocolates where id = c.output_chocolate_id) end,
        'final_pending', case when c.final_requested_at is not null then jsonb_build_object('at', c.final_requested_at, 'by', (select name from people where id = c.final_requested_by)) end,
        'locks', result_edit_locks(c.id),
        'edits', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'at', o.at, 'by', (select name from people where id = o.person_id), 'field', o.field, 'reason', o.reason) order by o.at desc)
                           from admin_overrides o where o.cycle_id = c.id and o.kind = 'result_edit'), '[]'::jsonb),
        'run_pcs',$n$);

-- ── 10. dashboard: machine use = hours with a cycle running, clipped to the period, each hour once
select _m0149_patch('public.dashboard(integer)', 'range_agg', $o$(select round(100 * coalesce(sum(extract(epoch from (least(coalesce(c.end_at, now()), now()) - greatest(c.start_at, v_since)))), 0) / 3600 / (v_d * 24), 1)
             from cycles c where c.machine_id = mc.id and c.deleted_at is null and c.start_at < now() and coalesce(c.end_at, now()) > v_since) use_pct$o$,
$n$(select round((100 * coalesce(sum(extract(epoch from upper(r) - lower(r))), 0) / extract(epoch from now() - v_since))::numeric, 1)
             from unnest((select range_agg(tstzrange(greatest(c.start_at, v_since), least(coalesce(c.end_at, now()), now())))
                            from cycles c where c.machine_id = mc.id and c.deleted_at is null and c.status <> 'cancelled' and c.start_at < now()
                             and coalesce(c.end_at, now()) > v_since and coalesce(c.end_at, now()) > c.start_at)) r) use_pct$n$);

-- ── 11. the one entry for every save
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

-- internal steps: only through sync_apply / the snapshots
revoke all on function public.cycle_recalc(uuid), public.result_facts(uuid), public.result_edit_locks(uuid), public.cycle_make_final(uuid), public.cycle_undo_final(uuid),
  public.result_edit(jsonb, timestamptz), public.final_approver(jsonb), public.final_log(uuid, uuid, text, text, timestamptz), public.final_decide(text, jsonb, timestamptz),
  public.final_request(jsonb, timestamptz), public.final_requests(), public.handover_for_me(handovers, uuid), public.sync_apply(text, jsonb, timestamptz)
  from public, anon, authenticated;
drop function public._m0149_patch(regprocedure, text, text, text);
