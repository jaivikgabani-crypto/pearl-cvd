-- Weight and height tracking through cycles, laser and polish (test walk 11-12-2026, issue #29):
-- * batch_weight_now(): a batch's weight after laser work; the next cycle's weight in, the machine card and the start form use it
--   (cycle 2 of a separate-pieces batch took 1.80 ct in although the laser had brought the pieces to 1.53 ct).
-- * a piece that grew in a cycle loses its old weight unless a new one is given (finished pieces kept their weight from 2 cycles before).
-- * blocks in a batch get their final height at every cycle end; polished batch pieces get the polished height.
-- * result sheet: weight in of a later separate-pieces cycle is the stored weight in, weight out falls back to the cycle's weight.
-- * laser list: each cell of a chocolate carries its final height, so separating a final chocolate shows the start heights (were 0.00).

-- What a batch weighs now (owner 11-12-2026, weight tracking): before its first cycle, the loaded pieces; after a cycle that came out
-- as a chocolate, that chocolate's weight now; after a separate-pieces cycle, that cycle's weight less what the laser took off its
-- pieces since (laser jobs of this batch's loose pieces). Polish does not weigh, so it does not change it.
create or replace function public.batch_weight_now(p_batch uuid)
 returns numeric language plpgsql stable security definer set search_path to 'public'
as $function$
declare lc cycles; w numeric;
begin
  select * into lc from cycles where batch_id = p_batch and status = 'completed' and deleted_at is null order by cycle_no desc limit 1;
  if lc.id is not null and lc.output_chocolate_id is not null and lc.output_type = 'chocolate' then
    w := (select coalesce(current_weight, weight) from chocolates where id = lc.output_chocolate_id);
  end if;
  if w is null and lc.id is not null and lc.output_weight is not null then
    w := lc.output_weight - coalesce((select sum(loss_weight) from laser_jobs j where j.batch_id = p_batch and j.status in ('received', 'partly_received')
                                         and j.issued_at >= lc.end_at and j.deleted_at is null), 0);
  end if;
  return coalesce(w, (select sum(start_weight) from batch_cells where batch_id = p_batch and held_at_cycle is null));
end $function$;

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
  select avg(start_height), avg(final_height) filter (where final_height > 0), max(final_height) filter (where final_height > 0),
         min(final_height) filter (where final_height > 0)
    into abh, ag, mx, mn from cycle_cell_heights where cycle_id = c.id;
  net := coalesce(ag, 0) - coalesce(abh, 0);
  select max(start_width) into mss from batch_cells where batch_id = b.id;
  -- pieces that came out separate last cycle go in as they are: their weight is the last cycle's piece weight, else the loading weight
  -- the last cycle's weight less what the laser took off the pieces since (was the last cycle's weight: 1.80 ct in, 1.53 ct after facing)
  went := case when c.input_type = 'batch' then batch_weight_now(b.id)
               else (select coalesce(current_weight, weight) from chocolates where id = c.input_chocolate_id) end;

  if pieces then
    -- not joined (short cycle): no chocolate; each piece keeps its own number and goes on as a separate piece
    choc_id := null;
    pw := coalesce(pw, (select sum(final_weight) from cycle_cell_heights where cycle_id = c.id having count(*) = count(final_weight)));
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
end $function$;

CREATE OR REPLACE FUNCTION public.floor_snapshot()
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
        'checklist_complete', (select r.status = 'completed' from checklist_runs r where r.id = s.checklist_run_id),
        'batch', floor_batch_json(s.batch_id),
        'cycle', (select jsonb_build_object('id', c.id, 'cycle_no', c.cycle_no, 'run_no', coalesce(c.run_no, c.kodllin_job_no), 'start_at', c.start_at, 'input_type', c.input_type,
                     'start_heights', (select jsonb_object_agg(bc.cell_no::text, ch.start_height) from cycle_cell_heights ch
                                        join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = c.id),
                     'weight_entering', case when c.input_type = 'batch' then /* rule of batch_weight_now() */ coalesce((select case when lc.output_type = 'chocolate' and lc.output_chocolate_id is not null then (select coalesce(current_weight, weight) from chocolates where id = lc.output_chocolate_id)
                  when lc.output_weight is not null then lc.output_weight - coalesce((select sum(lj.loss_weight) from laser_jobs lj where lj.batch_id = c.batch_id and lj.status in ('received', 'partly_received')
                                                                                      and lj.issued_at >= lc.end_at and lj.deleted_at is null), 0) end
                from cycles lc where lc.batch_id = c.batch_id and lc.status = 'completed' and lc.deleted_at is null order by lc.cycle_no desc limit 1),
               (select sum(start_weight) from batch_cells where batch_id = c.batch_id and held_at_cycle is null))
                                             else (select coalesce(current_weight, weight) from chocolates where id = c.input_chocolate_id) end)
                  from cycles c where c.id = s.cycle_id),
        'runs_this_month', (select count(*) from cycles c where c.machine_id = m.id
                              and date_trunc('month', c.start_at at time zone 'Asia/Kolkata') = date_trunc('month', now() at time zone 'Asia/Kolkata'))
                         + (select count(*) from batches b where b.ident_machine_id = m.id and b.deleted_at is null and b.status <> 'cancelled'
                              and not exists (select 1 from cycles c where c.batch_id = b.id and c.deleted_at is null)
                              and date_trunc('month', b.created_at at time zone 'Asia/Kolkata') = date_trunc('month', now() at time zone 'Asia/Kolkata')),
        'last_reading', (select to_jsonb(r) - 'created_by' - 'updated_by' - 'device_id' - 'kodllin_id' - 'deleted_at'
                         from readings r where r.machine_id = m.id order by r.taken_at desc limit 1)
      ) order by m.sort_order, m.code)
      from machines m join machine_state s on s.machine_id = m.id left join areas a on a.id = m.area_id
      where m.deleted_at is null and m.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    -- batches not growing right now: new ones (never started) and ones waiting for their next cycle
    'batches', coalesce((select jsonb_agg(floor_batch_json(b.id) || jsonb_build_object('held_by', (select mm.code from machine_state ms join machines mm on mm.id = ms.machine_id where ms.batch_id = b.id limit 1))
                  order by b.loaded_at desc)
                from batches b where b.status in ('loaded','growing') and b.deleted_at is null and b.site_id = any(array(select visible_site_ids()))
                  and not exists (select 1 from cycles c where c.batch_id = b.id and c.status = 'running')
                  -- hide old IMPORTED (Kodllin) batches never closed: app batches always show, however long they wait between cycles (PE17 waited 32 and 44 days)
                  and (b.kodllin_id is null or b.machine_id is null or coalesce((select max(c.end_at) from cycles c where c.batch_id = b.id and c.deleted_at is null), b.loaded_at) > now() - interval '30 days')
                  -- a chocolate cut into blocks (used up) ends the batch; a chocolate SEPARATED into its pieces (output = pieces) does not
                  and not exists (select 1 from cycles c join chocolates ch on ch.id = c.output_chocolate_id
                                  where c.batch_id = b.id and c.status = 'completed' and c.output_type = 'chocolate' and ch.status = 'consumed'
                                    and c.cycle_no = (select max(c2.cycle_no) from cycles c2 where c2.batch_id = b.id and c2.status = 'completed'))), '[]'::jsonb),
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
                  'thickness', t.thickness, 'button', t.button_details, 'code', t.code) order by mo.moly_no)
                from molies mo left join moly_types t on t.id = mo.moly_type_id
                where mo.status = 'available' and mo.site_id = any(array(select visible_site_ids()))), '[]'::jsonb)
  )
