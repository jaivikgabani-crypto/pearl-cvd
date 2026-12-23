-- 0159 (owner 23-12-2026): Polish enters its own work and sends it to the Lab Office Vault, like the laser in 0157; the laser's machines are the laser's only.
--  1. polish.send    : ONE save by the polish operator: Initial H, Dia # and post-polish H per piece, total ct, group photo, one PIN = a pending
--                      polish_return to the Lab Office admin. An admin (never the owner) can do it for them with a reason (admin_overrides 'polish_entry').
--  2. polish.resend  : a lot that was turned back is corrected (heights, Dia #, ct, photo) and sent again.
--  3. confirm        : PIN only. The ct polish entered is the ct received; nothing is typed again. Next-cycle growth ct is NOT changed by it.
--  4. who            : polish.receive (old phones) polish role only · polish.issue no longer by the polish role · machines of a laser lot laser role only.
--  5. Dia #          : read only by the polish role.
-- Old phones keep working: polish.receive stays for the polish operator until a later migration closes it. Safe to run twice.

-- ── 1. table
create table if not exists public.polish_sends (
  id uuid primary key, job_id uuid not null references public.polish_jobs(id) on delete cascade, site_id uuid not null references public.sites(id),
  at timestamptz not null, person_id uuid references public.people(id), weight_in numeric, weight numeric not null check (weight > 0),
  photo_ids uuid[] not null check (cardinality(photo_ids) > 0), override_reason text);
select public.app_std_table('public.polish_sends');
create unique index if not exists polish_sends_job on public.polish_sends(job_id) where deleted_at is null;   -- a job is sent once; a correction changes that row
drop trigger if exists trg_stamp on public.polish_sends;
create trigger trg_stamp before insert or update on public.polish_sends for each row execute function public.app_stamp();
drop trigger if exists trg_audit on public.polish_sends;
create trigger trg_audit after insert or update or delete on public.polish_sends for each row execute function public.app_audit();
alter table public.polish_sends enable row level security;   -- no policy: read and written only by the functions below
revoke all on public.polish_sends from public, anon, authenticated;
alter table public.admin_overrides drop constraint if exists admin_overrides_kind_check;
alter table public.admin_overrides add constraint admin_overrides_kind_check check (kind = any (array['start_at', 'shutdown_at', 'skip_step', 'backlog', 'polish_unfaced',
  'handover_receipt', 'result_edit', 'final_approval', 'laser_entry', 'polish_entry']));
-- Dia # is the polish operator's own helper: not readable straight from the table (a column added later needs its own grant here)
revoke select on public.polish_job_pieces from public, anon, authenticated;
do $$ begin
  execute (select format('grant select (%s) on public.polish_job_pieces to authenticated', string_agg(quote_ident(column_name), ', ' order by ordinal_position))
             from information_schema.columns where table_schema = 'public' and table_name = 'polish_job_pieces' and column_name <> 'dia_no');
end $$;

-- one text replaced in a live definition; stops if the text is not there exactly once
create or replace function public._m0159_patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0159: % not patched (text not found once: %)', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;
revoke execute on function public._m0159_patch(regprocedure, text, text, text) from public, anon, authenticated;

-- ── 2. sending
-- ct that went to polish, when it is known: every piece of the batch = what the batch weighs now, else every piece has a ct of its own; else null
create or replace function public.polish_weight_in(p_job uuid) returns numeric language plpgsql stable security definer set search_path = public as $$
declare j polish_jobs; n int; own int; ct numeric; w numeric;
begin
  select * into j from polish_jobs where id = p_job;
  select count(*), count(x.w), sum(x.w) into n, own, ct from (select case when pp.piece_type = 'seed' then (select weight from seeds where id = pp.piece_id) else (select weight from blocks where id = pp.piece_id) end w
    from polish_job_pieces pp where pp.job_id = p_job) x;
  if j.batch_id is not null and n = (select count(*) from batch_cells where batch_id = j.batch_id and held_at_cycle is null) then w := batch_weight_now(j.batch_id); end if;
  return coalesce(nullif(w, 0), case when n > 0 and own = n then nullif(ct, 0) end);
end $$;

-- who may enter polish work: the polish operator; an admin for them with a reason (logged)
create or replace function public.polish_send_who(j polish_jobs, p jsonb, p_at timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare why text := nullif(trim(coalesce(p->>'override_reason', '')), '');
begin
  if current_person_role()::text = 'polish' then return; end if;
  if not is_plain_admin() or why is null then raise exception 'POLISH_ONLY (the polish operator enters this work; an admin can do it for them with a reason)'; end if;
  insert into admin_overrides(id, site_id, kind, field, new_value, reason, at, person_id)
  values (gen_random_uuid(), j.site_id, 'polish_entry', 'polish.send', jsonb_build_object('job_id', j.id, 'job_no', j.job_no), why, p_at, current_person_id());
end $$;

-- Initial H and post-polish H of one piece: both measured, polish never adds height
create or replace function public.polish_send_part(p_cell int, p_before numeric, p_after numeric) returns void language plpgsql immutable set search_path = public as $$
begin
  if coalesce(p_before, 0) <= 0 then raise exception 'HEIGHT_REQUIRED (piece %: Initial H before polish)', p_cell; end if;
  if coalesce(p_after, 0) <= 0 then raise exception 'HEIGHT_REQUIRED (piece %: height after polish)', p_cell; end if;
  if p_after > p_before then raise exception 'HEIGHT_CANNOT_GROW (piece %: % mm after is more than % mm before)', p_cell, p_after, p_before; end if;
end $$;

create or replace function public.polish_photo_ids(p jsonb) returns uuid[] language sql immutable set search_path = public as $$
  select array(select (e->>'id')::uuid from jsonb_array_elements(case when jsonb_typeof(p->'photos') = 'array' then p->'photos' else '[]'::jsonb end) e where nullif(e->>'path', '') is not null) $$;

-- the pieces as the handover lists them: Initial H → post-polish H
create or replace function public.polish_send_pieces(p_job uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('type', pp.piece_type, 'id', pp.piece_id, 'no', pp.piece_no, 'cell_no', pp.cell_no,
           'before', coalesce(pp.pre_polish_h, pp.height_before), 'height', pp.height_after)) order by pp.cell_no, pp.piece_no)
    from polish_job_pieces pp where pp.job_id = p_job $$;

/* polish.send { send_id, job_id, layout_version, total_weight, photos: [group photo], override_reason,
     rows: [{ cell_no, before, after, dia_no } | { cell_no, hold: true, reason, before? }] }   held pieces come back with the lot: in the total ct and the photo */
create or replace function public.polish_send(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare sid uuid := nullif(p->>'send_id', '')::uuid; j polish_jobs; pp polish_job_pieces; x jsonb; r jsonb; me uuid := current_person_id(); adm uuid; phs uuid[] := polish_photo_ids(p);
        w numeric := jnum(p, 'total_weight'); wins numeric; op boolean := current_person_role()::text = 'polish'; rw jsonb := '[]'::jsonb; h handovers;
begin
  if sid is null then raise exception 'SEND_ID_REQUIRED'; end if;
  if exists (select 1 from polish_sends where id = sid) then return jsonb_build_object('send_id', sid, 'already', true); end if;
  select * into j from polish_jobs where id = (p->>'job_id')::uuid and deleted_at is null for update;
  if j.id is null or j.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_POLISH_JOB'; end if;
  if j.status <> 'issued' then raise exception 'POLISH_JOB_IS_%', upper(j.status); end if;
  select * into h from handovers where id = j.id and status = 'pending_receipt' and deleted_at is null;
  if h.id is not null then raise exception '%', handover_wait_text(h); end if;
  perform polish_send_who(j, p, p_at);
  if cardinality(phs) = 0 then raise exception 'GROUP_PHOTO_REQUIRED (one photo with every polished piece clearly in it)'; end if;
  if coalesce(w, 0) <= 0 then raise exception 'TOTAL_WEIGHT_REQUIRED (weigh all pieces together after polish)'; end if;
  adm := lab_office_admin(j.site_id);
  if adm is null then raise exception 'NO_LAB_OFFICE_ADMIN (no admin to receive it)'; end if;
  wins := polish_weight_in(j.id);   -- before the held pieces leave the batch
  for pp in select * from polish_job_pieces where job_id = j.id order by cell_no loop
    x := (select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) where (value->>'cell_no')::int = pp.cell_no limit 1);
    if x is null then raise exception 'HEIGHT_REQUIRED (piece %: not entered)', pp.cell_no; end if;
    if coalesce((x->>'hold')::boolean, false) then
      if nullif(trim(coalesce(x->>'reason', '')), '') is null then raise exception 'REASON_REQUIRED (piece %: why is it on hold)', pp.cell_no; end if;
      rw := rw || jsonb_build_array(x - 'after');
    else
      perform polish_send_part(pp.cell_no, coalesce(jnum(x, 'before'), pp.height_before), jnum(x, 'after')); rw := rw || jsonb_build_array(x);
    end if;
    update polish_job_pieces set pre_polish_h = coalesce(nullif(jnum(x, 'before'), 0), pp.height_before), dia_no = case when op then nullif(trim(coalesce(x->>'dia_no', '')), '') end where id = pp.id;
  end loop;
  perform set_config('app.returned_by', coalesce(case when op then me else j.issued_to end::text, ''), true);
  r := polish_receive(jsonb_build_object('job_id', j.id, 'rows', rw, 'photos', p->'photos'), p_at);
  perform set_config('app.returned_by', '', true);
  update polish_jobs set acid_status = 'pending' where id = j.id and acid_status is null;
  insert into polish_sends(id, job_id, site_id, at, person_id, weight_in, weight, photo_ids, override_reason)
  values (sid, j.id, j.site_id, p_at, me, wins, w, phs, nullif(trim(coalesce(p->>'override_reason', '')), ''));
  perform handover_open_list(sid, j.site_id, 'polish_return', j.job_no, adm, p_at, j.id, polish_send_pieces(j.id));
  -- an admin entry: the admin is the receiver too, so it is accepted at once (handover_open)
  update handovers set send_id = sid, received_weight = case when status = 'accepted' then w end where id = sid;
  return r || jsonb_build_object('send_id', sid, 'weight', w, 'weight_in', wins);
end $$;

-- polish.resend { id: the turned-back handover, total_weight?, photos?, fixes: [{ id: polish_job_pieces.id, before?, after?, dia_no? }], override_reason }
create or replace function public.polish_resend(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare h handovers := handover_get(p); s polish_sends; j polish_jobs; f jsonb; pp polish_job_pieces; nb numeric; na numeric; w numeric; phs uuid[] := polish_photo_ids(p); op boolean := current_person_role()::text = 'polish'; me uuid := current_person_id(); adm uuid;
begin
  if h.send_id is null or h.kind <> 'polish_return' then raise exception 'ONLY_A_REJECTED_RETURN_CAN_BE_RESENT'; end if;
  if h.status = 'pending_receipt' then return jsonb_build_object('id', h.id, 'already', true); end if;
  if h.status <> 'rejected' then raise exception 'HANDOVER_IS_% (nothing to send again)', upper(h.status); end if;
  select * into s from polish_sends where id = h.send_id for update; select * into j from polish_jobs where id = s.job_id for update;
  perform polish_send_who(j, p, p_at);
  adm := lab_office_admin(j.site_id);
  if adm is null then raise exception 'NO_LAB_OFFICE_ADMIN (no admin to receive it)'; end if;
  w := coalesce(jnum(p, 'total_weight'), s.weight);
  if w <= 0 then raise exception 'TOTAL_WEIGHT_REQUIRED (weigh all pieces together after polish)'; end if;
  for f in select value from jsonb_array_elements(coalesce(p->'fixes', '[]'::jsonb)) loop
    select * into pp from polish_job_pieces where id = (f->>'id')::uuid and job_id = j.id for update;
    if pp.id is null then raise exception 'NOT_IN_THIS_LOT (a piece of another polish job)'; end if;
    if op and f ? 'dia_no' then update polish_job_pieces set dia_no = nullif(trim(coalesce(f->>'dia_no', '')), '') where id = pp.id; end if;
    if pp.held then continue; end if;   -- on hold: it has no height after polish
    nb := coalesce(jnum(f, 'before'), pp.pre_polish_h, pp.height_before); na := coalesce(jnum(f, 'after'), pp.height_after);
    perform polish_send_part(pp.cell_no, nb, na);
    update polish_job_pieces set pre_polish_h = nb, height_after = na where id = pp.id;
    if na is distinct from pp.height_after then
      perform app_event('corrected'); perform set_config('app.event_note', 'Height after polish corrected after it was turned back: ' || coalesce(h.reason, ''), true);
      if pp.piece_type = 'seed' then update seeds set height = na, size_band_id = coalesce(band_for_height(na), size_band_id) where id = pp.piece_id;
      else update blocks set height = na, size_band_id = coalesce(band_for_height(na), size_band_id) where id = pp.piece_id; end if;
      perform app_event(null); perform set_config('app.event_note', '', true);
    end if;
  end loop;
  perform floor_add_photos(p->'photos', j.site_id, 'polish_job', j.id, 'polish');
  update polish_sends set weight = w, photo_ids = phs || photo_ids, override_reason = coalesce(nullif(trim(coalesce(p->>'override_reason', '')), ''), override_reason) where id = s.id;   -- the newest photo first
  update handovers set status = case when adm = me then 'accepted' else 'pending_receipt' end, sent_at = p_at, from_person = me, to_person = adm, reason = null, pieces = polish_send_pieces(j.id),
         done_at = case when adm = me then p_at end, done_by = case when adm = me then me end, received_weight = case when adm = me then w end where id = h.id;
  return jsonb_build_object('id', h.id, 'send_id', s.id, 'job_id', j.id, 'weight', w);
end $$;

-- what the receiver checks on the card (and what polish corrects). Dia # only for the polish role.
create or replace function public.polish_send_json(h handovers) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', s.id, 'job_id', s.job_id, 'by', (select name from people where id = s.person_id), 'admin_entry', s.override_reason is not null, 'weight', s.weight, 'weight_in', s.weight_in,
    'photos', coalesce((select jsonb_agg(ph.storage_path order by array_position(s.photo_ids, ph.id)) from photos ph where ph.id = any(s.photo_ids) and ph.deleted_at is null), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', pp.id, 'no', pp.piece_no, 'type', pp.piece_type, 'cell_no', pp.cell_no, 'before', coalesce(pp.pre_polish_h, pp.height_before),
        'after', pp.height_after, 'held', nullif(pp.held, false), 'reason', pp.hold_reason, 'dia_no', case when current_person_role()::text = 'polish' then pp.dia_no end)) order by pp.cell_no, pp.piece_no)
      from polish_job_pieces pp where pp.job_id = s.job_id), '[]'::jsonb))
    from polish_sends s where s.id = h.send_id $$;

