-- Owner 02-12-2026 (Result sheet "Hold pcs / Add pcs"): before a re-growth, pieces with a defect or not suited are HELD (taken out of this and later runs)
-- and pieces can be ADDED into free spots of the layout. Plus: while running, a reading only carries the sheet values + H2 (gas recipe is in the machine).
alter table batch_cells add column if not exists held_at_cycle int, add column if not exists hold_reason text, add column if not exists added_at_cycle int not null default 1;

-- phones only see the cells still in the batch
create or replace function floor_snapshot() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'server_time', now(),
    'machines', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'code', m.code, 'site_id', m.site_id, 'capacity_kw', m.capacity_kw, 'area', a.name, 'area_sort', a.sort_order,
        'state', s.state, 'since', s.since, 'down_reason', s.down_reason, 'checklist_run_id', s.checklist_run_id,
        'checklist_done', (select coalesce(jsonb_agg(rs.step_no order by rs.step_no), '[]'::jsonb) from checklist_run_steps rs
                           join checklist_runs r on r.id = rs.run_id where r.id = s.checklist_run_id),
        'checklist_complete', (select r.status = 'completed' from checklist_runs r where r.id = s.checklist_run_id),
        'batch', (select jsonb_build_object('id', b.id, 'batch_no', b.batch_no, 'seed_size', b.seed_size, 'holder_size', b.holder_size,
                     'recipe', (select name from recipes where id = b.recipe_id), 'moly_stacking_text', b.moly_stacking_text, 'status', b.status,
                     'total_pieces', b.total_pieces, 'total_weight', b.total_weight,
                     'cells', (select jsonb_agg(jsonb_build_object('cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col, 'piece_type', bc.piece_type,
                                 'piece_no', coalesce(sd.seed_no, bl.block_no), 'start_weight', bc.start_weight, 'start_width', bc.start_width,
                                 'start_height', bc.start_height, 'added_at_cycle', bc.added_at_cycle) order by bc.cell_no)
                               from batch_cells bc left join seeds sd on sd.id = bc.seed_id left join blocks bl on bl.id = bc.block_id
                               where bc.batch_id = b.id and bc.held_at_cycle is null),
                     'cycles_done', (select count(*) from cycles where batch_id = b.id and status = 'completed'),
                     'last_cycle', (select jsonb_build_object('cycle_no', lc.cycle_no, 'is_final', lc.is_final, 'end_at', lc.end_at,
                                       'chocolate', (select jsonb_build_object('chocolate_no', chocolate_no, 'weight', current_weight, 'length', length,
                                                     'width', width, 'height', height, 'status', status,
                                                     'faced', exists (select 1 from piece_events e where e.piece_id = lc.output_chocolate_id and e.event_type = 'faced' and e.at >= lc.end_at))
                                                   from chocolates where id = lc.output_chocolate_id),
                                       'final_heights', (select jsonb_object_agg(bc.cell_no::text, ch.final_height) from cycle_cell_heights ch
                                                          join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = lc.id))
                                    from cycles lc where lc.batch_id = b.id and lc.status = 'completed' order by lc.cycle_no desc limit 1))
                  from batches b where b.id = s.batch_id),
        'cycle', (select jsonb_build_object('id', c.id, 'cycle_no', c.cycle_no, 'run_no', c.run_no, 'start_at', c.start_at, 'input_type', c.input_type,
                     'start_heights', (select jsonb_object_agg(bc.cell_no::text, ch.start_height) from cycle_cell_heights ch
                                        join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = c.id),
                     'weight_entering', case when c.input_type = 'batch' then (select sum(start_weight) from batch_cells where batch_id = c.batch_id)
                                             else (select coalesce(current_weight, weight) from chocolates where id = c.input_chocolate_id) end)
                  from cycles c where c.id = s.cycle_id),
        'runs_this_month', (select count(*) from cycles c where c.machine_id = m.id
                              and date_trunc('month', c.start_at at time zone 'Asia/Kolkata') = date_trunc('month', now() at time zone 'Asia/Kolkata')),
        'last_reading', (select to_jsonb(r) - 'created_by' - 'updated_by' - 'device_id' - 'kodllin_id' - 'deleted_at'
                         from readings r where r.machine_id = m.id order by r.taken_at desc limit 1)
      ) order by m.sort_order, m.code)
      from machines m join machine_state s on s.machine_id = m.id left join areas a on a.id = m.area_id
      where m.deleted_at is null and m.site_id in (select visible_site_ids())), '[]'::jsonb),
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
                where mo.status = 'available' and mo.site_id in (select visible_site_ids())), '[]'::jsonb)
  )