$function$;

CREATE OR REPLACE FUNCTION public.floor_batch_json(p_batch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return (
select jsonb_build_object('id', b.id, 'batch_no', b.batch_no, 'ident_machine', (select code from machines where id = b.ident_machine_id), 'ident_run', b.ident_run, 'former_nos', coalesce(b.former_nos, '[]'::jsonb), 'seed_size', b.seed_size, 'holder_size', b.holder_size,
     'recipe', (select name from recipes where id = b.recipe_id),
     'recipe_id', b.recipe_id,
     'recipe_changes', (select jsonb_agg(jsonb_build_object('at', rc.at, 'from', (select name from recipes where id = rc.from_recipe_id), 'to', (select name from recipes where id = rc.to_recipe_id),
                          'by', (select name from people where id = rc.person_id), 'note', rc.note) order by rc.at)
                        from recipe_changes rc where rc.batch_id = b.id and rc.deleted_at is null
                          and rc.cycle_id = (select id from cycles where batch_id = b.id and status = 'running' and deleted_at is null order by cycle_no desc limit 1)), 'moly_stacking_text', b.moly_stacking_text,
     'molies', (select jsonb_agg(jsonb_build_object('position', bm.position, 'moly_no', mo.moly_no, 'kind', mt.kind, 'diameter', mt.diameter, 'thickness', mt.thickness,
                  'button', mt.button_details, 'code', mt.code) order by bm.position desc)
                from batch_molies bm join molies mo on mo.id = bm.moly_id left join moly_types mt on mt.id = mo.moly_type_id where bm.batch_id = b.id), 'status', b.status,
     'total_pieces', b.total_pieces, 'total_weight', b.total_weight, 'weight_now', /* the rule of batch_weight_now(), written in the query: a function call per batch cost ~1 ms each on prod */ coalesce((select case when lc.output_type = 'chocolate' and lc.output_chocolate_id is not null then (select coalesce(current_weight, weight) from chocolates where id = lc.output_chocolate_id)
                  when lc.output_weight is not null then lc.output_weight - coalesce((select sum(lj.loss_weight) from laser_jobs lj where lj.batch_id = b.id and lj.status in ('received', 'partly_received')
                                                                                      and lj.issued_at >= lc.end_at and lj.deleted_at is null), 0) end
                from cycles lc where lc.batch_id = b.id and lc.status = 'completed' and lc.deleted_at is null order by lc.cycle_no desc limit 1),
               (select sum(start_weight) from batch_cells where batch_id = b.id and held_at_cycle is null)), 'loaded_at', b.loaded_at,
     'machine', (select code from machines where id = b.machine_id),
     'cells', (select jsonb_agg(jsonb_build_object('cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col, 'piece_type', bc.piece_type,
                 'piece_no', coalesce(sd.seed_no, bl.block_no), 'piece_id', coalesce(bc.seed_id, bc.block_id), 'barcode', coalesce(sd.barcode, bl.barcode), 'start_weight', bc.start_weight, 'start_width', bc.start_width,
                 'start_height', bc.start_height, 'added_at_cycle', bc.added_at_cycle) order by bc.cell_no)
               from batch_cells bc left join seeds sd on sd.id = bc.seed_id left join blocks bl on bl.id = bc.block_id
               where bc.batch_id = b.id and bc.held_at_cycle is null),
     'cycles_done', (select count(*) from cycles where batch_id = b.id and status = 'completed'),
     'route', batch_route(b.id), 'now_heights', batch_now_heights(b.id),
     'last_cycle', (select jsonb_build_object('cycle_no', lc.cycle_no, 'run_no', coalesce(lc.run_no, lc.kodllin_job_no), 'is_final', lc.is_final, 'end_at', lc.end_at, 'output', lc.output_type, 'output_weight', lc.output_weight,
                       'machine', (select code from machines where id = lc.machine_id),
                       'chocolate', (select jsonb_build_object('id', id, 'chocolate_no', chocolate_no, 'weight', current_weight, 'length', length,
                                     'width', width, 'height', height, 'status', status,
                                     'faced', exists (select 1 from piece_events e where e.piece_id = lc.output_chocolate_id and e.event_type = 'faced' and e.at >= lc.end_at))
                                   from chocolates where id = lc.output_chocolate_id),
                       'final_heights', (select jsonb_object_agg(bc.cell_no::text, ch.final_height) from cycle_cell_heights ch
                                          join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = lc.id))
                    from cycles lc where lc.batch_id = b.id and lc.status = 'completed' order by lc.cycle_no desc limit 1))
  from batches b where b.id = p_batch
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.batch_result(p_q text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b batches; q text := trim(p_q); v_code text;
begin
  if not (can('machines.view') or can('stock.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  v_code := case when upper(q) ~ '^C\d+$' then 'CH_' || substr(q, 2) else q end;
  select * into b from batches where (batch_no = q or batch_no ilike q) and site_id = any(array(select visible_site_ids())) and deleted_at is null limit 1;
  if b.id is null then   -- the batch's name: "PE01 MAY01-26", "PE01/MAY01-26" (owner 10-12-2026)
    select bt.* into b from batches bt join machines m on m.id = bt.ident_machine_id
     where upper(m.code) || ' ' || bt.ident_run = upper(regexp_replace(q, '[[:space:]/·]+', ' ', 'g'))
       and bt.site_id = any(array(select visible_site_ids())) and bt.deleted_at is null order by bt.created_at desc limit 1;
  end if;
  if b.id is null then   -- a chocolate (CH_527 / C527 / barcode) → its batch
    select bt.* into b from chocolates ch join batches bt on bt.id = ch.batch_id
    where (ch.chocolate_no = v_code or ch.barcode = q or ch.short_code = upper(q)) and ch.site_id = any(array(select visible_site_ids())) limit 1;
  end if;
  if b.id is null then return null; end if;
  return jsonb_build_object(
    'batch_no', b.batch_no, 'ident_machine', (select code from machines where id = b.ident_machine_id), 'ident_run', b.ident_run, 'machine', (select m.code from machines m where m.id = b.machine_id), 'status', b.status,
    'seed_make', b.seed_make, 'separation', b.separation, 'treatment_time', b.treatment_time, 'recipe', (select name from recipes where id = b.recipe_id),
    'seed_size', b.seed_size, 'total_pieces', coalesce(b.total_pieces, (select count(*) from batch_cells where batch_id = b.id)),
    'moly_stacking_text', b.moly_stacking_text,
    'moly_dia', (select string_agg(distinct trim(to_char(mt.diameter, 'FM999D##'), '.'), '/') from batch_molies bm join molies mo on mo.id = bm.moly_id join moly_types mt on mt.id = mo.moly_type_id where bm.batch_id = b.id),
    'moly_height', (select string_agg(trim(to_char(mt.thickness, 'FM999D##'), '.'), '+' order by bm.position) || coalesce('=' || nullif(trim(to_char(sum(mt.thickness), 'FM999D##'), '.'), ''), '')
                    from batch_molies bm join molies mo on mo.id = bm.moly_id join moly_types mt on mt.id = mo.moly_type_id where bm.batch_id = b.id),
    'cells', coalesce((select jsonb_agg(jsonb_build_object('id', bc.id, 'cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col) order by bc.cell_no) from batch_cells bc where bc.batch_id = b.id), '[]'::jsonb),
    'cycles', coalesce((select jsonb_agg(jsonb_build_object(
        'cycle_id', c.id, 'cycle_no', c.cycle_no, 'run_no', coalesce(c.run_no, c.kodllin_job_no), 'status', c.status, 'start_at', c.start_at, 'started_by', c.started_by_name, 'microscope_by', c.microscope_by_name,
        'end_at', c.end_at, 'ended_by', c.ended_by_name, 'end_reason', (select name from closure_reasons where id = c.end_reason_id), 'remark', coalesce(c.end_remark, c.start_remark),
        -- weight going in: the seeds/blocks (main run), else the chocolate after laser facing, else the previous run's chocolate
        'initial_wt', case when c.cycle_no = 1 then (select sum(start_weight) from batch_cells where batch_id = b.id)
                      when c.input_type = 'batch' then coalesce(c.weight_entering, (select sum(start_weight) from batch_cells where batch_id = b.id))
                      else coalesce((select e.weight from piece_events e where e.piece_id = c.input_chocolate_id and e.event_type = 'faced' and e.weight > 0 and e.at <= c.start_at order by e.at desc limit 1),
                                    (select ch.weight from cycles pc join chocolates ch on ch.id = pc.output_chocolate_id where pc.batch_id = b.id and pc.cycle_no = c.cycle_no - 1),
                                    (select weight from chocolates where id = c.input_chocolate_id)) end,
        'final_wt', coalesce((select weight from chocolates where id = c.output_chocolate_id), c.output_weight), 'chocolate_no', (select chocolate_no from chocolates where id = c.output_chocolate_id),
        'avg_initial_hg', (select round(avg(start_height), 2) from cycle_cell_heights where cycle_id = c.id and start_height is not null),
        'avg_final_hg', (select round(avg(final_height), 2) from cycle_cell_heights where cycle_id = c.id and final_height is not null),
        'avg_growth_hg', c.net_height, 'run_hours', c.run_hours, 'growth_rate', c.avg_growth_rate, 'max_rate', c.max_growth_rate, 'min_rate', c.min_growth_rate, 'mkb', c.mkb_pct,
        'run_pcs', (select count(*) from cycle_cell_heights where cycle_id = c.id and final_height is not null),
        'post_leak_rate', c.post_leak_rate,
        'hold_pcs', (select count(*) from batch_cells where batch_id = b.id and held_at_cycle = c.cycle_no),
        'add_pcs', (select count(*) from batch_cells where batch_id = b.id and added_at_cycle = c.cycle_no and c.cycle_no > 1),
        'heights', coalesce((select jsonb_object_agg(h.cell_id, jsonb_build_array(h.start_height, h.final_height)) from cycle_cell_heights h where h.cycle_id = c.id), '{}'::jsonb)
      ) order by c.cycle_no) from cycles c where c.batch_id = b.id and c.deleted_at is null), '[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.laser_snapshot()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'server_time', now(),
    'pending', coalesce((select jsonb_agg(jsonb_build_object(
        'id', j.id, 'job_no', j.job_no, 'operation', j.operation, 'processes', to_jsonb(j.processes), 'status', j.status, 'issued_at', j.issued_at,
        'to', coalesce((select name from people where id = j.issued_to_person), (select name from parties where id = j.issued_to_party)),
        'outside', j.issued_to_party is not null, 'challan_no', j.challan_no, 'input_weight', j.input_weight,
        'inputs', (select jsonb_agg(jsonb_build_object('id', i.id, 'piece_type', i.piece_type, 'piece_id', i.piece_id, 'piece_no', i.piece_no, 'status', i.status,
                     'code', coalesce((select short_code from blocks where id = i.piece_id), (select short_code from chocolates where id = i.piece_id)),
                     'weight', i.issue_weight, 'length', i.issue_length, 'width', i.issue_width, 'height', i.issue_height,
                     'has_seed', (select bl.seed_id is not null and not bl.seed_separated and bl.parent_block_id is null from blocks bl where bl.id = i.piece_id),
                     'seed', (select jsonb_build_object('seed_no', s.seed_no, 'weight', s.weight, 'length', s.length, 'width', s.width, 'height', s.height)
                              from blocks bl join seeds s on s.id = bl.seed_id where bl.id = i.piece_id and not bl.seed_separated and bl.parent_block_id is null),
                     'batch_no', (select bt.batch_no from chocolates ch join batches bt on bt.id = ch.batch_id where ch.id = i.piece_id),
                     'machine', (select m.code from chocolates ch join cycles c on c.id = ch.origin_cycle_id join machines m on m.id = c.machine_id where ch.id = i.piece_id),
                     'run', (select cycle_batch_name(ch.origin_cycle_id) from chocolates ch where ch.id = i.piece_id),
                     'cells', (select jsonb_agg(jsonb_build_object('cell_no', bc.cell_no, 'piece_type', bc.piece_type,
                                  'height', (select hh.final_height from cycle_cell_heights hh where hh.cycle_id = ch.origin_cycle_id and hh.cell_id = bc.id),
                                  'piece_no', coalesce(bk.block_no, sd.seed_no), 'width', bc.start_width) order by bc.cell_no)
                               from chocolates ch join batch_cells bc on bc.batch_id = ch.batch_id
                               left join blocks bk on bk.id = bc.block_id left join seeds sd on sd.id = bc.seed_id where ch.id = i.piece_id
                                 and (bc.held_at_cycle is null or bc.held_at_cycle > coalesce((select c.cycle_no from cycles c where c.id = ch.origin_cycle_id), 0)))
                   ) order by i.piece_no) from laser_job_inputs i where i.job_id = j.id)
      ) order by j.issued_at)
      from laser_jobs j where j.status in ('issued','partly_received') and j.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'operators', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name) from people p
                  where p.active and p.deleted_at is null and p.role in ('laser','supervisor','admin','operator')
                    and (p.home_site_id = (current_device()).site_id or p.role = 'admin')), '[]'::jsonb),
    'parties', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from parties where kind = 'laser_party' and active), '[]'::jsonb),
    'chocolates', coalesce((select jsonb_agg(jsonb_build_array(ch.id, ch.chocolate_no, ch.barcode, coalesce(ch.current_weight, ch.weight), ch.length, ch.width, ch.height,
                    coalesce((select is_final from cycles where id = ch.origin_cycle_id), false), (select batch_no from batches where id = ch.batch_id), ch.short_code,
                    (select end_at from cycles where id = ch.origin_cycle_id), (select m.code from cycles c join machines m on m.id = c.machine_id where c.id = ch.origin_cycle_id),
                    (select b.box_no from storage_boxes b where b.id = ch.box_id),
                    chocolate_laser_pending(ch.id),
                    cycle_batch_name(ch.origin_cycle_id)))
                  from chocolates ch where ch.status = 'available' and ch.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'locations', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.name) from stock_locations l
                  where l.site_id = (current_device()).site_id), '[]'::jsonb),
    'alert_hours', coalesce((select (value #>> '{}')::numeric from settings where key = 'laser_pending_alert_hours'), 24),
    'bands', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'label', label, 'length', length, 'width', width, 'min', thickness_min, 'max', thickness_max) order by label)
                  from size_bands where active), '[]'::jsonb),
    'colors', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from colors), '[]'::jsonb),
    'stress', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from stress_types), '[]'::jsonb))
$function$;

CREATE OR REPLACE FUNCTION public.laser_receive_separate(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare jid uuid := (p->>'job_id')::uuid; i laser_job_inputs; ch chocolates; c cycles; bc batch_cells; r jsonb;
        tw numeric := jnum(p, 'total_weight'); newb jsonb := '[]'::jsonb; seedoff boolean := 'Seed Remove' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}')); allw boolean := true; sumw numeric := 0; n int := 0; nheld int := 0; pno text; pid uuid; site uuid;
        -- Separate + Slice ticked together at issue (owner 07-12-2026): each piece comes back as its block + the seed(s) sliced off, in this one step
        slc boolean := 'Slice' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}'));
        x jsonb; sn bigint; sno text; sid uuid; slw numeric; contw numeric := 0; anysl boolean := false; kids jsonb := '[]'::jsonb; white uuid; t2 uuid; held boolean;
