-- Owner (04-12-2026): a cycle ends in one of two ways. Long cycle: the pieces join into one chocolate. Short cycle (20–40 h): they do not
-- join and come out as separate pieces. Separate pieces keep their own numbers; height (and weight if weighed) is recorded per piece,
-- no chocolate is made, and the same pieces go back in for the next cycle. A final cycle with separate pieces returns them to stock.
alter table cycles add column if not exists output_type text not null default 'chocolate';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'cycles_output_type_check') then
    alter table cycles add constraint cycles_output_type_check check (output_type in ('chocolate','pieces'));
  end if;
end $$;
alter table cycles add column if not exists output_weight numeric(10,3);
alter table cycle_cell_heights add column if not exists final_weight numeric(10,3);
update cycles set output_weight = (select weight from chocolates where id = output_chocolate_id) where output_weight is null and output_chocolate_id is not null;

create or replace function floor_cycle_end_core(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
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
  went := case when c.input_type = 'batch' then coalesce((select pc.output_weight from cycles pc where pc.batch_id = b.id and pc.status = 'completed' and pc.cycle_no < c.cycle_no
                                                           order by pc.cycle_no desc limit 1), (select sum(start_weight) from batch_cells where batch_id = b.id and held_at_cycle is null))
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

  if final then
    update batches set status = 'completed' where id = b.id;
    update molies set status = 'available' where id in (select moly_id from batch_molies where batch_id = b.id);
    if pieces then
      -- final cycle with separate pieces: the pieces themselves are the result; back to stock with their grown height
      update seeds s set status = 'available', grow_count = grow_count + 1, height = coalesce(h.final_height, s.height), weight = coalesce(h.final_weight, s.weight)
        from batch_cells bc left join cycle_cell_heights h on h.cell_id = bc.id and h.cycle_id = c.id
       where bc.batch_id = b.id and bc.held_at_cycle is null and s.id = bc.seed_id;
      update blocks k set status = 'available', grow_count = grow_count + 1, height = coalesce(h.final_height, k.height), weight = coalesce(h.final_weight, k.weight)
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
end $$;
revoke all on function floor_cycle_end_core(jsonb, timestamptz) from public, anon, authenticated;

create or replace function floor_cycle_start_core(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st machine_state; m machines; b batches; cid uuid := (p->>'cycle_id')::uuid; cno int; prev cycles;
        itype text; ichoc uuid; faced_h numeric; v_start timestamptz := (p->>'start_at')::timestamptz; late text := nullif(p->>'late_start_reason','');
begin
  if exists (select 1 from cycles where id = cid) then return (select jsonb_build_object('cycle_id', id, 'cycle_no', cycle_no) from cycles where id = cid); end if;
  st := floor_machine((p->>'machine_id')::uuid);
  select * into m from machines where id = st.machine_id;
  select * into b from batches where id = coalesce(nullif(p->>'batch_id','')::uuid, st.batch_id) and deleted_at is null for update;
  if b.id is null then raise exception 'PICK_A_BATCH'; end if;
  if b.site_id <> m.site_id then raise exception 'BATCH_ON_OTHER_SITE'; end if;
  if b.status not in ('loaded','growing') then raise exception 'BATCH_NOT_WAITING (is %)', b.status; end if;
  if exists (select 1 from cycles where batch_id = b.id and status = 'running') then
    raise exception 'BATCH_ALREADY_RUNNING (on %)', (select mm.code from cycles cc join machines mm on mm.id = cc.machine_id where cc.batch_id = b.id and cc.status = 'running' limit 1);
  end if;
  if st.state not in ('loaded','available') then raise exception 'START_NEEDS_A_CLEANED_MACHINE (machine is %)', st.state; end if;
  if st.state = 'loaded' and st.batch_id is distinct from b.id then raise exception 'MACHINE_HAS_ANOTHER_BATCH_LOADED'; end if;
  -- the 8-step cleaning checklist must be completed since the last cycle ended
  if st.checklist_run_id is null or not exists (select 1 from checklist_runs where id = st.checklist_run_id and status = 'completed') then
    raise exception 'CLEANING_CHECKLIST_NOT_COMPLETED';
  end if;
  if jsonb_array_length(coalesce(p->'photos','[]'::jsonb)) = 0 then raise exception 'PLOTTING_PHOTO_REQUIRED'; end if;
  if v_start > p_at + interval '5 minutes' then raise exception 'START_TIME_IN_THE_FUTURE'; end if;
  if p_at - v_start > interval '15 minutes' and late is null then late := 'Entered late'; end if;

  select * into prev from cycles where batch_id = b.id and status = 'completed' order by cycle_no desc limit 1;
  cno := coalesce(prev.cycle_no, 0) + 1;
  if prev.id is null then itype := 'batch';
  else
    if prev.is_final then raise exception 'BATCH_ALREADY_FINAL'; end if;
    if prev.output_type = 'pieces' or prev.output_chocolate_id is null then
      itype := 'batch';   -- last cycle gave separate pieces (not joined): the same pieces go back in
    else
    itype := 'chocolate'; ichoc := prev.output_chocolate_id;
    if (select status from chocolates where id = ichoc) <> 'available' then
      raise exception 'CHOCOLATE_NOT_AVAILABLE (is %; receive it from the laser first)', (select status from chocolates where id = ichoc);
    end if;
    faced_h := (select ch.height from chocolates ch where ch.id = ichoc
                 and exists (select 1 from piece_events e where e.piece_id = ichoc and e.event_type = 'faced' and e.at >= prev.end_at));
    update chocolates set status = 'in_machine' where id = ichoc;
    end if;
  end if;

  -- first start: the batch takes this machine's code (P00337 → PE20/P00337) and keeps it when it moves
  update batches set batch_no = case when position('/' in coalesce(batch_no, '')) = 0 then m.code || '/' || batch_no else batch_no end,
                     machine_id = m.id, status = 'growing' where id = b.id;
  -- a batch that waited on another machine (old flow) is no longer that machine's batch
  update machine_state set batch_id = null where batch_id = b.id and machine_id <> m.id and state in ('prep_needed','cleaning','available');

  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, input_chocolate_id,
                     start_at, start_entered_at, late_start_reason, start_remark, started_by)
  values (cid, b.id, m.id, m.site_id, cno, nullif(p->>'run_no',''), itype, ichoc, v_start, p_at, late, nullif(p->>'remark',''), current_person_id());

  -- start heights: given per cell (e.g. after facing), else previous final height, else the piece's loading height
  insert into cycle_cell_heights(cycle_id, cell_id, start_height)
  select cid, bc.id,
         coalesce((select jnum(h, 'start') from jsonb_array_elements(coalesce(p->'start_heights','[]'::jsonb)) h where (h->>'cell_no')::int = bc.cell_no limit 1),
                  faced_h,
                  (select ch.final_height from cycle_cell_heights ch where ch.cycle_id = prev.id and ch.cell_id = bc.id),
                  bc.start_height)
  from batch_cells bc where bc.batch_id = b.id;

  perform floor_add_photos(p->'photos', m.site_id, 'cycle', cid, 'plotting');
  perform floor_set_state(m.id, 'operational', v_start, b.id, cid, st.checklist_run_id);
  return jsonb_build_object('cycle_id', cid, 'cycle_no', cno, 'late_start_reason', late, 'batch_no', (select batch_no from batches where id = b.id));
end $$;

create or replace function floor_batch_json(p_batch uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', b.id, 'batch_no', b.batch_no, 'seed_size', b.seed_size, 'holder_size', b.holder_size,
     'recipe', (select name from recipes where id = b.recipe_id), 'moly_stacking_text', b.moly_stacking_text, 'status', b.status,
     'total_pieces', b.total_pieces, 'total_weight', b.total_weight, 'loaded_at', b.loaded_at,
     'machine', (select code from machines where id = b.machine_id),
     'cells', (select jsonb_agg(jsonb_build_object('cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col, 'piece_type', bc.piece_type,
                 'piece_no', coalesce(sd.seed_no, bl.block_no), 'start_weight', bc.start_weight, 'start_width', bc.start_width,
                 'start_height', bc.start_height, 'added_at_cycle', bc.added_at_cycle) order by bc.cell_no)
               from batch_cells bc left join seeds sd on sd.id = bc.seed_id left join blocks bl on bl.id = bc.block_id
               where bc.batch_id = b.id and bc.held_at_cycle is null),
     'cycles_done', (select count(*) from cycles where batch_id = b.id and status = 'completed'),
     'last_cycle', (select jsonb_build_object('cycle_no', lc.cycle_no, 'is_final', lc.is_final, 'end_at', lc.end_at, 'output', lc.output_type, 'output_weight', lc.output_weight,
                       'machine', (select code from machines where id = lc.machine_id),
                       'chocolate', (select jsonb_build_object('chocolate_no', chocolate_no, 'weight', current_weight, 'length', length,
                                     'width', width, 'height', height, 'status', status,
                                     'faced', exists (select 1 from piece_events e where e.piece_id = lc.output_chocolate_id and e.event_type = 'faced' and e.at >= lc.end_at))
                                   from chocolates where id = lc.output_chocolate_id),
                       'final_heights', (select jsonb_object_agg(bc.cell_no::text, ch.final_height) from cycle_cell_heights ch
                                          join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = lc.id))
                    from cycles lc where lc.batch_id = b.id and lc.status = 'completed' order by lc.cycle_no desc limit 1))
  from batches b where b.id = p_batch
$$;
revoke all on function floor_batch_json(uuid) from public, anon, authenticated;