$$;

-- cycle start: microscope (0022) + hold / add pieces (re-growth only)
create or replace function floor_cycle_start(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb := floor_cycle_start_core(p, p_at); cid uuid := (p->>'cycle_id')::uuid; c cycles; who uuid := nullif(p->>'microscope_by', '')::uuid;
        x jsonb; sd seeds; bl blocks; nextno int; nid uuid; h numeric;
begin
  select * into c from cycles where id = cid;
  if who is not null then update cycles set microscope_by = who, microscope_by_name = (select name from people where id = who) where id = cid; end if;
  if jsonb_array_length(coalesce(p->'hold', '[]'::jsonb)) + jsonb_array_length(coalesce(p->'add', '[]'::jsonb)) > 0 and c.cycle_no < 2 then
    raise exception 'HOLD_ADD_ONLY_FOR_REGROWTH'; end if;
  -- hold: out of this run and the next ones
  for x in select value from jsonb_array_elements(coalesce(p->'hold', '[]'::jsonb)) loop
    update batch_cells set held_at_cycle = c.cycle_no, hold_reason = nullif(x->>'reason', '')
     where batch_id = c.batch_id and cell_no = (x->>'cell_no')::int and held_at_cycle is null;
  end loop;
  delete from cycle_cell_heights h2 using batch_cells bc where h2.cycle_id = cid and bc.id = h2.cell_id and bc.held_at_cycle is not null;
  -- add: a free available seed/block into a free spot, next cell number
  for x in select value from jsonb_array_elements(coalesce(p->'add', '[]'::jsonb)) loop
    if exists (select 1 from batch_cells where batch_id = c.batch_id and held_at_cycle is null and row = (x->>'row')::int and col = (x->>'col')::int) then
      raise exception 'SPOT_TAKEN (row %, col %)', x->>'row', x->>'col'; end if;
    select coalesce(max(cell_no), 0) + 1 into nextno from batch_cells where batch_id = c.batch_id;
    if x->>'piece_type' = 'seed' then
      select * into sd from seeds where id = (x->>'piece_id')::uuid for update;
      if sd.id is null or sd.status <> 'available' then raise exception 'PIECE_NOT_AVAILABLE %', coalesce(sd.seed_no, x->>'piece_id'); end if;
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, seed_id, start_weight, start_length, start_width, start_height, added_at_cycle)
      values (c.batch_id, nextno, (x->>'row')::int, (x->>'col')::int, 'seed', sd.id, sd.weight, sd.length, sd.width, sd.height, c.cycle_no) returning id into nid;
      perform app_event('loaded'); update seeds set status = 'in_batch' where id = sd.id; perform app_event(null);
      h := sd.height;
    else
      select * into bl from blocks where id = (x->>'piece_id')::uuid for update;
      if bl.id is null or bl.status <> 'available' then raise exception 'PIECE_NOT_AVAILABLE %', coalesce(bl.block_no, x->>'piece_id'); end if;
      insert into batch_cells(batch_id, cell_no, row, col, piece_type, block_id, start_weight, start_length, start_width, start_height, added_at_cycle)
      values (c.batch_id, nextno, (x->>'row')::int, (x->>'col')::int, 'block', bl.id, bl.weight, bl.length, bl.width, bl.height, c.cycle_no) returning id into nid;
      perform app_event('loaded'); update blocks set status = 'in_batch' where id = bl.id; perform app_event(null);
      h := bl.height;
    end if;
    insert into cycle_cell_heights(cycle_id, cell_id, start_height) values (cid, nid, coalesce(jnum(x, 'start'), h));
  end loop;
  update batches set total_pieces = (select count(*) from batch_cells where batch_id = c.batch_id and held_at_cycle is null) where id = c.batch_id;
  return r;
end $$;
revoke all on function floor_cycle_start(jsonb, timestamptz) from public, anon, authenticated;

-- reading while running: only the sheet values + H2 are kept (gas recipe, pieces, size are not operator values)
create or replace function floor_reading_add_guard() returns trigger language plpgsql as $$
begin
  if new.record_type = 'hourly' and new.source <> 'plc' and new.kodllin_id is null then
    new.ch4 := null; new.o2 := null; new.n2 := null; new.ar := null; new.total_pcs := null; new.size := null;
  end if;
  return new;
end $$;
drop trigger if exists trg_reading_guard on readings;
create trigger trg_reading_guard before insert on readings for each row execute function floor_reading_add_guard();