begin
  i := laser_input(jid, (p->>'input_id')::uuid);
  if i.piece_type <> 'chocolate' then raise exception 'NOT_A_CHOCOLATE %', i.piece_no; end if;
  select * into ch from chocolates where id = i.piece_id for update;
  select * into c from cycles where id = ch.origin_cycle_id;
  if c.id is null then raise exception 'CHOCOLATE_HAS_NO_CYCLE %', ch.chocolate_no; end if;
  site := (select site_id from laser_jobs where id = jid);
  select id into white from colors where code = 'WHITE'; select id into t2 from stress_types where code = 'T2';
  for bc in select * from batch_cells where batch_id = ch.batch_id and held_at_cycle is null order by cell_no loop
    r := (select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) where (value->>'cell_no')::int = bc.cell_no limit 1);
    if r is null then raise exception 'HEIGHT_REQUIRED cell % (%)', bc.cell_no, coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id)); end if;
    held := coalesce((r->>'hold')::boolean, false);
    slw := case when held then 0 else coalesce((select sum(jnum(e.value, 'weight')) from jsonb_array_elements(coalesce(r->'slices', '[]'::jsonb)) e), 0) end;
    if slc and not held then
      if coalesce(jnum(r, 'weight'), 0) <= 0 then raise exception 'WEIGHT_REQUIRED piece % (block weight after slicing)', bc.cell_no; end if;
      if exists (select 1 from jsonb_array_elements(coalesce(r->'slices', '[]'::jsonb)) e where coalesce(jnum(e.value, 'weight'), 0) <= 0) then
        raise exception 'WEIGHT_REQUIRED piece % (every seed sliced off)', bc.cell_no; end if;
    elsif jsonb_array_length(coalesce(r->'slices', '[]'::jsonb)) > 0 and not held then raise exception 'SLICE_NOT_ISSUED (tick Slice at issue)';
    end if;
    -- first separation (owner 05-12-2026): a piece that is still a seed becomes a new block (B + n); the cell now points to the block
    if bc.seed_id is not null then
      perform seed_to_block(bc.id, jnum(r, 'height'), jnum(r, 'weight'), p_at, 'in_batch', 'laser_job', jid);
      select * into bc from batch_cells where id = bc.id;
      newb := newb || jsonb_build_array(jsonb_build_object('cell_no', bc.cell_no, 'block_no', (select block_no from blocks where id = bc.block_id)));
    end if;
    pid := coalesce(bc.seed_id, bc.block_id);
    pno := coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id));
    if r is null then raise exception 'HEIGHT_REQUIRED cell % (%)', bc.cell_no, pno; end if;
    if coalesce((r->>'hold')::boolean, false) then
      update batch_cells set held_at_cycle = c.cycle_no + 1, hold_reason = coalesce(nullif(r->>'reason', ''), 'Held at laser') where id = bc.id;
      nheld := nheld + 1;
    elsif coalesce(jnum(r, 'height'), 0) <= 0 then raise exception 'HEIGHT_REQUIRED cell % (%)', bc.cell_no, pno;
    end if;
    if jnum(r, 'weight') is null then allw := false; else sumw := sumw + jnum(r, 'weight') + slw; end if;
    if not held then contw := contw + coalesce(jnum(r, 'weight'), 0); end if;
    -- the block keeps its number with its size after the laser (weight / L / W when given), so it can be cut or sliced later
    if not held and bc.block_id is not null and (jnum(r, 'weight') is not null or jnum(r, 'length') is not null or jnum(r, 'height') is not null) then
      update blocks set weight = jnum(r, 'weight'), length = coalesce(jnum(r, 'length'), length), width = coalesce(jnum(r, 'width'), width),
             height = coalesce(jnum(r, 'height'), height), size_band_id = coalesce(band_for_height(jnum(r, 'height')), size_band_id) where id = bc.block_id;
    end if;
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, height)
    values (jid, i.id, 'cell_piece', bc.piece_type, pid, pno, bc.cell_no, jnum(r, 'weight'), jnum(r, 'height'));
    -- every seed sliced off this piece → a NEW SEED S<n> that remembers its block and batch (same as a slice in a PKT job)
    if not held then
      for x in select value from jsonb_array_elements(coalesce(r->'slices', '[]'::jsonb)) loop
        sn := next_number('barcode_seed'); sno := 'S' || sn; anysl := true;
        perform app_event('sliced');
        perform set_config('app.event_note', 'Sliced from block ' || pno || coalesce(' · ' || (select batch_no from batches where id = ch.batch_id), '') || ' (separate + slice)', true);
        insert into seeds(seed_no, barcode, site_id, size_band_id, color_id, stress_id, weight, length, width, height, status, origin, from_block_id, from_batch_id)
        values (sno, '1' || lpad(sn::text, 9, '0'), site, coalesce(nullif(x->>'size_band_id', '')::uuid, band_for_height(jnum(x, 'height'))),
                coalesce(nullif(x->>'color_id', '')::uuid, white), coalesce(nullif(x->>'stress_id', '')::uuid, t2),
                jnum(x, 'weight'), jnum(x, 'length'), jnum(x, 'width'), jnum(x, 'height'), 'available', 'slice', pid, ch.batch_id)
        returning id into sid;
        perform set_config('app.event_note', '', true); perform app_event(null);
        insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, length, width, height)
        values (jid, i.id, 'child_plate', 'seed', sid, sno, bc.cell_no, jnum(x, 'weight'), jnum(x, 'length'), jnum(x, 'width'), jnum(x, 'height'));
        kids := kids || jsonb_build_array(jsonb_build_object('cell_no', bc.cell_no, 'seed_no', sno, 'from', pno));
      end loop;
    end if;
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, weight, height, batch_id, cycle_id, site_id, note, person_id, ref_table, ref_id)
    values (bc.piece_type, pid, pno, case when coalesce((r->>'hold')::boolean, false) then 'held' else 'separated' end, p_at,
            case when slw > 0 then jnum(r, 'weight') + slw else jnum(r, 'weight') end, jnum(r, 'height'),
            ch.batch_id, c.id, site, case when coalesce((r->>'hold')::boolean, false) then 'Held at laser: ' || coalesce(nullif(r->>'reason', ''), '-')
                                     else 'Separated at laser from ' || ch.chocolate_no || ', keeps its number'
                                          || case when slw > 0 then ' · ' || slw || ' ct sliced off as new seed(s), block ' || jnum(r, 'weight') || ' ct' else '' end end,
            current_person_id(), 'laser_job', jid);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'NO_PIECES'; end if;
  if allw then tw := coalesce(tw, sumw); end if;
  if tw is null or tw <= 0 then raise exception 'TOTAL_WEIGHT_REQUIRED (weigh all pieces together)'; end if;
  if tw > coalesce(i.issue_weight, tw) then raise exception 'WEIGHT_CANNOT_GROW (% > % ct)', tw, i.issue_weight; end if;
  if not allw then   -- the total is the laser output (per-piece weights not taken)
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight)
    values (jid, i.id, 'cell_piece', 'chocolate', ch.id, ch.chocolate_no, tw);
  end if;
  update chocolates set status = 'consumed', current_weight = 0 where id = ch.id;
  insert into piece_events(piece_type, piece_id, piece_no, event_type, at, from_status, to_status, weight, batch_id, cycle_id, site_id, note, person_id, ref_table, ref_id)
  values ('chocolate', ch.id, ch.chocolate_no, 'separated', p_at, 'at_laser', 'consumed', tw, ch.batch_id, c.id, site, n || ' pieces, each keeps its number', current_person_id(), 'laser_job', jid);
  -- what goes on to the next cycle: the blocks only (sliced-off seeds leave the batch for seed stock)
  update cycles set output_type = 'pieces', output_weight = case when anysl then contw else tw end where id = c.id;
  update batches set total_pieces = (select count(*) from batch_cells where batch_id = ch.batch_id and held_at_cycle is null) where id = ch.batch_id;
  if c.is_final then   -- after the final cycle the separated pieces are finished diamonds (owner 05-12-2026): ready for final details and issue to owner
    update seeds s set status = 'finished', height = coalesce(o.height, s.height), weight = o.weight
      from laser_job_outputs o where o.job_id = jid and o.input_id = i.id and o.role = 'cell_piece' and o.piece_type = 'seed' and o.piece_id = s.id
       and s.id in (select seed_id from batch_cells where batch_id = ch.batch_id and held_at_cycle is null);
    update blocks k set status = 'finished', height = coalesce(o.height, k.height), weight = o.weight
      from laser_job_outputs o where o.job_id = jid and o.input_id = i.id and o.role = 'cell_piece' and o.piece_type = 'block' and o.piece_id = k.id
       and k.id in (select block_id from batch_cells where batch_id = ch.batch_id and held_at_cycle is null);
  end if;
  update laser_job_inputs set status = 'received', received_at = p_at, mode = 'separate' where id = i.id;
  perform floor_add_photos(p->'photos', site, 'laser_job', jid, 'laser');
  perform laser_job_totals(jid, p_at);
  if seedoff then   -- Seed Remove at the laser: each seed gets back its own number and is available again
    perform block_seed_remove(bc2.block_id, p_at, jid) from batch_cells bc2 where bc2.batch_id = ch.batch_id and bc2.block_id is not null
      and bc2.cell_no in (select (value->>'cell_no')::int from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)));
  end if;
  return jsonb_build_object('job_id', jid, 'pieces', n - nheld, 'held', nheld, 'weight', tw, 'new_blocks', newb, 'new_seeds', kids,
                            'continuing_weight', case when anysl then contw end);
