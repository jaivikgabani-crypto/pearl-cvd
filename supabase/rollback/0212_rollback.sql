-- Rollback of 0212: the five functions as 0211 left them.
CREATE OR REPLACE FUNCTION public.floor_cycle_end_core(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c cycles; st machine_state; b batches; v_end timestamptz := (p->>'end_at')::timestamptz; h jsonb;
        hours numeric; abh numeric; ag numeric; mx numeric; mn numeric; net numeric; mss numeric; went numeric; ch jsonb := p->'chocolate';
        choc_id uuid := gen_random_uuid(); cno bigint; final boolean := coalesce((p->>'is_final')::boolean, false);
        warn text[] := '{}'; pieces boolean := p->>'result' = 'pieces'; pw numeric := jnum(p,'pieces_weight');
begin
  select * into c from cycles where id = (p->>'cycle_id')::uuid for update;
  if c.id is null then raise exception 'CYCLE_NOT_FOUND'; end if;
  if c.status = 'completed' then return jsonb_build_object('cycle_id', c.id, 'already', true); end if;
  st := floor_machine(c.machine_id);
  if st.state <> 'operational' or st.cycle_id <> c.id then raise exception 'CYCLE_NOT_RUNNING_ON_MACHINE'; end if;
  if v_end <= c.start_at then raise exception 'END_BEFORE_START'; end if;
  if v_end > p_at + interval '5 minutes' then raise exception 'END_TIME_IN_THE_FUTURE'; end if;
  if nullif(p->>'reason_id','') is null then raise exception 'END_REASON_REQUIRED'; end if;
  if jsonb_array_length(coalesce(p->'photos','[]'::jsonb)) = 0 then raise exception 'RESULT_PHOTO_REQUIRED'; end if;
  if not pieces and (ch is null or jnum(ch,'weight') is null) then raise exception 'CHOCOLATE_WEIGHT_REQUIRED'; end if;
  select * into b from batches where id = c.batch_id;

  for h in select value from jsonb_array_elements(coalesce(p->'heights','[]'::jsonb)) loop
    update cycle_cell_heights cch set final_height = jnum(h,'final'), final_weight = coalesce(jnum(h,'weight'), cch.final_weight)
      from batch_cells bc where bc.id = cch.cell_id and cch.cycle_id = c.id and bc.cell_no = (h->>'cell_no')::int;
  end loop;
  select array_agg('cell ' || bc.cell_no) into warn from cycle_cell_heights cch join batch_cells bc on bc.id = cch.cell_id
   where cch.cycle_id = c.id and cch.final_height > 0 and cch.final_height < cch.start_height;

  -- metrics (same formulas as Kodllin; see src/lib/formulas.ts)
  hours := round((extract(epoch from v_end - c.start_at) / 3600)::numeric, 2);
  -- start and final averaged over the SAME pieces (owner 11-12-2026: growth rate must be exact); a piece with no final height is left out of both
  select avg(start_height) filter (where final_height > 0), avg(final_height) filter (where final_height > 0), max(final_height) filter (where final_height > 0),
         min(final_height) filter (where final_height > 0)
    into abh, ag, mx, mn from cycle_cell_heights where cycle_id = c.id;
  if abh is null then select avg(start_height) into abh from cycle_cell_heights where cycle_id = c.id; end if;
  net := coalesce(ag, 0) - coalesce(abh, 0);
  select max(start_width) into mss from batch_cells where batch_id = b.id;
  -- pieces that came out separate last cycle go in as they are: their weight is the last cycle's piece weight, else the loading weight
  -- the last cycle's weight less what the laser took off the pieces since (was the last cycle's weight: 1.80 ct in, 1.53 ct after facing)
  went := coalesce(c.weight_entering, /* 0160: entered at the start */ case when c.input_type = 'batch' then batch_weight_now(b.id)
               else (select coalesce(current_weight, weight) from chocolates where id = c.input_chocolate_id) end);

  if pieces then
    -- not joined (short cycle): no chocolate; each piece keeps its own number and goes on as a separate piece
    choc_id := null;
    pw := coalesce(pw, (select sum(final_weight) from cycle_cell_heights where cycle_id = c.id having count(*) = count(final_weight)));
    -- weight out is needed for weight grown and laser loss (owner 11-12-2026)
    if pw is null or pw <= 0 then raise exception 'PIECES_WEIGHT_REQUIRED (weigh all pieces together)'; end if;
  else
  cno := next_number('chocolate_no');
  insert into chocolates(id, chocolate_no, barcode, site_id, batch_id, origin_cycle_id, weight, current_weight, length, width, height,
                         color_id, stress_id, total_pieces, status)
  values (choc_id, 'CH_' || cno, '5' || lpad(next_number('barcode_chocolate')::text, 9, '0'), c.site_id, b.id, c.id,
          jnum(ch,'weight'), jnum(ch,'weight'), jnum(ch,'length'), jnum(ch,'width'), jnum(ch,'height'),
          nullif(ch->>'color_id','')::uuid, nullif(ch->>'stress_id','')::uuid, b.total_pieces, 'available');
  end if;
  if c.input_chocolate_id is not null then update chocolates set status = 'consumed' where id = c.input_chocolate_id; end if;

  update cycles set end_at = v_end, end_entered_at = p_at, end_reason_id = (p->>'reason_id')::uuid, end_remark = nullif(p->>'remark',''),
         ended_by = current_person_id(), output_chocolate_id = choc_id, is_final = final, status = 'completed',
         output_type = case when pieces then 'pieces' else 'chocolate' end, output_weight = case when pieces then pw else jnum(ch,'weight') end,
         run_hours = hours, avg_batch_height = round(abh, 2), avg_growth = round(ag, 2), net_height = round(net, 2),
         avg_growth_rate = case when hours > 0 then round(net * 1000 / hours, 2) end,
         max_growth_rate = case when hours > 0 then round((mx - abh) * 1000 / hours, 2) end,
         min_growth_rate = case when hours > 0 then round((mn - abh) * 1000 / hours, 2) end,
         max_seed_size = round(mss, 2), mkb_pct = case when mss > 0 then round(net * 100 / mss, 2) end,
         weight_entering = went, net_weight = case when pieces then pw - coalesce(went, 0) else jnum(ch,'weight') - coalesce(went, 0) end
   where id = c.id;
  perform floor_add_photos(p->'photos', c.site_id, 'cycle', c.id, 'result');
  -- blocks that grew this cycle (chocolate or separate): their height is the final height and an old weight no longer holds
  -- (finished pieces kept their weight from two cycles before). Seeds become blocks with the final values (cycle_pieces_to_blocks).
  perform set_config('app.importing', 'on', true);
  update blocks k set height = coalesce(fh.final_height, k.height), weight = fh.final_weight
    from batch_cells xc join cycle_cell_heights fh on fh.cell_id = xc.id and fh.cycle_id = c.id
   where xc.batch_id = b.id and xc.held_at_cycle is null and k.id = xc.block_id;
  perform set_config('app.importing', 'off', true);

  if final then
    update batches set status = 'completed' where id = b.id;
    update molies set status = 'available' where id in (select moly_id from batch_molies where batch_id = b.id);
    if pieces then
      -- final cycle with separate pieces: the pieces themselves are the result; back to stock with their grown height
      update seeds s set status = 'available', grow_count = grow_count + 1, height = coalesce(h.final_height, s.height), weight = h.final_weight
        from batch_cells bc left join cycle_cell_heights h on h.cell_id = bc.id and h.cycle_id = c.id
       where bc.batch_id = b.id and bc.held_at_cycle is null and s.id = bc.seed_id;
      update blocks k set status = 'available', grow_count = grow_count + 1, height = coalesce(h.final_height, k.height), weight = h.final_weight
        from batch_cells bc left join cycle_cell_heights h on h.cell_id = bc.id and h.cycle_id = c.id
       where bc.batch_id = b.id and bc.held_at_cycle is null and k.id = bc.block_id;
    else
    update seeds set status = 'consumed', grow_count = grow_count + 1 where id in (select seed_id from batch_cells where batch_id = b.id);
    update blocks set status = 'consumed', grow_count = grow_count + 1 where id in (select block_id from batch_cells where batch_id = b.id);
    end if;
    perform floor_set_state(c.machine_id, 'prep_needed', v_end, null, null, null);
  else
    perform floor_set_state(c.machine_id, 'prep_needed', v_end, b.id, null, null);
  end if;
  return jsonb_build_object('cycle_id', c.id, 'result', case when pieces then 'pieces' else 'chocolate' end, 'chocolate_no', case when cno is not null then 'CH_' || cno end, 'avg_growth_rate',
                            (select avg_growth_rate from cycles where id = c.id), 'warnings', to_jsonb(coalesce(warn, '{}')));
