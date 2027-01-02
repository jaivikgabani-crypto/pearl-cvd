-- 0215: Send a whole box also takes the lots that wait BETWEEN cycles (their pieces are 'in_batch'). 0214 skipped them, so
-- BOX-5 "Lots for Loading" sent nothing. Additive, safe to run twice: three columns on box_sends and four functions replaced.
-- No existing row is changed. batch.pieces / batch.next (the one-by-one re-add) are not touched.
-- One job PER BATCH (a laser / polish job has one batch_id, and the return goes back to that batch), each made by the ordinary
-- laser.issue / polish.issue of that batch; pieces from stock and whole chocolates make one more job. box_sends.group_id ties
-- the jobs of one send together. Everything runs in the one save: a refusal of any job keeps nothing of any of them.
alter table public.box_sends add column if not exists group_id uuid;     -- the save's job_id: all jobs of one send
alter table public.box_sends add column if not exists batch_id uuid references public.batches(id);
alter table public.box_sends add column if not exists skipped int not null default 0;   -- pieces of the box that did not go
create index if not exists box_sends_group on public.box_sends (group_id);

-- ── what is in a box, what goes, what stays and what stops it ───────────────
-- goes: free pieces and chocolates (as 0214), and 'in_batch' pieces of an open batch that is not growing now.
-- stays (skipped, said by name): already at the laser / polish, its run is growing now, on no open batch, and a seed of a batch
--   for the laser (laser.issue of a batch takes blocks only).
-- stops the whole box (blockers, as 0214): held, rejected, trial reject, and for polish what may not be polished yet.
create or replace function public.box_send_plan(p_box uuid, p_dest text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare x record; why text; skip text; st text; list jsonb := '[]'::jsonb; stop jsonb := '[]'::jsonb; left_out jsonb := '[]'::jsonb; lots jsonb := '[]'::jsonb;
        run text[] := '{}'; bid uuid; bno text; cell int; n_c int := 0; n_b int := 0; n_s int := 0; g record; c record; v numeric; about boolean;
        ct numeric := 0; missing boolean := false; any_about boolean := false;
begin
  for x in
    select 'chocolate' t, h.id, h.chocolate_no no, h.status::text status, coalesce(h.current_weight, h.weight) w, h.height, h.origin_cycle_id cyc
      from chocolates h where h.box_id = p_box and h.deleted_at is null
    union all
    select 'block', k.id, k.block_no, k.status::text, k.weight, k.height, null from blocks k
     where k.deleted_at is null and (k.box_id = p_box or k.box_id in (select y.id from storage_boxes y where y.purpose = 'packet' and y.in_box_id = p_box))
    union all
    select 'seed', s.id, s.seed_no, s.status::text, s.weight, s.height, null from seeds s
     where s.deleted_at is null and (s.box_id = p_box or s.box_id in (select y.id from storage_boxes y where y.purpose = 'packet' and y.in_box_id = p_box))
    order by 1, 3
  loop
    bid := null; cell := null; bno := null; why := null; skip := null; st := null;
    if x.status in ('consumed', 'dispatched') then continue; end if;
    if x.status in ('at_laser', 'at_polish') or (x.t <> 'chocolate' and piece_at_work(x.id)) then
      skip := 'out at the laser or polish already';
    elsif x.status = 'in_batch' then
      select c2.batch_id, c2.cell_no, t.batch_no into bid, cell, bno from batch_cells c2 join batches t on t.id = c2.batch_id
       where (case when x.t = 'seed' then c2.seed_id = x.id and c2.block_id is null else c2.block_id = x.id end)
         and c2.held_at_cycle is null and c2.deleted_at is null and t.deleted_at is null and t.status::text not in ('completed', 'cancelled')
       order by c2.created_at desc limit 1;
      st := box_piece_state(x.id);
      why := case
        when hold_pending(x.id) then 'waiting for the hold check'
        when hold_tag(x.id) is not null then 'held: release it first'
        when trial_reject(x.id) then 'came out of a trial run, so it is REJECT'
        when st = 'reject' then 'rejected'
        when st = 'held' then 'held: release it first' end;
      if why is null then
        if bid is null then skip := 'on no open batch';
        elsif exists (select 1 from cycles y where y.batch_id = bid and y.status = 'running' and y.deleted_at is null) then skip := 'its run is growing now';
        elsif p_dest = 'laser' and x.t = 'seed' then skip := 'a seed of a batch: issue it from the batch';
        elsif p_dest = 'laser' and exists (select 1 from polish_jobs j where j.batch_id = bid and j.status = 'issued' and j.deleted_at is null) then skip := 'its batch is at polish';
        elsif p_dest = 'polish' and st in ('needs_laser', 'rough') then why := box_state_words(st);
        elsif p_dest = 'polish' and (select y.output_type from cycles y where y.batch_id = bid and y.status = 'completed' and y.deleted_at is null order by y.cycle_no desc limit 1) is distinct from 'pieces'
          then why := 'its batch is not in separate pieces yet';
        elsif p_dest = 'polish' and not batch_is_faced(bid) then why := 'not faced after its last cycle';   -- the polish gate, said before the PIN
        end if;
      end if;
    else
      -- a free piece or a whole chocolate: as 0214. The run it came from growing right now = the person is warned
      if x.t = 'chocolate' then select y.batch_id into bid from cycles y where y.id = x.cyc;
      else select bc.batch_id into bid from batch_cells bc where (bc.block_id = x.id or bc.seed_id = x.id) and bc.deleted_at is null order by bc.created_at desc limit 1; end if;
      if bid is not null and exists (select 1 from cycles y where y.batch_id = bid and y.status = 'running' and y.deleted_at is null) then
        select batch_no into bno from batches where id = bid;
        if not bno = any(run) then run := run || bno; end if;
      end if;
      bid := null; bno := null;
      st := case when x.t = 'chocolate' then null else box_piece_state(x.id) end;
      why := case
        when x.t <> 'chocolate' and hold_pending(x.id) then 'waiting for the hold check'
        when x.t <> 'chocolate' and trial_reject(x.id) then 'came out of a trial run, so it is REJECT'
        when st = 'reject' then 'rejected'
        when p_dest = 'polish' and x.t = 'chocolate' then 'a whole chocolate: separate it at the laser first'
        when p_dest = 'polish' and st in ('needs_laser', 'rough', 'held') then box_state_words(st)
        when x.status <> 'available' and not (x.t = 'block' and x.status = 'finished') then 'is ' || replace(x.status, '_', ' ')
        when exists (select 1 from polish_job_pieces pp join polish_jobs j on j.id = pp.job_id where pp.piece_id = x.id and not pp.held and j.acid_status = 'pending' and j.deleted_at is null)
          then 'polished, not boiled in acid yet'
      end;
    end if;
    if skip is not null then left_out := left_out || jsonb_build_object('no', x.no, 'why', skip); continue; end if;
    list := list || jsonb_build_object('type', x.t, 'id', x.id, 'no', x.no, 'height', x.height, 'batch_id', bid, 'cell', cell, 'w', x.w);
    if why is not null then stop := stop || jsonb_build_object('no', x.no, 'why', why); end if;
    if x.t = 'chocolate' then n_c := n_c + 1; elsif x.t = 'block' then n_b := n_b + 1; else n_s := n_s + 1; end if;
  end loop;

  -- one lot per batch (the stock pieces are one more, key 'stock'): its weight is the recorded reading, else the calculated one marked "about"
  for g in select nullif(e->>'batch_id', '')::uuid b, count(*) n, array_agg((e->>'id')::uuid) filter (where e->>'type' <> 'chocolate') ids,
             coalesce(sum((e->>'w')::numeric) filter (where e->>'type' = 'chocolate'), 0) cw,
             count(*) filter (where e->>'type' = 'chocolate' and coalesce((e->>'w')::numeric, 0) <= 0) cm
           from jsonb_array_elements(list) e group by 1 order by 1 nulls last loop
    v := g.cw; about := false;
    if g.cm > 0 then v := null; end if;
    if g.ids is not null then
      select * into c from pieces_ct(g.ids);
      if c.missing = 0 and c.ct is not null and not coalesce(c.about, false) then v := v + c.ct;
      elsif g.b is not null and batch_weight_now(g.b) > 0 and not exists (select 1 from batch_cells bc where bc.batch_id = g.b and bc.held_at_cycle is null
              and bc.deleted_at is null and coalesce(bc.seed_id, bc.block_id) <> all(g.ids)) then v := v + batch_weight_now(g.b);
      elsif c.missing = 0 and c.ct is not null then v := v + c.ct; about := true;
      else v := null; end if;
    end if;
    lots := lots || jsonb_build_object('key', coalesce(g.b::text, 'stock'), 'batch_id', g.b, 'batch_no', (select batch_no from batches where id = g.b), 'pcs', g.n,
      'ct', case when v > 0 then round(v, 4) end, 'about', about);
    if coalesce(v, 0) > 0 then ct := ct + v; any_about := any_about or about; else missing := true; end if;
  end loop;

  return jsonb_build_object('pieces', list, 'count', jsonb_array_length(list), 'chocolates', n_c, 'blocks', n_b, 'seeds', n_s, 'lots', lots,
    'ct', case when jsonb_array_length(list) > 0 and not missing then round(ct, 4) end, 'about', any_about, 'blockers', stop, 'running', to_jsonb(run),
    'skipped', left_out, 'on_batch', jsonb_array_length(left_out));
end $$;

create or replace function public.box_send_history(p_box uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(current_person_role()::text, '') not in ('admin', 'supervisor') then raise exception 'NOT_ALLOWED (boxes: admin or shift incharge)'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'dest', s.dest, 'job_no', s.job_no, 'sent_at', s.sent_at, 'pcs', s.pcs, 'ct', s.ct, 'box_no', s.box_no,
      'group_id', coalesce(s.group_id, s.id), 'batch_no', (select batch_no from batches where id = s.batch_id), 'skipped', s.skipped,
      'by', (select name from people where id = s.sent_by), 'to', (select name from people where id = s.to_person),
      'status', coalesce((select j.status::text from laser_jobs j where j.id = s.id and j.deleted_at is null), (select j.status::text from polish_jobs j where j.id = s.id and j.deleted_at is null), 'cancelled'),
      'pieces', s.pieces) order by s.sent_at desc, s.job_no)
    from (select * from box_sends y where y.box_id = p_box and y.site_id in (select visible_site_ids()) order by y.sent_at desc, y.job_no limit 500) s), '[]'::jsonb);