-- ── 3. the old functions
select _m0159_patch('public.my_handovers(uuid)', 'polish_send_json', $o$jsonb_build_object('send', x.snd)$o$, $n$jsonb_build_object(case when x.j->>'kind' = 'polish_return' then 'polish_send' else 'send' end, x.snd)$n$);
select _m0159_patch('public.my_handovers(uuid)', 'polish_send_json', $o$case when h.send_id is not null then laser_send_json(h) end snd$o$,
  $n$case when h.send_id is null then null when h.kind = 'polish_return' then polish_send_json(h) else laser_send_json(h) end snd$n$);
-- accepted (also by an admin for a missing receiver): the ct polish entered is the ct received
select _m0159_patch('public.handover_accepted(handovers)', 'polish_sends', $o$begin
  if h.kind = 'vault' then$o$, $n$begin
  if h.kind = 'polish_return' and h.send_id is not null then
    update handovers set received_weight = coalesce(received_weight, (select weight from polish_sends where id = h.send_id)) where id = h.id;   -- 0159
  end if;
  if h.kind = 'vault' then$n$);
-- a polish lot is sent again only by who may enter polish work, and with its correction
select _m0159_patch('public.handover_resend(jsonb, timestamptz)', '0159', $o$  update handovers set status = 'pending_receipt'$o$, $n$  if h.kind = 'polish_return' then   -- 0159
    if h.send_id is not null then raise exception 'CORRECT_AND_RESEND (open the lot, correct it and send it again)'; end if;
    if current_person_role()::text <> 'polish' and not is_plain_admin() then raise exception 'POLISH_ONLY (the polish operator sends it again)'; end if;
  end if;
  update handovers set status = 'pending_receipt'$n$);