end $function$;

CREATE OR REPLACE FUNCTION public.polish_receive(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare j polish_jobs; pp polish_job_pieces; r jsonb; nheld int := 0; n int := 0; hold boolean; note text;
begin
  select * into j from polish_jobs where id = (p->>'job_id')::uuid for update;
  if j.id is null or j.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_POLISH_JOB'; end if;
  if j.status = 'received' then return jsonb_build_object('job_id', j.id, 'already', true); end if;
  if j.status <> 'issued' then raise exception 'POLISH_JOB_IS_%', upper(j.status); end if;
  for pp in select * from polish_job_pieces where job_id = j.id order by cell_no loop
    r := (select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) where (value->>'cell_no')::int = pp.cell_no limit 1);
    if r is null then raise exception 'HEIGHT_REQUIRED cell % (%)', pp.cell_no, pp.piece_no; end if;
    hold := coalesce((r->>'hold')::boolean, false);
    if not hold and coalesce(jnum(r, 'after'), 0) <= 0 then raise exception 'HEIGHT_REQUIRED cell % (%)', pp.cell_no, pp.piece_no; end if;
    note := case when hold then 'Held at polish: ' || coalesce(nullif(r->>'reason', ''), '-')
                 else 'Polished ' || polish_side_label(coalesce(pp.side, j.side, case when coalesce(pp.sides, j.sides) = 2 then 'both' else 'growth' end)) || ': ' || coalesce(to_char(pp.height_before, 'FM990.00'), '?') || ' → ' || to_char(jnum(r, 'after'), 'FM990.00') || ' mm' end;
    update polish_job_pieces set held = hold, hold_reason = case when hold then coalesce(nullif(r->>'reason', ''), 'Held at polish') end, height_after = jnum(r, 'after')
     where id = pp.id;
    if pp.cell_id is not null then
      if hold then
        update batch_cells set held_at_cycle = j.after_cycle + 1, hold_reason = coalesce(nullif(r->>'reason', ''), 'Held at polish') where id = pp.cell_id;
      end if;
      if not hold and jnum(r, 'after') is not null then   -- the piece itself has the polished height (its history row is the one below)
        perform set_config('app.importing', 'on', true);
        if pp.piece_type = 'seed' then update seeds set height = jnum(r, 'after') where id = pp.piece_id;
        else update blocks set height = jnum(r, 'after'), size_band_id = coalesce(band_for_height(jnum(r, 'after')), size_band_id) where id = pp.piece_id; end if;
        perform set_config('app.importing', 'off', true);
      end if;
      insert into piece_events(piece_type, piece_id, piece_no, event_type, at, height, batch_id, site_id, note, person_id, ref_table, ref_id)
      values (pp.piece_type, pp.piece_id, pp.piece_no, case when hold then 'held' else 'polished' end, p_at, jnum(r, 'after'), j.batch_id, j.site_id,
              note, current_person_id(), 'polish_job', j.id);
    else
      -- a stock piece goes back to its status (with the new height); the trigger writes its history
      perform set_config('app.event_note', note || ' · ' || coalesce(j.job_no, ''), true);
      perform app_event(case when hold then 'held' else 'polished' end);
      if pp.piece_type = 'seed' then
        update seeds set status = coalesce(pp.prev_status, 'available'), height = case when hold then height else jnum(r, 'after') end where id = pp.piece_id;
      else
        update blocks set status = coalesce(pp.prev_status, 'available'), height = case when hold then height else jnum(r, 'after') end,
               size_band_id = case when hold then size_band_id else coalesce(band_for_height(jnum(r, 'after')), size_band_id) end where id = pp.piece_id;
      end if;
    end if;
    if hold then nheld := nheld + 1; end if;
    n := n + 1;
  end loop;
  perform app_event(null); perform set_config('app.event_note', '', true);
  update polish_jobs set status = 'received', received_at = p_at, received_by = current_person_id() where id = j.id;
  if j.batch_id is not null then
    update batches set total_pieces = (select count(*) from batch_cells where batch_id = j.batch_id and held_at_cycle is null) where id = j.batch_id;
  end if;
  perform floor_add_photos(p->'photos', j.site_id, 'polish_job', j.id, 'polish');
  return jsonb_build_object('job_id', j.id, 'job_no', j.job_no, 'pieces', n - nheld, 'held', nheld);
end $function$;