end $$;

create or replace function public.box_send_boxes(p_batch uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(current_person_role()::text, '') not in ('admin', 'supervisor') then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'box_no', v.box_no, 'name', v.name, 'role', v.box_role, 'pcs', q.n) order by length(v.box_no), v.box_no)
    from (select coalesce(h.in_box_id, h.id) vault, count(*) n from (
            select k.box_id from batch_cells c join blocks k on k.id = c.block_id where c.batch_id = p_batch and c.deleted_at is null and k.deleted_at is null and (k.status in ('available', 'finished') or (k.status = 'in_batch' and c.held_at_cycle is null and not piece_at_work(k.id)))
            union all select s.box_id from batch_cells c join seeds s on s.id = c.seed_id where c.batch_id = p_batch and c.deleted_at is null and c.block_id is null and s.deleted_at is null and s.status = 'available'
            union all select o.box_id from cycles y join chocolates o on o.id = y.output_chocolate_id where y.batch_id = p_batch and o.deleted_at is null and o.status = 'available'
          ) p join storage_boxes h on h.id = p.box_id group by 1) q
    join storage_boxes v on v.id = q.vault and v.purpose <> 'packet' and v.active and v.site_id in (select visible_site_ids())), '[]'::jsonb);
end $$;


-- ── the send ────────────────────────────────────────────────────────────────
create or replace function public.box_send(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare jid uuid := nullif(p->>'job_id', '')::uuid; dest text := p->>'dest'; kind text; need text; b storage_boxes; plan jsonb; old box_sends; last box_sends;
        r jsonb; q jsonb; side text := coalesce(nullif(p->>'side', ''), 'growth'); who uuid := nullif(p->>'to_person', '')::uuid;
        lot jsonb; one uuid; bid uuid; mine jsonb; w numeric; nl int; skipped int; moved int := 0; nos text[] := '{}';
begin
  if dest is null or dest not in ('laser', 'polish') then raise exception 'BAD_DESTINATION'; end if;
  kind := dest || '.issue'; need := sync_required_permission(kind);
  perform station_guard(kind, '{}'::jsonb);
  if not can(need) then raise exception 'NOT_ALLOWED: % cannot "%"', (select name from people where id = current_person_id()), (select label from permissions where code = need); end if;
  if jid is null then raise exception 'BAD_JOB_ID'; end if;
  -- one send of a box at a time: the second waits here, then finds nothing left to go
  select * into b from storage_boxes where id = nullif(p->>'box_id', '')::uuid and purpose <> 'packet' and active and site_id in (select visible_site_ids()) for update;
  if b.id is null then raise exception 'UNKNOWN_BOX'; end if;
  select * into old from box_sends where id = jid or group_id = jid order by job_no limit 1;
  if old.id is not null then return jsonb_build_object('job_id', old.id, 'job_no', old.job_no, 'box_no', old.box_no, 'already', true,
    'moved_count', (select sum(pcs) from box_sends where id = jid or group_id = jid), 'skipped_count', (select max(s.skipped) from box_sends s where s.id = jid or s.group_id = jid)); end if;
  if who is null then raise exception 'ISSUE_TO_REQUIRED'; end if;

  plan := box_send_plan(b.id, dest);
  skipped := jsonb_array_length(plan->'skipped');
  if (plan->>'count')::int = 0 then
    select * into last from box_sends s where s.box_id = b.id and exists (select 1 from jsonb_array_elements(s.pieces) e
        where piece_at_work((e->>'id')::uuid) or exists (select 1 from chocolates h where h.id = (e->>'id')::uuid and h.status in ('at_laser', 'at_polish')))
      order by s.sent_at desc, s.job_no desc limit 1;
    if last.id is not null then
      raise exception 'BOX_ALREADY_SENT (% was already sent to % as % by % on %: nothing was sent again)', b.box_no, initcap(last.dest), last.job_no,
        (select name from people where id = last.sent_by), to_char(last.sent_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI');
    end if;
    if exists (select 1 from jsonb_array_elements(plan->'skipped') e where e->>'why' = 'its run is growing now') then
      raise exception 'BOX_IN_RUN (nothing in % can go: its pieces are in a run that is growing now or already out)', b.box_no;
    end if;
    raise exception 'BOX_EMPTY (there is nothing in % to send)', b.box_no;
  end if;
  if jsonb_array_length(plan->'blockers') > 0 then
    raise exception 'BOX_BLOCKED (the whole box cannot go: %)', (select string_agg((e->>'no') || ' ' || (e->>'why'), '; ') from (select e from jsonb_array_elements(plan->'blockers') e limit 4) z)
      || case when jsonb_array_length(plan->'blockers') > 4 then '; and ' || (jsonb_array_length(plan->'blockers') - 4) || ' more' else '' end;
  end if;
  -- exactly what the person saw on the confirm sheet: what goes, and how much stays
  if (p ? 'expect' and (select coalesce(array_agg(e order by e), '{}') from jsonb_array_elements_text(p->'expect') e)
        is distinct from (select coalesce(array_agg(e->>'id' order by e->>'id'), '{}') from jsonb_array_elements(plan->'pieces') e))
     or (p ? 'skipped_count' and (p->>'skipped_count')::int <> skipped) then
    raise exception 'BOX_CHANGED (% changed since you opened this: check the list and send again)', b.box_no;
  end if;
  if jsonb_array_length(plan->'running') > 0 and not coalesce((p->>'confirm_running')::boolean, false) then
    raise exception 'CYCLE_RUNNING (the run of some pieces is growing now: %. Confirm to send anyway)', (select string_agg(e, ', ') from jsonb_array_elements_text(plan->'running') e);
  end if;
  nl := jsonb_array_length(plan->'lots');
  -- more than one lot: each job needs its own weight. One typed total for all of them cannot be split, so it must agree
  if nl > 1 and not p ? 'lot_ct' and nullif(p->>'total_ct', '') is not null and abs((p->>'total_ct')::numeric - coalesce((plan->>'ct')::numeric, -1)) > 0.01 then
    raise exception 'WEIGHT_PER_LOT (% has % lots: enter the weight of each lot)', b.box_no, nl;
  end if;

  for lot in select * from jsonb_array_elements(plan->'lots') loop
    bid := nullif(lot->>'batch_id', '')::uuid;
    one := case when nl = 1 then jid else md5(jid::text || ':' || (lot->>'key'))::uuid end;
    select jsonb_agg(e order by (e->>'cell')::int, e->>'no') into mine from jsonb_array_elements(plan->'pieces') e where e->>'batch_id' is not distinct from bid::text;
    w := coalesce(nullif(p->'lot_ct'->>(lot->>'key'), '')::numeric, case when nl = 1 then nullif(p->>'total_ct', '')::numeric end,
                  case when not (lot->>'about')::boolean then (lot->>'ct')::numeric end);
    if coalesce(w, 0) <= 0 then raise exception 'WEIGHT_REQUIRED (enter the weight of % in ct)', coalesce(lot->>'batch_no', 'the pieces from stock'); end if;

    q := jsonb_build_object('job_id', one, 'total_ct', w, 'notes', concat_ws(' · ', 'Whole box ' || b.box_no, nullif(trim(p->>'notes'), '')));
    if dest = 'laser' then
      q := q || jsonb_strip_nulls(jsonb_build_object('operation', 'facing', 'person_id', who, 'processes', p->'processes', 'target_um', p->'target_um', 'slices_per', p->'slices_per', 'taken_by', p->>'taken_by'))
        || case when p ? 'sr_target_um' then jsonb_build_object('sr_target_um', p->'sr_target_um') else '{}'::jsonb end
        || case when bid is not null then jsonb_build_object('batch_id', bid) else '{}'::jsonb end
        || jsonb_build_object('pieces', (select jsonb_agg(jsonb_build_object('piece_type', e->>'type', 'piece_id', e->>'id', 'piece_no', e->>'no', 'input_id', gen_random_uuid())) from jsonb_array_elements(mine) e));
    elsif bid is not null then
      q := q || jsonb_build_object('batch_id', bid, 'side', side, 'issued_to', who,
        'cells', (select jsonb_agg((e->>'cell')::int) from jsonb_array_elements(mine) e),
        'piece_sides', coalesce((select jsonb_object_agg(e->>'cell', 'both') from jsonb_array_elements(mine) e where e->>'type' = 'seed' and side = 'growth'), '{}'::jsonb));
    else
      q := q || jsonb_build_object('batch_id', null, 'side', side, 'issued_to', who,
        'pieces', (select jsonb_agg(jsonb_build_object('piece_type', e->>'type', 'piece_id', e->>'id',
                     'side', case when e->>'type' = 'seed' and side = 'growth' then 'both' else side end)) from jsonb_array_elements(mine) e));
    end if;

    perform box_context(kind, q);   -- the box ledger says "Issued to laser / polish"
    r := sync_apply(kind, q, p_at);
    perform box_after(kind, q);
    perform trial_guard(kind, q);
    nos := nos || (r->>'job_no');
    moved := moved + jsonb_array_length(mine);

    insert into box_sends(id, group_id, batch_id, skipped, box_id, box_no, dest, job_no, to_person, sent_by, sent_at, pcs, ct, pieces, confirmed_running, site_id, device_id)
    values (one, jid, bid, skipped, b.id, b.box_no, dest, r->>'job_no', who, current_person_id(), p_at, jsonb_array_length(mine), w,
            (select jsonb_agg(jsonb_build_object('type', e->>'type', 'id', e->>'id', 'no', e->>'no')) from jsonb_array_elements(mine) e),
            jsonb_array_length(plan->'running') > 0, b.site_id, (current_device()).id);
  end loop;

  return jsonb_build_object('job_id', jid, 'job_no', nos[1], 'job_nos', to_jsonb(nos), 'jobs', cardinality(nos), 'box_no', b.box_no,
    'pieces', moved, 'moved_count', moved, 'skipped_count', skipped);
end $$;

notify pgrst, 'reload schema';