-- the history line and the "polish never adds height" check use the Initial H; the numbers of the pieces come from the same layout as the form
select _m0159_patch('public.polish_receive(jsonb, timestamptz)', '0159', $o$    note := case when hold then$o$, $n$    pp.height_before := coalesce(nullif(jnum(r, 'pre_polish_h'), 0), pp.pre_polish_h, pp.height_before);   -- 0159: Initial H as polish measured it (only read below)
    if not hold and jnum(r, 'after') > pp.height_before then raise exception 'HEIGHT_CANNOT_GROW (piece %: % mm after is more than % mm before)', pp.cell_no, jnum(r, 'after'), pp.height_before; end if;
    note := case when hold then$n$);
select _m0159_patch('public.layout_guard(text, jsonb)', $m$'polish.send', 'polish.receive', 'result.edit'$m$, $o$'polish.receive', 'result.edit'$o$, $n$'polish.send', 'polish.receive', 'result.edit'$n$);
select _m0159_patch('public.layout_guard(text, jsonb)', $m$p_kind in ('polish.receive', 'polish.send')$m$, $o$p_kind = 'polish.receive'$o$, $n$p_kind in ('polish.receive', 'polish.send')$n$);
-- an old phone's return goes to the Lab Office admin too, not to whoever issued it (or to nobody)
select _m0159_patch('public.return_after(text, jsonb, timestamptz)', 'lab_office_admin(pj.site_id)', $o$coalesce(nullif(p->>'returned_to', '')::uuid, pj.issued_by)$o$, $n$coalesce(lab_office_admin(pj.site_id), pj.issued_by)$n$);
-- the job as every screen reads it: Initial H and ct of each piece, the ct that went to polish when it is known, and the ct polish sent back
select _m0159_patch('public.polish_job_json(uuid)', $m$'pre', pp.pre_polish_h$m$, $o$'before', pp.height_before,$o$, $n$'before', pp.height_before, 'pre', pp.pre_polish_h,
        'weight', case when j.status <> 'issued' then null when pp.piece_type = 'seed' then (select weight from seeds where id = pp.piece_id) else (select weight from blocks where id = pp.piece_id) end,$n$);
