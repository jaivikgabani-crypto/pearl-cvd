-- 0171 · Kodllin migration workbench and cycles typed in from the paper sheet (owner 24-12-2026)
-- 1. kind history.sheet: an Admin or the Owner types the earlier cycles of a batch from the paper sheet, several in one go with one PIN. No clock, checklist, moly or hourly
--    readings are asked for: these cycles are history (sheet_cycles, 0170), the live floor never sees them.
-- 2. history_workbench(): every batch that began before this app or came from Kodllin: needs earlier cycles, all linked, or archived, with the best match to link.
-- 3. The owner may do these two (history.link, history.sheet): it is the record of the past, not floor work.
-- Additive: old phones keep working.

-- {batch_id, cycles: [{no, machine_id, run_no, start_at, end_at, hours, pieces, h_in, h_out, w_in, w_out, note, photos}], remove: [no], signed_by}
create or replace function public.sheet_cycles_save(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare b batches; x jsonb; n int; s timestamptz; e timestamptz; h numeric; who uuid := coalesce(signer_of(p), current_person_id()); other record; sid uuid; saved int := 0; gone int := 0;
begin
  if not exists (select 1 from people where id = who and role = 'admin' and deleted_at is null) then raise exception 'ADMIN_ONLY (only an Admin or the Owner types in cycles from the sheet)'; end if;
  select * into b from batches where id = (p->>'batch_id')::uuid and site_id = any(array(select visible_site_ids())) and deleted_at is null for update; if b.id is null then raise exception 'UNKNOWN_BATCH'; end if;
  for x in select value from jsonb_array_elements(coalesce(p->'remove', '[]'::jsonb)) loop
    update sheet_cycles set deleted_at = p_at where batch_id = b.id and cycle_no = (x #>> '{}')::int and deleted_at is null; if found then gone := gone + 1; end if;
  end loop;
  for x in select value from jsonb_array_elements(coalesce(p->'cycles', '[]'::jsonb)) order by (value->>'no')::int loop
    n := (x->>'no')::int; s := (x->>'start_at')::timestamptz; e := (x->>'end_at')::timestamptz; h := (x->>'hours')::numeric;
    if n is null or n not between 1 and 60 then raise exception 'SHEET_CYCLE_NO (the cycle number must be 1 to 60)'; end if;
    if s is null then raise exception 'SHEET_START (cycle % needs its start date)', n; end if;
    if s > p_at or e > p_at then raise exception 'SHEET_FUTURE (cycle % is in the future: check the dates)', n; end if;
    if e is not null and e <= s then raise exception 'SHEET_TIMES (cycle % ends before it starts)', n; end if;
    if e is not null and h > extract(epoch from e - s) / 3600 + 1 then raise exception 'SHEET_HOURS (cycle %: % h do not fit between its start and end)', n, h; end if;
    if exists (select 1 from jsonb_array_elements(batch_timeline(b.id)->'cycles') c where (c->>'no')::int = n and c->>'era' <> 'sheet') then raise exception 'SHEET_NO_TAKEN (cycle % is already recorded)', n; end if;
    -- the numbers and the dates must run the same way
    select (c->>'no')::int no, (c->>'start')::timestamptz st, coalesce((c->>'end')::timestamptz, (c->>'start')::timestamptz) en into other from jsonb_array_elements(batch_timeline(b.id)->'cycles') c
     where (c->>'no')::int <> n and (((c->>'no')::int > n and (c->>'start')::timestamptz < coalesce(e, s)) or ((c->>'no')::int < n and coalesce((c->>'end')::timestamptz, (c->>'start')::timestamptz) > s)) order by abs((c->>'no')::int - n) limit 1;
    if other.no is not null then raise exception 'SHEET_ORDER (cycle % does not fit: cycle % ran from % to %)', n, other.no, to_char(other.st at time zone 'Asia/Kolkata', 'DD Mon YY'), to_char(other.en at time zone 'Asia/Kolkata', 'DD Mon YY'); end if;
    insert into sheet_cycles(site_id, batch_id, cycle_no, machine_id, run_no, start_at, end_at, run_hours, pieces, h_in, h_out, w_in, w_out, note, person_id)
    values (b.site_id, b.id, n, (x->>'machine_id')::uuid, nullif(trim(x->>'run_no'), ''), s, e, h, (x->>'pieces')::int, (x->>'h_in')::numeric, (x->>'h_out')::numeric, (x->>'w_in')::numeric, (x->>'w_out')::numeric, nullif(trim(x->>'note'), ''), who)
    on conflict (batch_id, cycle_no) where deleted_at is null do update set machine_id = excluded.machine_id, run_no = excluded.run_no, start_at = excluded.start_at, end_at = excluded.end_at, run_hours = excluded.run_hours, pieces = excluded.pieces,
      h_in = excluded.h_in, h_out = excluded.h_out, w_in = excluded.w_in, w_out = excluded.w_out, note = excluded.note, person_id = excluded.person_id
    returning id into sid;
    perform floor_add_photos(x->'photos', b.site_id, 'sheet_cycle', sid, 'sheet'); saved := saved + 1;
  end loop;
  return jsonb_build_object('batch_id', b.id, 'saved', saved, 'removed', gone);
end $function$;

-- Every batch whose history is not simply 1, 2, 3 … in this app. todo: cycles are missing and the batch is still in work; linked: older cycles are joined or typed in and nothing is
-- missing; archived: a finished batch nobody has to look at. late = it began before this app (its own cycles do not start at 1): these make the "x of y done" counter.
-- jit off: compiling this long query took 2 s, running it 60 ms (450 batches)
create or replace function public.history_workbench() returns jsonb language plpgsql stable security definer set search_path to 'public' set jit to off as $function$
begin
  if not (can('admin.manage') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  return (with pb as materialized (select p.*, b.status, b.kodllin_id is not null kod, b.kodllin_batch_code code, b.total_pieces pcs, b.ident_run, coalesce(b.status in ('growing', 'loaded'), false) live from pe_batches() p join batches b on b.id = p.id where b.status <> 'cancelled'),
    cy as materialized (select c.batch_id, min(c.cycle_no) lo, max(c.cycle_no) hi, count(*) n, min(c.start_at) s, max(coalesce(c.end_at, c.start_at)) e, array_agg(c.cycle_no) nos, sum(c.run_hours) hours, (array_agg(c.run_no order by c.cycle_no desc) filter (where c.run_no is not null))[1] run,
                          (array_agg(c.avg_growth order by c.cycle_no desc))[1] h_out from cycles c join pb on pb.id = c.batch_id where c.deleted_at is null group by 1),
    lk as materialized (select l.batch_id, l.from_batch_id from batch_history_links l where l.deleted_at is null),
    sh as materialized (select batch_id, array_agg(cycle_no order by cycle_no) nos, min(start_at) s from sheet_cycles where deleted_at is null group by 1),
    ch as materialized (select x.batch_id root, c.id from (select distinct batch_id from lk) x cross join lateral batch_chain(x.batch_id) c where c.depth > 0),
    -- the numbers that are there: its own, the ones typed in, and what came before in the linked batches
    has as materialized (select pb.id, array(select distinct z.no from (select unnest(cy.nos) no union all select unnest(sh.nos) union all
                             select c.cycle_no from ch join cycles c on c.batch_id = ch.id and c.deleted_at is null where ch.root = pb.id and (cy.s is null or c.start_at < cy.s) union all
                             select unnest(s2.nos) from ch join sh s2 on s2.batch_id = ch.id where ch.root = pb.id) z order by 1) nos
                           from pb left join cy on cy.batch_id = pb.id left join sh on sh.batch_id = pb.id where cy.lo > 1 or cy.hi > cy.n or sh.batch_id is not null or pb.kod or exists (select 1 from lk where pb.id in (lk.batch_id, lk.from_batch_id))),
    r as (select pb.*, cy.lo, cy.hi, cy.s, cy.e, cy.run, cy.hours, cy.h_out, has.nos, coalesce(cy.lo > 1 or cy.hi > cy.n, false) late, array(select g from generate_series(1, greatest(cy.hi, has.nos[cardinality(has.nos)])) g where g <> all(has.nos)) missing,
                 sh.nos sheet, (select jsonb_agg(jsonb_build_object('batch_id', o.id, 'batch_no', o.batch_no, 'machine', o.machine, 'run', coalesce(o.ident_run, f.run), 'kodllin', o.kod, 'code', o.code, 'pieces', o.pcs, 'status', o.status) || jsonb_build_object('lo', f.lo, 'hi', f.hi) order by f.lo) from lk l join pb o on o.id = l.from_batch_id left join cy f on f.batch_id = l.from_batch_id where l.batch_id = pb.id) links,
                 (select jsonb_agg(jsonb_build_object('batch_id', o.id, 'batch_no', o.batch_no, 'machine', o.machine, 'run', coalesce(o.ident_run, f.run), 'kodllin', o.kod, 'code', o.code, 'pieces', o.pcs, 'status', o.status)) from lk l join pb o on o.id = l.batch_id left join cy f on f.batch_id = l.batch_id where l.from_batch_id = pb.id) next
            from has join pb on pb.id = has.id left join cy on cy.batch_id = pb.id left join sh on sh.batch_id = pb.id)
    select jsonb_agg(jsonb_build_object('batch_id', r.id, 'batch_no', r.batch_no, 'machine', r.machine, 'run', coalesce(r.ident_run, r.run), 'now', r.now_machine, 'kodllin', r.kod, 'code', r.code, 'status', r.status, 'live', r.live, 'late', r.late, 'pieces', r.pcs,
        'first', r.lo, 'last', r.hi, 'start', r.s, 'end', r.e, 'hours', r.hours, 'h_out', r.h_out, 'have', to_jsonb(r.nos), 'missing', to_jsonb(r.missing), 'sheet', to_jsonb(coalesce(r.sheet, '{}')), 'links', coalesce(r.links, '[]'::jsonb), 'next', coalesce(r.next, '[]'::jsonb),
        'tab', case when r.live and cardinality(r.missing) > 0 then 'todo' when r.links is not null or r.next is not null or r.sheet is not null then 'linked' when r.live then 'linked' else 'archived' end,
        -- older batches of the same machine and run whose numbers are missing here
        'match', case when r.live and cardinality(r.missing) > 0 then (select jsonb_agg(jsonb_build_object('batch_id', o.id, 'batch_no', o.batch_no, 'machine', o.machine, 'run', coalesce(o.ident_run, oc.run), 'kodllin', o.kod, 'code', o.code, 'pieces', o.pcs, 'status', o.status) || jsonb_build_object('lo', oc.lo, 'hi', oc.hi, 'n', oc.n, 'hours', oc.hours, 'h_out', oc.h_out, 'start', oc.s, 'end', oc.e) order by oc.lo)
            from pb o join cy oc on oc.batch_id = o.id where o.id <> r.id and o.machine = r.machine and o.key = r.key and (o.yy is null or r.yy is null or o.yy = r.yy) and oc.s < r.s and oc.nos && r.missing and not exists (select 1 from ch where (ch.root, ch.id) in ((r.id, o.id), (o.id, r.id)))) end)
      order by r.live desc, r.s desc nulls last) from r);
end $function$;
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
  perform station_guard(p_kind, p);
  perform layout_guard(p_kind, p);   -- 0153: numbers of an older layout are refused
  if p_kind = 'defect.clear' then return defect_clear(p, p_at); end if;
  if p_kind = 'layout.correct' then return layout_correct(p, p_at); end if;
  if p_kind = 'laser.send' then return laser_send(p, p_at); end if;       -- 0157: work + group photo + destination, in one save
  if p_kind = 'laser.resend' then return laser_resend(p, p_at); end if;
  if p_kind = 'polish.send' then return polish_send(p, p_at); end if;     -- 0159: heights + total ct + group photo, to the Lab Office
  if p_kind = 'polish.resend' then return polish_resend(p, p_at); end if;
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
  if p_kind = 'history.link' then return history_link(p, p_at); end if;
  if p_kind = 'history.sheet' then return sheet_cycles_save(p, p_at); end if;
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
  if p_kind = 'maintenance.log' then return maintenance_log_add(p, p_at); end if;
  if p_kind = 'repair.send' then return repair_send(p, p_at); end if;
  if p_kind = 'repair.back' then return repair_back(p, p_at); end if;
  if p_kind = 'final.details' then return final_details(p, p_at); end if;
  if p_kind = 'owner.issue' then return owner_issue(p, p_at); end if;
  if p_kind = 'owner.cancel' then return owner_issue_cancel(p, p_at); end if;
  r := sync_apply_floor(p_kind, p, p_at);
  if p_kind = 'batch.load' and jsonb_typeof(p->'history') = 'array' and jsonb_array_length(p->'history') > 0 then
    perform history_link(jsonb_build_object('batch_id', r->>'batch_id', 'add', p->'history', 'signed_by', p->>'signed_by'), p_at); end if;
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
    when 'batch.load' then 'floor.load_batch' when 'batch.continue' then 'floor.load_batch' when 'batch.pieces' then 'floor.start_cycle' when 'history.link' then 'floor.load_batch' when 'history.sheet' then 'admin.manage' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle' when 'cycle.shutdown' then 'floor.end_cycle' when 'cycle.stage' then 'floor.start_cycle' when 'leak.test' then 'floor.start_cycle' when 'cycle.stop' then 'floor.end_cycle' when 'cycle.resume' then 'floor.end_cycle' when 'cycle.reopen' then 'floor.end_cycle' when 'cycle.laser_plan' then 'floor.end_cycle' when 'packet.split' then 'stock.boxes' when 'heat.round' then 'floor.end_cycle' when 'admin.override' then 'admin.manage'
    when 'reading.add' then 'floor.reading' when 'defect.report' then 'floor.reading' when 'plan.add' then 'floor.reading' when 'plan.close' then 'floor.reading' when 'handover.seen' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'maintenance.log' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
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

create or replace function public.sheet_story_json(s sheet_cycles)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('id', s.id, 'batch_id', s.batch_id, 'batch_no', (select batch_no from batches where id = s.batch_id), 'no', s.cycle_no, 'era', 'sheet', 'machine', (select code from machines where id = s.machine_id), 'run', s.run_no,
    'start', s.start_at, 'end', s.end_at, 'running', false, 'final', s.is_final, 'hours', s.run_hours, 'pcs', s.pieces, 'h_in', s.h_in, 'h_out', s.h_out, 'w_in', s.w_in, 'w_out', s.w_out, 'note', nullif(trim(s.note), ''),
    'by', (select name from people where id = s.person_id),
    'photos', (select jsonb_agg(storage_path order by taken_at) from photos where entity_type = 'sheet_cycle' and entity_id = s.id and deleted_at is null)) $function$;

revoke all on function public.sheet_cycles_save(jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.history_workbench() from public, anon; grant execute on function public.history_workbench() to authenticated;
