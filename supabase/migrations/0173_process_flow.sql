-- 0173 · Lab ↔ Laser ↔ Polish: parts, repeat passes, loss per pass, load per machine (owner 24-12-2026)
-- 1. polish.send takes `cells`: some pieces go back to the Lab now, the rest stays at polish on the same job. The part gets its own number (PJ/0012-1), photo and hand-over.
-- 2. polish.issue and laser.issue take `rework` {no, why}: the pass goes again. Every pass stays as it was entered; nothing is written over.
-- 3. lot_passes(): every laser and polish pass of a batch or a piece with ct in and out, height before and after, who, where and how long.
-- 4. process_turnaround(): lots, usual hours and the passes of the last days per laser machine and ghanti. polish.ghanti: polish says on which ghanti a job runs.
-- Additive: the older laser and polish functions stay open for phones not updated yet; the faced-only rule is unchanged.

alter table public.polish_jobs add column if not exists part_of uuid references public.polish_jobs(id), add column if not exists weight_in numeric, add column if not exists rework_of uuid references public.polish_jobs(id), add column if not exists rework_reason text;
alter table public.laser_jobs add column if not exists rework_of uuid references public.laser_jobs(id), add column if not exists rework_reason text;
create index if not exists polish_jobs_part_of on public.polish_jobs(part_of) where part_of is not null;
create index if not exists polish_job_pieces_piece on public.polish_job_pieces(piece_id);
create index if not exists laser_job_outputs_piece on public.laser_job_outputs(piece_id);
create index if not exists laser_job_inputs_piece on public.laser_job_inputs(piece_id);

-- the ct of a whole batch as polish last weighed it (all parts back, nothing on hold, not to the laser again since), or null
create or replace function public.lot_weight_last(p_batch uuid, p_before timestamptz default null) returns numeric language plpgsql stable security definer set search_path to 'public' as $function$
declare t timestamptz := coalesce((select max(end_at) from cycles where batch_id = p_batch and status = 'completed' and deleted_at is null), '-infinity'); r polish_jobs; n int; held int;
begin
  select * into r from polish_jobs where batch_id = p_batch and status = 'received' and part_of is null and deleted_at is null and issued_at >= t and (p_before is null or issued_at < p_before) order by issued_at desc limit 1;
  if r.id is null or exists (select 1 from laser_jobs where batch_id = p_batch and issued_at > r.issued_at and (p_before is null or issued_at < p_before) and status <> 'cancelled' and deleted_at is null) then return null; end if;
  if exists (select 1 from polish_jobs x where (x.id = r.id or x.part_of = r.id) and x.status <> 'cancelled' and x.deleted_at is null
               and (x.status <> 'received' or not exists (select 1 from polish_sends s where s.job_id = x.id and s.deleted_at is null))) then return null; end if;
  select count(*), count(*) filter (where pp.held) into n, held from polish_job_pieces pp join polish_jobs x on x.id = pp.job_id where (x.id = r.id or x.part_of = r.id) and x.status = 'received';
  if held > 0 or n <> (select count(*) from batch_cells where batch_id = p_batch and held_at_cycle is null) then return null; end if;
  return (select sum(s.weight) from polish_sends s join polish_jobs x on x.id = s.job_id where (x.id = r.id or x.part_of = r.id) and x.status = 'received' and s.deleted_at is null);