end $function$

;
CREATE OR REPLACE FUNCTION public.laser_loss_report_core(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('job_no', j.job_no, 'operation', j.operation, 'status', j.status, 'issued_at', j.issued_at, 'received_at', j.received_at,
              'machines', laser_job_machine_codes(j.id), 'to', coalesce((select name from people where id = laser_job_operator(j.id)), (select name from parties where id = j.issued_to_party)),
              'outside', j.issued_to_party is not null, 'pieces', (select count(*) from laser_job_inputs where job_id = j.id and status <> 'cancelled'),
              'in', j.input_weight, 'out', j.output_weight, 'loss', j.loss_weight, 'loss_pct', j.loss_pct, 'charge', j.charge, 'challan_no', j.challan_no,
              'names', laser_job_names(j.id)) order by j.issued_at desc)
            from laser_jobs j where j.site_id = any(array(select visible_site_ids())) and j.issued_at::date between p_from and p_to and j.status <> 'cancelled'), '[]'::jsonb),
    'by_group', coalesce((select jsonb_agg(g) from (
        select jsonb_build_object('operation', j.operation, 'to', coalesce(pp.name, pa.name), 'piece_type', i.piece_type,
               'pieces', count(*), 'in', round(sum(i.issue_weight), 3),
               'out', round(sum((select coalesce(sum(o.weight), 0) from laser_job_outputs o where o.input_id = i.id)), 3)) g
        from laser_jobs j join laser_job_inputs i on i.job_id = j.id and i.status = 'received'
        left join people pp on pp.id = laser_job_operator(j.id) left join parties pa on pa.id = j.issued_to_party
        where j.site_id = any(array(select visible_site_ids())) and j.issued_at::date between p_from and p_to
        group by j.operation, coalesce(pp.name, pa.name), i.piece_type) q), '[]'::jsonb))