select _m0159_patch('public.polish_job_json(uuid)', 'polish_weight_in', $o$'sides_text', polish_sides_text(j.id),$o$, $n$'weight_in', case when j.status = 'issued' then polish_weight_in(j.id) else (select weight_in from polish_sends where job_id = j.id and deleted_at is null) end,
    'weight_out', (select weight from polish_sends where job_id = j.id and deleted_at is null), 'sides_text', polish_sides_text(j.id),$n$);

-- ── 4. who may do what
select _m0159_patch('public.station_guard(text, jsonb)', '0159', $o$  elsif p_kind like 'polish.%' then$o$, $n$  elsif p_kind in ('polish.send', 'polish.resend') then   -- 0159: the polish operator; an admin only with a reason (polish_send_who)
    if own or coalesce(r, '') not in ('polish', 'admin') then raise exception 'ROLE_LOCKED (polish work: only the polish operator enters and sends it)'; end if;
  elsif p_kind = 'polish.receive' then   -- phones not updated yet
    if own or coalesce(r, '') <> 'polish' then raise exception 'ROLE_LOCKED (polish work: only the polish operator enters and sends it)'; end if;
  elsif p_kind = 'polish.issue' and r = 'polish' then raise exception 'ROLE_LOCKED (issue to polish: admin, shift incharge or the laser)';
  elsif p_kind like 'polish.%' then$n$);