end $function$;
revoke all on function public.lot_weight_last(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.polish_weight_in(p_job uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j polish_jobs; n int; own int; ct numeric; w numeric;
begin
  select * into j from polish_jobs where id = p_job;
  if j.weight_in is not null then return j.weight_in; end if;   -- 0173: a part, or what is left of a job that sent a part
  select count(*), count(x.w), sum(x.w) into n, own, ct from (select case when pp.piece_type = 'seed' then (select weight from seeds where id = pp.piece_id) else (select weight from blocks where id = pp.piece_id) end w
    from polish_job_pieces pp where pp.job_id = p_job) x;
  if j.batch_id is not null and n = (select count(*) from batch_cells where batch_id = j.batch_id and held_at_cycle is null) then
    -- 0173: polished before in this round: what polish weighed then; never the ct from before that pass (not known = no loss shown)
    if (batch_continuation(j.batch_id)).id is not null or not exists (select 1 from polish_jobs x where x.batch_id = j.batch_id and x.id <> j.id and x.status = 'received' and x.deleted_at is null and x.issued_at < j.issued_at
        and x.issued_at >= coalesce((select max(end_at) from cycles where batch_id = j.batch_id and status = 'completed' and deleted_at is null), '-infinity')) then w := batch_weight_now(j.batch_id);
    else w := lot_weight_last(j.batch_id, j.issued_at); end if;
  end if;
  return coalesce(nullif(w, 0), case when n > 0 and own = n then nullif(ct, 0) end);
end $function$;


-- some pieces of an open polish job go back now: they get a job of their own (<number>-1, -2 …), already accepted by polish; the rest stays on the job it came with
create or replace function public.polish_split(p_job uuid, p_cells int[], p_part uuid, p_at timestamptz) returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare j polish_jobs; h handovers; win numeric := polish_weight_in(p_job); share numeric; n int; nall int; own int; ct numeric; hs numeric; hall numeric; nh int; k int;
begin
  select * into j from polish_jobs where id = p_job for update;
  select count(*) filter (where pp.cell_no = any(p_cells)), count(*), count(x.w) filter (where pp.cell_no = any(p_cells)), sum(x.w) filter (where pp.cell_no = any(p_cells)),
         sum(pp.height_before) filter (where pp.cell_no = any(p_cells)), sum(pp.height_before), count(pp.height_before) into n, nall, own, ct, hs, hall, nh
    from polish_job_pieces pp cross join lateral (select case when pp.piece_type = 'seed' then (select weight from seeds where id = pp.piece_id) else (select weight from blocks where id = pp.piece_id) end w) x where pp.job_id = j.id;
  if n = 0 or n <> cardinality(array(select distinct unnest(p_cells))) then raise exception 'NOT_IN_THIS_LOT (a piece of another polish job)'; end if;
  if n = nall then return j.id; end if;
  -- ct of the part: its own ct when every piece has one, else its share by height
  share := case when own = n then ct when win is null then null when nh = nall and hall > 0 then round(win * hs / hall, 4) else round(win * n / nall, 4) end;
  k := 1 + (select count(*) from polish_jobs where part_of = j.id);
  select * into h from handovers where id = j.id;
  insert into handovers(id, site_id, kind, ref_no, from_person, to_person, sent_at, status, done_at, done_by, device_id)
  values (p_part, j.site_id, 'polish', j.job_no || '-' || k, coalesce(h.from_person, j.issued_by), coalesce(h.to_person, j.issued_to, current_person_id()), j.issued_at, 'accepted', coalesce(h.done_at, j.issued_at), coalesce(h.done_by, j.issued_to), h.device_id);
  insert into polish_jobs(id, job_no, batch_id, site_id, after_cycle, sides, side, issued_at, issued_to, issued_by, notes, ghanti_id, laser_output_id, part_of, weight_in, rework_of, rework_reason)
  values (p_part, j.job_no || '-' || k, j.batch_id, j.site_id, j.after_cycle, j.sides, j.side, j.issued_at, j.issued_to, j.issued_by, j.notes, j.ghanti_id, j.laser_output_id, j.id, share, j.rework_of, j.rework_reason);
  update polish_job_pieces set job_id = p_part where job_id = j.id and cell_no = any(p_cells);
  update polish_jobs set weight_in = case when win is null or share is null then null else greatest(win - share, 0) end where id = j.id;
  return p_part;
end $function$;
revoke all on function public.polish_split(uuid, int[], uuid, timestamptz) from public, anon, authenticated;

create or replace function public.polish_send(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare sid uuid := nullif(p->>'send_id', '')::uuid; j polish_jobs; pp polish_job_pieces; x jsonb; r jsonb; me uuid := current_person_id(); adm uuid; phs uuid[] := polish_photo_ids(p);
        w numeric := jnum(p, 'total_weight'); wins numeric; op boolean := current_person_role()::text = 'polish'; rw jsonb := '[]'::jsonb; h handovers; part int[]; root uuid;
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
  -- 0173: only some of the pieces come back now
  if jsonb_typeof(p->'cells') = 'array' and jsonb_array_length(p->'cells') > 0 then
    part := array(select distinct jsonb_array_elements_text(p->'cells')::int); root := j.id;
    j.id := polish_split(root, part, md5(sid || '-part')::uuid, p_at);   -- once, not in a where clause
    select * into j from polish_jobs where id = j.id for update;
    if j.id <> root and coalesce(j.weight_in, 0) > 0 and w > j.weight_in * 1.5 then raise exception 'WEIGHT_TOO_HIGH (% ct for % of the pieces: weigh only the pieces you send now)', w, cardinality(part); end if;
  end if;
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
  return r || jsonb_build_object('send_id', sid, 'weight', w, 'weight_in', wins) || case when root is not null and j.id <> root then jsonb_build_object('part_of', root, 'left', (select count(*) from polish_job_pieces where job_id = root)) else '{}'::jsonb end;
end $function$;


-- on which ghanti an open polish job runs (null = none)
create or replace function public.polish_ghanti_set(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare j polish_jobs; g uuid := nullif(p->>'ghanti_id', '')::uuid;
begin
  select * into j from polish_jobs where id = (p->>'job_id')::uuid and deleted_at is null for update;
  if j.id is null or j.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_POLISH_JOB'; end if;
  if j.status <> 'issued' then raise exception 'POLISH_JOB_IS_% (only a job at polish runs on a ghanti)', upper(j.status); end if;
  if g is not null and not exists (select 1 from polish_ghantis where id = g and active) then raise exception 'UNKNOWN_GHANTI'; end if;
  update polish_jobs set ghanti_id = g where id = j.id;
  return jsonb_build_object('job_id', j.id, 'ghanti', (select code from polish_ghantis where id = g));
end $function$;
revoke all on function public.polish_ghanti_set(jsonb, timestamptz) from public, anon, authenticated;

-- after an issue: the pass it repeats and why; and the ct of batch pieces that polish weighed since the cycle ended
create or replace function public.issue_pass(p_kind text, p jsonb) returns void language plpgsql security definer set search_path to 'public' as $function$
declare jid uuid := (p->>'job_id')::uuid; b uuid := nullif(p->>'batch_id', '')::uuid; why text := nullif(trim(coalesce(p#>>'{rework,why}', '')), ''); no text := nullif(p#>>'{rework,no}', ''); w numeric; n int; nall int;
begin
  if jsonb_typeof(p->'rework') = 'object' then
    if why is null then raise exception 'REASON_REQUIRED (say why it goes again)'; end if;
    if p_kind = 'polish.issue' then
      update polish_jobs j set rework_of = (select x.id from polish_jobs x where x.job_no = no and x.site_id = j.site_id and x.id <> j.id and x.deleted_at is null order by x.issued_at desc limit 1), rework_reason = left(why, 200) where j.id = jid and j.rework_reason is null;
    else
      update laser_jobs j set rework_of = (select x.id from laser_jobs x where x.job_no = no and x.site_id = j.site_id and x.id <> j.id and x.deleted_at is null limit 1), rework_reason = left(why, 200) where j.id = jid and j.rework_reason is null;
    end if;
  end if;
  if p_kind = 'laser.issue' and b is not null and not exists (select 1 from laser_job_inputs where job_id = jid and issue_weight is not null) then
    w := lot_weight_last(b, (select issued_at from laser_jobs where id = jid));
    if w > 0 then
      select count(*) into n from laser_job_inputs where job_id = jid; select count(*) into nall from batch_cells where batch_id = b and held_at_cycle is null;
      update laser_jobs set input_weight = round(w * least(n, nall) / nall, 4) where id = jid and status = 'issued' and nall > 0;
    end if;
  end if;
end $function$;
revoke all on function public.issue_pass(text, jsonb) from public, anon, authenticated;

create or replace function public.pr3_after(p_kind text, p jsonb, r jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x jsonb;
begin
  if p_kind in ('polish.issue', 'laser.issue') then perform issue_pass(p_kind, p); end if;   -- 0173
  if p_kind = 'laser.issue' and current_person_role()::text = 'laser' and nullif(p->>'machine_id', '') is not null then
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


-- passes as rows: one per lot the laser or polish sent back (a job that came back in parts has several), and one for what is still out.
-- p_pieces: only these pieces count for the heights (the piece page); ct is always of the whole lot, it is weighed together
create or replace function public.passes_of(p_laser uuid[], p_polish uuid[], p_pieces uuid[] default null) returns setof jsonb language sql stable security definer set search_path to 'public' as $function$
  with lj as (select j.*, coalesce(j.batch_id, (select ch.batch_id from laser_job_inputs i join chocolates ch on ch.id = i.piece_id where i.job_id = j.id and i.piece_type = 'chocolate' limit 1)) bid
                from laser_jobs j where j.id = any(p_laser) and j.deleted_at is null and j.status <> 'cancelled' and j.site_id = any(array(select visible_site_ids()))),
  lr as (
    select lj.id, s.id sid, s.at back, s.weight_in wi, s.weight wo, s.person_id pid, false still from lj join laser_sends s on s.job_id = lj.id and s.deleted_at is null
    union all   -- a job from before the laser entered its own work
    select lj.id, null, lj.received_at, lj.input_weight, lj.output_weight, laser_job_operator(lj.id), false from lj where lj.status in ('received', 'partly_received') and not exists (select 1 from laser_sends s where s.job_id = lj.id and s.deleted_at is null)
    union all
    select lj.id, null, null, case when lj.status = 'issued' then lj.input_weight end, null, null, true from lj where lj.status in ('issued', 'partly_received')),
  pj as (select j.* from polish_jobs j where j.id = any(p_polish) and j.deleted_at is null and j.status <> 'cancelled' and j.site_id = any(array(select visible_site_ids())))
  select jsonb_strip_nulls(jsonb_build_object('dept', 'laser', 'id', lj.id, 'root', lj.id, 'send', r.sid, 'no', lj.job_no, 'batch_id', lj.bid, 'batch_no', (select batch_no from batches where id = lj.bid),
      'cycle', (select max(c.cycle_no) from cycles c where c.batch_id = lj.bid and c.status = 'completed' and c.deleted_at is null and c.end_at <= lj.issued_at),
      'work', coalesce(array_to_string(lj.processes, ' + '), case lj.operation when 'pkt' then 'Cutting / PKT' else 'Facing' end), 'by', coalesce((select name from people where id = coalesce(r.pid, laser_job_operator(lj.id))), (select name from parties where id = lj.issued_to_party)),
      'outside', nullif(lj.issued_to_party is not null, false), 'on', nullif(laser_job_machine_codes(lj.id), '[]'::jsonb), 'out', lj.issued_at, 'start', handover_start(lj.id, lj.issued_at), 'back', r.back, 'still', nullif(r.still, false),
      'seen', (select max(coalesce(h.done_at, h.updated_at)) from handovers h where h.send_id = r.sid and h.status = 'accepted' and h.deleted_at is null),
      'pcs', case when r.still then (select sum(case when i.piece_type = 'chocolate' then coalesce((select total_pieces from chocolates where id = i.piece_id), 1) else 1 end) from laser_job_inputs i where i.job_id = lj.id and i.status = 'pending')
                  else (select count(*) from laser_job_outputs o where o.job_id = lj.id and o.deleted_at is null and (r.sid is null or o.send_id = r.sid) and not (o.role = 'cell_piece' and o.piece_type = 'chocolate')) end,
      'wi', r.wi, 'wo', r.wo, 'hb', round(x.hb, 4), 'ha', round(x.ha, 4), 'hn', nullif(x.n, 0), 'rework', case when lj.rework_reason is not null then jsonb_build_object('no', (select job_no from laser_jobs where id = lj.rework_of), 'why', lj.rework_reason) end))
    from lr r join lj on lj.id = r.id
    left join lateral (select avg(o.height_before) hb, avg(o.height) ha, count(*) n from laser_job_outputs o where not r.still and o.job_id = lj.id and o.deleted_at is null and (r.sid is null or o.send_id = r.sid) and o.height is not null and o.height_before is not null
                         and (p_pieces is null or o.piece_id = any(p_pieces))) x on true
  union all
  select jsonb_strip_nulls(jsonb_build_object('dept', 'polish', 'id', j.id, 'root', coalesce(j.part_of, j.id), 'send', s.id, 'no', j.job_no, 'batch_id', j.batch_id, 'batch_no', (select batch_no from batches where id = j.batch_id), 'cycle', j.after_cycle,
      'work', polish_sides_text(j.id), 'by', (select name from people where id = coalesce(s.person_id, j.returned_by, j.issued_to)), 'on', (select jsonb_build_array(code) from polish_ghantis where id = j.ghanti_id), 'out', j.issued_at, 'start', handover_start(j.id, j.issued_at),
      'back', case when j.status = 'received' then coalesce(s.at, j.received_at) end, 'still', nullif(j.status = 'issued', false), 'seen', (select max(coalesce(h.done_at, h.updated_at)) from handovers h where h.send_id = s.id and h.status = 'accepted' and h.deleted_at is null),
      'part', nullif(j.part_of is not null or exists (select 1 from polish_jobs y where y.part_of = j.id), false), 'pcs', x.pcs, 'held', nullif(x.held, 0),
      'wi', case when j.status = 'issued' then polish_weight_in(j.id) else s.weight_in end, 'wo', s.weight, 'hb', round(x.hb, 4), 'ha', round(x.ha, 4), 'hn', nullif(x.n, 0),
      'rework', case when j.rework_reason is not null then jsonb_build_object('no', (select job_no from polish_jobs where id = j.rework_of), 'why', j.rework_reason) end))
    from pj j left join polish_sends s on s.job_id = j.id and s.deleted_at is null
    left join lateral (select count(*) pcs, count(*) filter (where pp.held) held, avg(coalesce(pp.pre_polish_h, pp.height_before)) filter (where m.ok) hb, avg(pp.height_after) filter (where m.ok) ha, count(*) filter (where m.ok) n
        from polish_job_pieces pp cross join lateral (select j.status = 'received' and not coalesce(pp.held, false) and pp.height_after is not null and coalesce(pp.pre_polish_h, pp.height_before) is not null and (p_pieces is null or pp.piece_id = any(p_pieces)) ok) m
       where pp.job_id = j.id) x on true $function$;
revoke all on function public.passes_of(uuid[], uuid[], uuid[]) from public, anon, authenticated;

-- every pass of one batch ('batch'), one piece ('block', 'seed', 'chocolate') or the lot of a job ('laser_job', 'polish_job'), oldest first
create or replace function public.lot_passes(p_type text, p_id uuid) returns jsonb language plpgsql stable security definer set search_path to 'public' set jit to off as $function$
declare b uuid; ids uuid[]; l uuid[]; q uuid[];
begin
  if not (can('machines.view') or can('laser.view') or can('polish.work') or can('stock.view')) then raise exception 'NOT_ALLOWED'; end if;
  if p_type = 'batch' then b := p_id;
  elsif p_type = 'laser_job' then
    select coalesce(j.batch_id, (select ch.batch_id from laser_job_inputs i join chocolates ch on ch.id = i.piece_id where i.job_id = j.id and i.piece_type = 'chocolate' limit 1)) into b from laser_jobs j where j.id = p_id;
    if b is null then ids := array(select piece_id from laser_job_inputs where job_id = p_id union select piece_id from laser_job_outputs where job_id = p_id); end if;
  elsif p_type = 'polish_job' then
    select batch_id into b from polish_jobs where id = p_id;
    if b is null then ids := array(select piece_id from polish_job_pieces where job_id = p_id); end if;
  else ids := array[p_id]; end if;
  if b is not null then
    l := array(select id from laser_jobs where batch_id = b union select i.job_id from laser_job_inputs i join chocolates ch on ch.id = i.piece_id where ch.batch_id = b and i.piece_type = 'chocolate' and i.status <> 'cancelled');
    q := array(select id from polish_jobs where batch_id = b);
  else
    l := array(select job_id from laser_job_inputs where piece_id = any(ids) and status <> 'cancelled' union select job_id from laser_job_outputs where piece_id = any(ids) and deleted_at is null);
    q := array(select job_id from polish_job_pieces where piece_id = any(ids));
  end if;
  return coalesce((select jsonb_agg(x order by x->>'out', x->>'back' nulls last, x->>'no') from passes_of(l, q, case when p_type in ('block', 'seed') then ids end) x), '[]'::jsonb);
end $function$;
revoke all on function public.lot_passes(text, uuid) from public, anon; grant execute on function public.lot_passes(text, uuid) to authenticated;

-- how long lots take: per laser machine and ghanti, and the passes that came back in the last days (for the losses to check)
create or replace function public.process_turnaround(p_days int default 30) returns jsonb language plpgsql stable security definer set search_path to 'public' set jit to off as $function$
declare since timestamptz := now() - make_interval(days => greatest(1, least(p_days, 180))); r text := current_person_role()::text; las boolean := r <> 'polish'; pol boolean := r <> 'laser';
begin
  if not (can('machines.view') or can('laser.view') or can('polish.work')) then raise exception 'NOT_ALLOWED'; end if;
  return jsonb_build_object('days', greatest(1, least(p_days, 180)),
    'laser', case when las then (with t as (select j.id, extract(epoch from j.received_at - handover_start(j.id, j.issued_at)) / 3600 h from laser_jobs j where j.status = 'received' and j.received_at >= since and j.issued_to_party is null and j.deleted_at is null
                                    and j.received_at > handover_start(j.id, j.issued_at) and j.site_id = any(array(select visible_site_ids())))
      select jsonb_build_object('n', (select count(*) from t), 'h', (select round(percentile_cont(0.5) within group (order by h)::numeric, 1) from t), 'on', coalesce((select jsonb_object_agg(code, x) from (
        select m.code, jsonb_build_object('n', count(*), 'h', round(percentile_cont(0.5) within group (order by t.h)::numeric, 1)) x from t join (select distinct job_id, machine_id from laser_job_machines where deleted_at is null) u on u.job_id = t.id join laser_machines m on m.id = u.machine_id group by m.code) z), '{}'::jsonb))) end,
    'polish', case when pol then (with t as (select j.id, j.ghanti_id, extract(epoch from j.received_at - handover_start(j.id, j.issued_at)) / 3600 h from polish_jobs j where j.status = 'received' and j.received_at >= since and j.deleted_at is null
                                    and j.received_at > handover_start(j.id, j.issued_at) and j.site_id = any(array(select visible_site_ids())))
      select jsonb_build_object('n', (select count(*) from t), 'h', (select round(percentile_cont(0.5) within group (order by h)::numeric, 1) from t), 'on', coalesce((select jsonb_object_agg(code, x) from (
        select g.code, jsonb_build_object('n', count(*), 'h', round(percentile_cont(0.5) within group (order by t.h)::numeric, 1)) x from t join polish_ghantis g on g.id = t.ghanti_id group by g.code) z), '{}'::jsonb))) end,
    'passes', coalesce((select jsonb_agg(x order by x->>'back' desc) from passes_of(
        case when las then array(select id from laser_jobs where status in ('received', 'partly_received') and coalesce(received_at, updated_at) >= since order by issued_at desc limit 80) else '{}' end,
        case when pol then array(select id from polish_jobs where status = 'received' and received_at >= since order by issued_at desc limit 80) else '{}' end) x where x ? 'back' and x ? 'wo'), '[]'::jsonb));
end $function$;
revoke all on function public.process_turnaround(int) from public, anon; grant execute on function public.process_turnaround(int) to authenticated;

create or replace function public.polish_job_json(p_job uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('id', j.id, 'job_no', j.job_no, 'batch_id', j.batch_id, 'batch_no', b.batch_no, 'layout_version', b.layout_version, 'after_cycle', j.after_cycle, 'sides', j.sides, 'side', coalesce(j.side, case when j.sides = 2 then 'both' else 'growth' end),
    'weight_in', case when j.status = 'issued' then polish_weight_in(j.id) else (select weight_in from polish_sends where job_id = j.id and deleted_at is null) end,
    'weight_out', (select weight from polish_sends where job_id = j.id and deleted_at is null), 'sides_text', polish_sides_text(j.id), 'status', j.status, 'part_of', (select job_no from polish_jobs where id = j.part_of), 'rework', case when j.rework_reason is not null then jsonb_build_object('no', (select job_no from polish_jobs where id = j.rework_of), 'why', j.rework_reason) end, 'issued_at', j.issued_at, 'received_at', j.received_at, 'notes', j.notes,
    'to', (select name from people where id = j.issued_to), 'by', (select name from people where id = j.issued_by),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object('cell_no', pp.cell_no, 'type', pp.piece_type, 'piece_id', pp.piece_id, 'no', pp.piece_no,
        'code', coalesce((select short_code from seeds where id = pp.piece_id), (select short_code from blocks where id = pp.piece_id)),
        'sides', coalesce(pp.sides, j.sides), 'side', coalesce(pp.side, j.side, case when coalesce(pp.sides, j.sides) = 2 then 'both' else 'growth' end), 'before', pp.height_before, 'pre', pp.pre_polish_h,
        'weight', case when j.status <> 'issued' then null when pp.piece_type = 'seed' then (select weight from seeds where id = pp.piece_id) else (select weight from blocks where id = pp.piece_id) end, 'after', pp.height_after, 'held', pp.held, 'reason', pp.hold_reason) order by pp.cell_no)
      from polish_job_pieces pp where pp.job_id = j.id), '[]'::jsonb),
    'names', case when j.batch_id is not null then names_of(jsonb_build_array(batch_name_json(j.batch_id)))
                  else names_of((select jsonb_agg(piece_name_json(pp.piece_type, pp.piece_id)) from polish_job_pieces pp where pp.job_id = j.id)) end)
  from polish_jobs j left join batches b on b.id = j.batch_id where j.id = p_job
$function$;

create or replace function public.batch_route(p_batch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return (
select case when lc.id is null then null else jsonb_build_object(
    'after_cycle', lc.cycle_no,
    'at', case when exists (select 1 from polish_jobs where batch_id = p_batch and status = 'issued') then 'polish'
               when (select status from chocolates where id = lc.output_chocolate_id) = 'at_laser' then 'laser'
               when exists (select 1 from laser_jobs j join laser_job_inputs i on i.job_id = j.id where j.batch_id = p_batch and j.issued_at >= lc.end_at and i.status = 'pending') then 'laser'
               else 'lab' end,
    'polish_job', (select jsonb_build_object('id', pj.id, 'job_no', pj.job_no, 'sides', pj.sides, 'issued_at', pj.issued_at, 'to', (select name from people where id = pj.issued_to),
                     'cells', (select jsonb_agg(jsonb_build_object('cell_no', pp.cell_no, 'piece_no', pp.piece_no, 'before', pp.height_before, 'sides', coalesce(pp.sides, pj.sides)) order by pp.cell_no)
                               from polish_job_pieces pp where pp.job_id = pj.id))
                   from polish_jobs pj where pj.batch_id = p_batch and pj.status = 'issued' order by pj.issued_at desc limit 1),
    'steps', coalesce((select jsonb_agg(s order by s->>'out_at') from (
        select jsonb_build_object('dept', 'laser', 'what', coalesce(array_to_string(j.processes, ', '), 'Laser'), 'job_no', j.job_no,
                 'out_at', j.issued_at, 'back_at', i.received_at, 'mode', i.mode) s
          from laser_job_inputs i join laser_jobs j on j.id = i.job_id
         where i.piece_id = lc.output_chocolate_id and j.issued_at >= lc.end_at and i.status <> 'cancelled'
        union all
        select jsonb_build_object('dept', 'laser', 'what', coalesce(array_to_string(j.processes, ', '), 'Laser') || ' · ' || count(*) || ' pcs', 'job_no', j.job_no,
                 'out_at', j.issued_at, 'back_at', case when bool_and(i.status = 'received') then max(i.received_at) end, 'mode', 'pieces')
          from laser_jobs j join laser_job_inputs i on i.job_id = j.id
         where j.batch_id = p_batch and j.issued_at >= lc.end_at and i.status <> 'cancelled'
         group by j.id, j.processes, j.job_no, j.issued_at
        union all
        select jsonb_build_object('dept', 'polish', 'what', polish_sides_text(pj.id), 'job_no', pj.job_no,
                 'out_at', pj.issued_at, 'back_at', pj.received_at)
          from polish_jobs pj where pj.batch_id = p_batch and (pj.after_cycle = lc.cycle_no or pj.issued_at >= lc.end_at) and pj.status <> 'cancelled') z), '[]'::jsonb)) || case when batch_acid_pending(p_batch) then '{"acid": true}'::jsonb else '{}'::jsonb end end
  from (select 1) one
  left join lateral (select * from cycles c where c.batch_id = p_batch and c.status = 'completed' order by c.cycle_no desc limit 1) lc on true
  );
end
$function$;

create or replace function public.sync_required_permission(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'batch.continue' then 'floor.load_batch' when 'batch.pieces' then 'floor.start_cycle' when 'history.link' then 'floor.load_batch' when 'history.sheet' then 'admin.manage' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle' when 'cycle.shutdown' then 'floor.end_cycle' when 'cycle.stage' then 'floor.start_cycle' when 'leak.test' then 'floor.start_cycle' when 'cycle.stop' then 'floor.end_cycle' when 'cycle.resume' then 'floor.end_cycle' when 'cycle.reopen' then 'floor.end_cycle' when 'cycle.laser_plan' then 'floor.end_cycle' when 'packet.split' then 'stock.boxes' when 'heat.round' then 'floor.end_cycle' when 'admin.override' then 'admin.manage'
    when 'reading.add' then 'floor.reading' when 'defect.report' then 'floor.reading' when 'plan.add' then 'floor.reading' when 'plan.close' then 'floor.reading' when 'handover.seen' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'maintenance.log' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
    when 'machine.photos' then 'floor.photos' when 'recipe.change' then 'admin.manage' when 'cycle.start_time' then 'floor.start_cycle'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.send' then 'laser.receive' when 'laser.resend' then 'laser.receive' when 'laser.output' then 'laser.receive' when 'laser.machines' then 'laser.receive' when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.send' then 'polish.work' when 'polish.resend' then 'polish.work' when 'polish.cancel' then 'polish.supervise' when 'polish.ghanti' then 'polish.work'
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
    when 'admin.fix' then '*'   -- 0172: a plain admin, checked in the action
    when 'result.edit' then 'admin.manage' when 'final.approve' then '*' when 'final.keep' then '*' end $function$;

create or replace function public.sync_apply(p_kind text, p jsonb, p_at timestamp with time zone)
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
     and p_kind not in ('owner.issue', 'owner.cancel', 'recipe.change', 'handover.confirm', 'handover.reject', 'handover.recall', 'history.link', 'history.sheet') then   -- 0171: the record of the past
    raise exception 'OWNER_READ_ONLY (the owner screen only looks; an admin or the floor does this)'; end if;
  if need <> '*' and not can(need) then
    raise exception 'NOT_ALLOWED: % cannot "%"', (select name from people where id = current_person_id()), (select label from permissions where code = need);
  end if;
  if p_kind = 'handover.confirm' then return handover_confirm(p, p_at); end if;
  if p_kind = 'handover.reject' then return handover_reject(p, p_at); end if;
  if p_kind = 'handover.recall' then return handover_recall(p, p_at); end if;
  if p_kind = 'handover.override' then return handover_override(p, p_at); end if;
  if p_kind = 'handover.resend' then return handover_resend(p, p_at); end if;
  if p_kind = 'admin.fix' then return admin_fix(p, p_at); end if;
  perform station_guard(p_kind, p);
  perform layout_guard(p_kind, p);   -- 0153: numbers of an older layout are refused
  if p_kind = 'defect.clear' then return defect_clear(p, p_at); end if;
  if p_kind = 'layout.correct' then return layout_correct(p, p_at); end if;
  if p_kind = 'laser.send' then return laser_send(p, p_at); end if;       -- 0157: work + group photo + destination, in one save
  if p_kind = 'laser.resend' then return laser_resend(p, p_at); end if;
  if p_kind = 'polish.send' then return polish_send(p, p_at); end if;     -- 0159: heights + total ct + group photo, to the Lab Office
  if p_kind = 'polish.resend' then return polish_resend(p, p_at); end if;
  if p_kind = 'polish.ghanti' then return polish_ghanti_set(p, p_at); end if;   -- 0173
  if p_kind = 'laser.machines' then return laser_machines_set(p, p_at); end if;
  if p_kind = 'laser.vault_return' then return vault_return(p, p_at); end if;
  if p_kind = 'laser.vault_withdraw' then return vault_withdraw(p, p_at); end if;
  if p_kind = 'polish.issue' then perform polish_faced_check(p, p_at); perform laser_return_moves_on(p, p_at); end if;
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
  -- 0172: a laser or polish issue an Admin cancels is in the log too
  if p_kind in ('laser.cancel', 'polish.cancel') and is_plain_admin() and not coalesce((r->>'already')::boolean, false) then
    perform admin_log(gen_random_uuid(), case p_kind when 'laser.cancel' then 'cancel_laser' else 'cancel_polish' end, coalesce(l.site_id, o.site_id), p->>'reason', p_at, jsonb_build_object('job', coalesce(l.job_no, o.job_no), 'issued', coalesce(l.issued_at, o.issued_at)),
      jsonb_build_object('back in stock', coalesce(r->'cancelled', r->'stock_back')), case p_kind when 'laser.cancel' then 'laser' else 'polish' end, (p->>'job_id')::uuid, coalesce(l.job_no, o.job_no), coalesce((r->>'cancelled')::int, (r->>'stock_back')::int))
      from (select 1) z left join laser_jobs l on p_kind = 'laser.cancel' and l.id = (p->>'job_id')::uuid left join polish_jobs o on p_kind = 'polish.cancel' and o.id = (p->>'job_id')::uuid;
  end if;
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
