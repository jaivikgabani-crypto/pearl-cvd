-- Rollback of 0215: the four functions as 0214 left them. The three columns are dropped only while box_sends is EMPTY;
-- once a send is recorded they are kept (the record stays readable). Jobs already made are ordinary laser / polish jobs.
begin;
create or replace function public.box_send_plan(p_box uuid, p_dest text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare x record; why text; st text; list jsonb := '[]'::jsonb; stop jsonb := '[]'::jsonb; run text[] := '{}'; ids uuid[] := '{}'; away int := 0;
        choc_ct numeric := 0; missing boolean := false; c record; ct numeric; about boolean := false; bid uuid; bno text; n_c int := 0; n_b int := 0; n_s int := 0;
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
    if x.status in ('at_laser', 'at_polish') or (x.t <> 'chocolate' and piece_at_work(x.id)) then continue; end if;
    if x.status = 'in_batch' and hold_tag(x.id) is null then away := away + 1; continue; end if;
    -- the run it came from: growing right now = the person is warned
    if x.t = 'chocolate' then select y.batch_id into bid from cycles y where y.id = x.cyc;
    else select bc.batch_id into bid from batch_cells bc where (bc.block_id = x.id or bc.seed_id = x.id) and bc.deleted_at is null order by bc.created_at desc limit 1; end if;
    if bid is not null and exists (select 1 from cycles y where y.batch_id = bid and y.status = 'running' and y.deleted_at is null) then
      select batch_no into bno from batches where id = bid;
      if not bno = any(run) then run := run || bno; end if;
    end if;
    st := case when x.t = 'chocolate' then null else box_piece_state(x.id) end;
    why := case
      when x.t <> 'chocolate' and hold_pending(x.id) then 'waiting for the hold check'
      when x.status = 'in_batch' then 'held: release it first'
      when x.t <> 'chocolate' and trial_reject(x.id) then 'came out of a trial run, so it is REJECT'
      when st = 'reject' then 'rejected'
      when p_dest = 'polish' and x.t = 'chocolate' then 'a whole chocolate: separate it at the laser first'
      when p_dest = 'polish' and st in ('needs_laser', 'rough', 'held') then box_state_words(st)
      when x.status <> 'available' and not (x.t = 'block' and x.status = 'finished') then 'is ' || replace(x.status, '_', ' ')
      when exists (select 1 from polish_job_pieces pp join polish_jobs j on j.id = pp.job_id where pp.piece_id = x.id and not pp.held and j.acid_status = 'pending' and j.deleted_at is null)
        then 'polished, not boiled in acid yet'
    end;
    list := list || jsonb_build_object('type', x.t, 'id', x.id, 'no', x.no, 'height', x.height);
    if why is not null then stop := stop || jsonb_build_object('no', x.no, 'why', why); end if;
    if x.t = 'chocolate' then n_c := n_c + 1; if coalesce(x.w, 0) > 0 then choc_ct := choc_ct + x.w; else missing := true; end if;
    else ids := ids || x.id; if x.t = 'block' then n_b := n_b + 1; else n_s := n_s + 1; end if; end if;
  end loop;
  ct := choc_ct;
  if cardinality(ids) > 0 then
    select * into c from pieces_ct(ids);
    ct := ct + coalesce(c.ct, 0); missing := missing or c.missing > 0 or c.ct is null; about := coalesce(c.about, false);
  end if;
  return jsonb_build_object('pieces', list, 'count', jsonb_array_length(list), 'chocolates', n_c, 'blocks', n_b, 'seeds', n_s,
    'ct', case when jsonb_array_length(list) > 0 and not missing then round(ct, 4) end, 'about', about, 'blockers', stop, 'running', to_jsonb(run), 'on_batch', away);
end $$;

create or replace function public.box_send_history(p_box uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(current_person_role()::text, '') not in ('admin', 'supervisor') then raise exception 'NOT_ALLOWED (boxes: admin or shift incharge)'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'dest', s.dest, 'job_no', s.job_no, 'sent_at', s.sent_at, 'pcs', s.pcs, 'ct', s.ct, 'box_no', s.box_no,
      'by', (select name from people where id = s.sent_by), 'to', (select name from people where id = s.to_person),
      'status', coalesce((select j.status::text from laser_jobs j where j.id = s.id and j.deleted_at is null), (select j.status::text from polish_jobs j where j.id = s.id and j.deleted_at is null), 'cancelled'),
      'pieces', s.pieces) order by s.sent_at desc)
    from (select * from box_sends y where y.box_id = p_box and y.site_id in (select visible_site_ids()) order by y.sent_at desc limit 50) s), '[]'::jsonb);