-- machines L01–L14 of a lot: the laser role only
select _m0159_patch('public.laser_machines_set(jsonb, timestamptz)', 'LASER_ONLY', $o$begin
  select * into j from laser_jobs$o$, $n$begin
  if not exists (select 1 from people where id = me and role = 'laser' and not coalesce(is_owner, false)) then raise exception 'LASER_ONLY (only the laser chooses the machines of a lot)'; end if;   -- 0159
  select * into j from laser_jobs$n$);
-- an old phone that sends machines with an Accept or an Issue of somebody else: the accept / issue is saved, the machines are not
select _m0159_patch('public.handover_confirm(jsonb, timestamptz)', '0159', $o$  if h.kind = 'laser' and jsonb_typeof(p->'machine_ids')$o$, $n$  -- 0159: only the laser's own choice counts
  if h.kind = 'laser' and current_person_role()::text = 'laser' and jsonb_typeof(p->'machine_ids')$n$);
select _m0159_patch('public.pr3_after(text, jsonb, jsonb)', $m$'laser.issue' and current_person_role()$m$, $o$p_kind = 'laser.issue' and nullif(p->>'machine_id', '')$o$, $n$p_kind = 'laser.issue' and current_person_role()::text = 'laser' and nullif(p->>'machine_id', '')$n$);