$function$

;
CREATE OR REPLACE FUNCTION public.cylinder_receive(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r cylinder_refills;
begin
  select * into r from cylinder_refills where id = (p->>'refill_id')::uuid for update;
  if r.id is null or r.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_REFILL'; end if;
  if r.status = 'back' then return jsonb_build_object('refill_no', r.refill_no, 'already', true); end if;
  update cylinder_refill_lines set back_qty = coalesce((p->'back'->>id::text)::int, qty) where refill_id = r.id;
  update cylinder_refills set status = 'back', received_at = p_at, received_by = current_person_id(), received_notes = nullif(trim(p->>'notes'), '') where id = r.id;
  return jsonb_build_object('refill_no', r.refill_no);
end $function$

;
CREATE OR REPLACE FUNCTION public.utility_add(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare f utility_forms; u utility_units; site uuid := (current_device()).site_id; rid uuid := (p->>'reading_id')::uuid;
        at timestamptz := coalesce((p->>'taken_at')::timestamptz, p_at); fld jsonb; v jsonb := '{}'::jsonb; x text; h int;
begin
  select * into f from utility_forms where id = (p->>'form_id')::uuid and active;
  if f.id is null then raise exception 'UNKNOWN_UTILITY_FORM'; end if;
  if f.unit_label is not null then
    select * into u from utility_units where id = (p->>'unit_id')::uuid and form_id = f.id and site_id = site;
    if u.id is null then raise exception 'CHOOSE_%', upper(f.unit_label); end if;
  end if;
  -- keep only the form's fields; numbers must be numbers
  for fld in select value from jsonb_array_elements(f.fields) loop
    x := nullif(trim(p->'vals'->>(fld->>'key')), '');
    if x is null then continue; end if;
    if fld->>'type' = 'number' and x !~ '^-?\d+(\.\d+)?$' then raise exception 'NOT_A_NUMBER: % = %', fld->>'label', x; end if;
    v := v || jsonb_build_object(fld->>'key', case when fld->>'type' = 'number' then to_jsonb(x::numeric) else to_jsonb(x) end);
  end loop;
  if v = '{}'::jsonb then raise exception 'NOTHING_ENTERED'; end if;
  h := extract(hour from at at time zone 'Asia/Kolkata');
  insert into utility_readings(id, form_id, unit_id, site_id, taken_at, shift, vals, remark, person_id)
  values (rid, f.id, u.id, site, at, case when h >= 9 and h < 21 then 'Day' else 'Night' end, v, nullif(trim(p->>'remark'), ''), current_person_id())
  on conflict (id) do nothing;
  perform floor_add_photos(p->'photos', site, 'utility_reading', rid, 'utility');
  return jsonb_build_object('reading_id', rid, 'form', f.code);
end $function$

;
CREATE OR REPLACE FUNCTION public.station_efficiency(p_station text, p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare since timestamptz := now() - make_interval(days => greatest(1, least(p_days, 365))); alert numeric := coalesce((select (value #>> '{}')::numeric from settings where key = 'laser_pending_alert_hours'), 24);
  roster jsonb := (select value from settings where key = 'station_roster');
begin
  if not coalesce((select is_owner or role = 'admin' from people where id = current_person_id()), false) then raise exception 'NOT_ALLOWED (owner view)'; end if;
  if p_station = 'laser' then
    return jsonb_build_object('station', 'laser', 'days', p_days, 'alert_hours', alert, 'roster', coalesce(roster->'laser', '[]'::jsonb),
      'machines', coalesce((select jsonb_agg(jsonb_build_object('code', m.code, 'name', m.name, 'busy', exists (select 1 from laser_job_machines x join laser_jobs j on j.id = x.job_id where x.machine_id = m.id and x.removed_at is null and x.deleted_at is null and j.deleted_at is null
          and j.status in ('issued', 'partly_received'))) order by m.sort_order, m.code) from laser_machines m where m.active), '[]'::jsonb),
      'rows', coalesce((select jsonb_agg(x order by x->>'operator', x->>'process') from (
      select jsonb_build_object('operator', coalesce(pe.name, pa.name, '?'), 'outside', j.issued_to_party is not null, 'process', coalesce(array_to_string(j.processes, ' + '), j.operation),
        'jobs', count(*), 'done', count(*) filter (where j.status = 'received'),
        'pending', count(*) filter (where j.status in ('issued', 'partly_received')),
        'turnaround_h', round(avg(t.ta_h) filter (where t.ta_h is not null)::numeric, 1),
        'ta_sum_h', round(coalesce(sum(t.ta_h), 0)::numeric, 2), 'ta_n', count(t.ta_h),
        'loss_pct', round(sum(t.loss) * 100 / nullif(sum(t.base), 0), 2), 'loss_ct', round(coalesce(sum(t.loss), 0), 4), 'base_ct', round(coalesce(sum(t.base), 0), 4),
        'height_loss_mm', (select round(avg(jnum(h, 'pre') - jnum(h, 'post')), 3) from laser_outputs o, jsonb_array_elements(o.heights) h where o.job_id = any(array_agg(j.id)) and jnum(h, 'pre') is not null and jnum(h, 'post') is not null),
        'hold_reject_pct', (select round(sum(o.piece_count) filter (where o.dest in ('hold', 'reject')) * 100.0 / nullif(sum(o.piece_count), 0), 1) from laser_outputs o where o.job_id = any(array_agg(j.id))),
        'overdue', count(*) filter (where j.status in ('issued', 'partly_received') and j.issued_at < now() - make_interval(hours => alert::int)),
        'overdue_48', count(*) filter (where j.status in ('issued', 'partly_received') and j.issued_at < now() - interval '48 hours'),
        'wip_ct', round(coalesce(sum(j.input_weight) filter (where j.status in ('issued', 'partly_received')), 0), 3),
        'wip_age_h', round(avg(extract(epoch from (now() - handover_start(j.id, j.issued_at))) / 3600) filter (where j.status in ('issued', 'partly_received'))::numeric, 1)) x
      from laser_jobs j left join people pe on pe.id = laser_job_operator(j.id) left join parties pa on pa.id = j.issued_to_party
      cross join lateral (select
          case when j.status = 'received' and j.received_at >= handover_start(j.id, j.issued_at) then extract(epoch from (j.received_at - handover_start(j.id, j.issued_at))) / 3600 end ta_h,
          case when j.status = 'received' and j.input_weight > 0 and j.output_weight is not null then j.input_weight - j.output_weight end loss,
          case when j.status = 'received' and j.input_weight > 0 and j.output_weight is not null then j.input_weight end base) t
      where j.deleted_at is null and j.status <> 'cancelled' and (j.issued_at >= since or j.status in ('issued', 'partly_received'))
        and not coalesce((select is_trial from batches where id = j.batch_id), false) and not coalesce(pe.is_owner, false)
      group by coalesce(pe.name, pa.name, '?'), j.issued_to_party is not null, coalesce(array_to_string(j.processes, ' + '), j.operation)) s(x)), '[]'::jsonb));
  elsif p_station = 'polish' then
    return jsonb_build_object('station', 'polish', 'days', p_days, 'alert_hours', 24, 'roster', coalesce(roster->'polish', '[]'::jsonb),
      'machines', coalesce((select jsonb_agg(jsonb_build_object('code', g.code, 'name', g.name, 'busy', exists (select 1 from polish_jobs j where j.ghanti_id = g.id and j.deleted_at is null
          and j.status = 'issued')) order by g.sort_order, g.code) from polish_ghantis g where g.active), '[]'::jsonb),
      'rows', coalesce((select jsonb_agg(x order by x->>'operator', x->>'process') from (
      select jsonb_build_object('operator', coalesce(pe.name, '?'), 'process', coalesce(g.code || ' ' || g.name, polish_side_label(j.side)),
        'jobs', count(distinct j.id), 'done', count(distinct j.id) filter (where j.status = 'received'),
        'pending', count(distinct j.id) filter (where j.status = 'issued'),
        'turnaround_h', round(avg(t.ta_h) filter (where t.first and t.ta_h is not null)::numeric, 1),
        'ta_sum_h', round(coalesce(sum(t.ta_h) filter (where t.first), 0)::numeric, 2), 'ta_n', count(*) filter (where t.first and t.ta_h is not null),
        'loss_pct', null,
        'height_loss_mm', round(avg(t.hl) filter (where t.hl is not null), 3), 'h_sum', round(coalesce(sum(t.hl), 0), 4), 'h_n', count(t.hl),
        'hold_reject_pct', round(count(*) filter (where pp.held) * 100.0 / nullif(count(pp.id), 0), 1),
        'overdue', count(distinct j.id) filter (where j.status = 'issued' and j.issued_at < now() - interval '24 hours'),
        'overdue_48', count(distinct j.id) filter (where j.status = 'issued' and j.issued_at < now() - interval '48 hours'),
        'wip_ct', null, 'wip_pcs', count(pp.id) filter (where j.status = 'issued'),
        'wip_age_h', round((avg(extract(epoch from (now() - handover_start(j.id, j.issued_at))) / 3600) filter (where j.status = 'issued'))::numeric, 1),
        'acid_pending', count(distinct j.id) filter (where j.acid_status = 'pending')) x
      from polish_jobs j left join polish_job_pieces pp on pp.job_id = j.id left join people pe on pe.id = j.issued_to left join polish_ghantis g on g.id = j.ghanti_id
      cross join lateral (select
          case when j.status = 'received' and j.received_at >= handover_start(j.id, j.issued_at) then extract(epoch from (j.received_at - handover_start(j.id, j.issued_at))) / 3600 end ta_h,
          -- one turnaround per job in the sums (a job has many pieces)
          pp.id is null or pp.id = (select min(x.id::text)::uuid from polish_job_pieces x where x.job_id = j.id) first,
          case when not coalesce(pp.held, false) and coalesce(pp.pre_polish_h, pp.height_before) is not null and pp.height_after is not null
            then coalesce(pp.pre_polish_h, pp.height_before) - pp.height_after end hl) t
      where j.deleted_at is null and j.status <> 'cancelled' and (j.issued_at >= since or j.status = 'issued')
        and not coalesce((select is_trial from batches where id = j.batch_id), false) and not coalesce(pe.is_owner, false)
      group by coalesce(pe.name, '?'), coalesce(g.code || ' ' || g.name, polish_side_label(j.side))) s(x)), '[]'::jsonb));
  end if;
  raise exception 'UNKNOWN_STATION';
end $function$

;