end $$;

create or replace function public.box_send_boxes(p_batch uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(current_person_role()::text, '') not in ('admin', 'supervisor') then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'box_no', v.box_no, 'name', v.name, 'role', v.box_role, 'pcs', q.n) order by length(v.box_no), v.box_no)
    from (select coalesce(h.in_box_id, h.id) vault, count(*) n from (
            select k.box_id from batch_cells c join blocks k on k.id = c.block_id where c.batch_id = p_batch and c.deleted_at is null and k.deleted_at is null and k.status in ('available', 'finished')
            union all select s.box_id from batch_cells c join seeds s on s.id = c.seed_id where c.batch_id = p_batch and c.deleted_at is null and c.block_id is null and s.deleted_at is null and s.status = 'available'
            union all select o.box_id from cycles y join chocolates o on o.id = y.output_chocolate_id where y.batch_id = p_batch and o.deleted_at is null and o.status = 'available'
          ) p join storage_boxes h on h.id = p.box_id group by 1) q
    join storage_boxes v on v.id = q.vault and v.purpose <> 'packet' and v.active and v.site_id in (select visible_site_ids())), '[]'::jsonb);
end $$;

create or replace function public.box_send(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare jid uuid := nullif(p->>'job_id', '')::uuid; dest text := p->>'dest'; kind text; need text; b storage_boxes; plan jsonb; old box_sends; last box_sends;
        r jsonb; q jsonb; jno text; side text := coalesce(nullif(p->>'side', ''), 'growth'); who uuid := nullif(p->>'to_person', '')::uuid;
begin
  if dest is null or dest not in ('laser', 'polish') then raise exception 'BAD_DESTINATION'; end if;
  kind := dest || '.issue'; need := sync_required_permission(kind);
  perform station_guard(kind, '{}'::jsonb);
  if not can(need) then raise exception 'NOT_ALLOWED: % cannot "%"', (select name from people where id = current_person_id()), (select label from permissions where code = need); end if;
  if jid is null then raise exception 'BAD_JOB_ID'; end if;
  -- one send of a box at a time: the second waits here, then finds the box empty
  select * into b from storage_boxes where id = nullif(p->>'box_id', '')::uuid and purpose <> 'packet' and active and site_id in (select visible_site_ids()) for update;
  if b.id is null then raise exception 'UNKNOWN_BOX'; end if;
  select * into old from box_sends where id = jid;
  if old.id is not null then return jsonb_build_object('job_id', old.id, 'job_no', old.job_no, 'box_no', old.box_no, 'already', true); end if;
  if who is null then raise exception 'ISSUE_TO_REQUIRED'; end if;

  plan := box_send_plan(b.id, dest);
  if (plan->>'count')::int = 0 then
    select * into last from box_sends s where s.box_id = b.id and exists (select 1 from jsonb_array_elements(s.pieces) e
        where piece_at_work((e->>'id')::uuid) or exists (select 1 from chocolates h where h.id = (e->>'id')::uuid and h.status in ('at_laser', 'at_polish')))
      order by s.sent_at desc limit 1;
    if last.id is not null then
      raise exception 'BOX_ALREADY_SENT (% was already sent to % as % by % on %: nothing was sent again)', b.box_no, initcap(last.dest), last.job_no,
        (select name from people where id = last.sent_by), to_char(last.sent_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI');
    end if;
    raise exception 'BOX_EMPTY (there is nothing in % to send)', b.box_no;
  end if;
  if jsonb_array_length(plan->'blockers') > 0 then
    raise exception 'BOX_BLOCKED (the whole box cannot go: %)', (select string_agg((e->>'no') || ' ' || (e->>'why'), '; ') from (select e from jsonb_array_elements(plan->'blockers') e limit 4) z)
      || case when jsonb_array_length(plan->'blockers') > 4 then '; and ' || (jsonb_array_length(plan->'blockers') - 4) || ' more' else '' end;
  end if;
  -- exactly what the person saw on the confirm sheet
  if p ? 'expect' and (select coalesce(array_agg(e order by e), '{}') from jsonb_array_elements_text(p->'expect') e)
     is distinct from (select coalesce(array_agg(e->>'id' order by e->>'id'), '{}') from jsonb_array_elements(plan->'pieces') e) then
    raise exception 'BOX_CHANGED (% changed since you opened this: check the list and send again)', b.box_no;
  end if;
  if jsonb_array_length(plan->'running') > 0 and not coalesce((p->>'confirm_running')::boolean, false) then
    raise exception 'CYCLE_RUNNING (the run of some pieces is growing now: %. Confirm to send anyway)', (select string_agg(e, ', ') from jsonb_array_elements_text(plan->'running') e);
  end if;

  q := jsonb_build_object('job_id', jid, 'total_ct', p->'total_ct', 'notes', concat_ws(' · ', 'Whole box ' || b.box_no, nullif(trim(p->>'notes'), '')));
  if dest = 'laser' then
    q := q || jsonb_strip_nulls(jsonb_build_object('operation', 'facing', 'person_id', who, 'processes', p->'processes', 'target_um', p->'target_um', 'slices_per', p->'slices_per', 'taken_by', p->>'taken_by'))
      || case when p ? 'sr_target_um' then jsonb_build_object('sr_target_um', p->'sr_target_um') else '{}'::jsonb end
      || jsonb_build_object('pieces', (select jsonb_agg(jsonb_build_object('piece_type', e->>'type', 'piece_id', e->>'id', 'piece_no', e->>'no', 'input_id', gen_random_uuid())) from jsonb_array_elements(plan->'pieces') e));
  else
    q := q || jsonb_build_object('batch_id', null, 'side', side, 'issued_to', who,
      'pieces', (select jsonb_agg(jsonb_build_object('piece_type', e->>'type', 'piece_id', e->>'id',
                   'side', case when e->>'type' = 'seed' and side = 'growth' then 'both' else side end)) from jsonb_array_elements(plan->'pieces') e));
  end if;

  perform box_context(kind, q);   -- the box ledger says "Issued to laser / polish"
  r := sync_apply(kind, q, p_at);
  perform box_after(kind, q);
  perform trial_guard(kind, q);
  jno := r->>'job_no';

  insert into box_sends(id, box_id, box_no, dest, job_no, to_person, sent_by, sent_at, pcs, ct, pieces, confirmed_running, site_id, device_id)
  values (jid, b.id, b.box_no, dest, jno, who, current_person_id(), p_at, (plan->>'count')::int, coalesce(nullif(p->>'total_ct', '')::numeric, (plan->>'ct')::numeric),
          (select jsonb_agg(e - 'height') from jsonb_array_elements(plan->'pieces') e), jsonb_array_length(plan->'running') > 0, b.site_id, (current_device()).id);
  return r || jsonb_build_object('box_no', b.box_no, 'pieces', (plan->>'count')::int);
end $$;

do $$ begin
  if not exists (select 1 from public.box_sends) then
    alter table public.box_sends drop column if exists group_id, drop column if exists batch_id, drop column if exists skipped;
  end if;
end $$;
delete from public._migrations where name = '0215_box_send_in_batch.sql';
notify pgrst, 'reload schema';
commit;