-- ── 5. the two new actions
-- (written out in full, unchanged but for the two new kinds: tests/syncKinds.test.ts reads the newest one)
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
    when 'laser.send' then 'laser.receive' when 'laser.resend' then 'laser.receive' when 'laser.output' then 'laser.receive' when 'laser.machines' then 'laser.receive' when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.send' then 'polish.work' when 'polish.resend' then 'polish.work' when 'polish.cancel' then 'polish.supervise'
    when 'hold.release' then 'hold.manage'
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
select _m0159_patch('public.sync_apply(text, jsonb, timestamptz)', 'polish_send(', $o$  if p_kind = 'laser.machines' then$o$, $n$  if p_kind = 'polish.send' then return polish_send(p, p_at); end if;     -- 0159: heights + total ct + group photo, to the Lab Office
  if p_kind = 'polish.resend' then return polish_resend(p, p_at); end if;
  if p_kind = 'laser.machines' then$n$);

-- the heading of a job or hand-over is what it holds (owner 23-12-2026): piece_codes says which packet a block is in ('in': true), or which one it left and how many
-- of that packet's blocks are still about ('n'), so a packet sent whole to polish keeps its PK name and a block taken out of one earlier does not get it
select _m0159_patch('public.pe_pieces(uuid[], uuid[], uuid[])', 'pkt as (', $o$  bt as (select * from pe_batches($o$, $n$  pkt as (select sb.id, sb.box_no, count(*) filter (where z.box_id is not null) n_in, count(*) filter (where z.box_id is null and z.status in ('available', 'at_laser', 'at_polish')) n_out
            from storage_boxes sb join blocks z on coalesce(z.box_id, z.last_box_id) = sb.id and z.deleted_at is null
           where sb.purpose = 'packet' and sb.id in (select coalesce(q.box_id, q.last_box_id) from blocks q where q.id = any(p_blocks)) group by sb.id, sb.box_no),
  bt as (select * from pe_batches($n$);
select _m0159_patch('public.pe_pieces(uuid[], uuid[], uuid[])', 'left join pkt pk', $o$   where p.site_id = any((select ids from site)::uuid[])$o$, $n$    left join blocks kb on p.kind = 'block' and kb.id = p.id
    left join pkt pk on pk.id = coalesce(kb.box_id, kb.last_box_id)
   where p.site_id = any((select ids from site)::uuid[])$n$);
select _m0159_patch('public.pe_pieces(uuid[], uuid[], uuid[])', $m$'pk', case$m$, $o$'now', nw.j))
$o$, $n$'now', nw.j, 'pk', case when pk.id is not null then jsonb_build_object('no', pk.box_no, 'in', kb.box_id is not null, 'n', case when kb.box_id is not null then pk.n_in else pk.n_out end) end))   -- pk: 0159
$n$);

drop function public._m0159_patch(regprocedure, text, text, text);
revoke execute on function public.polish_send(jsonb, timestamptz), public.polish_resend(jsonb, timestamptz), public.polish_send_who(polish_jobs, jsonb, timestamptz), public.polish_send_part(int, numeric, numeric),
  public.polish_photo_ids(jsonb), public.polish_send_pieces(uuid), public.polish_send_json(handovers), public.polish_weight_in(uuid) from public, anon, authenticated;
