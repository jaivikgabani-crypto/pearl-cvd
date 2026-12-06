-- Pearl CVD · new batch number when the pieces in a batch change (owner 06-12-2026). Backward compatible:
-- batches.former_nos keeps the earlier numbers with the cycles they covered; cycles stay on the same batch and keep counting.
alter table batches add column if not exists former_nos jsonb not null default '[]'::jsonb;
create index if not exists batches_former_nos_idx on batches using gin (former_nos jsonb_path_ops);

CREATE OR REPLACE FUNCTION public.floor_cycle_start(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb := floor_cycle_start_core(p, p_at); cid uuid := (p->>'cycle_id')::uuid; c cycles; who uuid := nullif(p->>'microscope_by', '')::uuid;
        x jsonb; sd seeds; bl blocks; nextno int; nid uuid; h numeric;
        bt batches; prev_id uuid; old_no text; new_no text; from_c int;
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
  -- new batch number when the pieces change (owner 06-12-2026): a piece added or taken out since the last cycle → next P number;
  -- the old number stays in former_nos with the cycles it covered. Only a re-arrangement of the same pieces keeps the number.
  if c.cycle_no >= 2 then
    select * into bt from batches where id = c.batch_id for update;
    select id into prev_id from cycles where batch_id = c.batch_id and status = 'completed' and cycle_no < c.cycle_no and deleted_at is null order by cycle_no desc limit 1;
    if prev_id is not null and exists (select 1 from cycle_cell_heights where cycle_id = prev_id)
       and not exists (select 1 from jsonb_array_elements(coalesce(bt.former_nos, '[]'::jsonb)) f where (f->>'at_cycle')::int = c.cycle_no)
       and (exists (select cell_id from cycle_cell_heights where cycle_id = prev_id except select cell_id from cycle_cell_heights where cycle_id = cid)
         or exists (select cell_id from cycle_cell_heights where cycle_id = cid except select cell_id from cycle_cell_heights where cycle_id = prev_id)) then
      old_no := bt.batch_no; new_no := 'P' || next_number('batch_no');
      from_c := coalesce((select max((f->>'at_cycle')::int) from jsonb_array_elements(coalesce(bt.former_nos, '[]'::jsonb)) f), 1);
      update batches set batch_no = new_no,
        former_nos = coalesce(former_nos, '[]'::jsonb) || jsonb_build_object('no', old_no, 'from_cycle', from_c, 'to_cycle', c.cycle_no - 1, 'at_cycle', c.cycle_no, 'at', p_at)
       where id = c.batch_id;
      r := r || jsonb_build_object('new_batch_no', new_no, 'old_batch_no', old_no);
    end if;
  end if;
  return r;
end $function$
;
revoke all on function floor_cycle_start(jsonb, timestamptz) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.floor_batch_json(p_batch uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object('id', b.id, 'batch_no', b.batch_no, 'former_nos', coalesce(b.former_nos, '[]'::jsonb), 'seed_size', b.seed_size, 'holder_size', b.holder_size,
     'recipe', (select name from recipes where id = b.recipe_id), 'moly_stacking_text', b.moly_stacking_text, 'status', b.status,
     'total_pieces', b.total_pieces, 'total_weight', b.total_weight, 'loaded_at', b.loaded_at,
     'machine', (select code from machines where id = b.machine_id),
     'cells', (select jsonb_agg(jsonb_build_object('cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col, 'piece_type', bc.piece_type,
                 'piece_no', coalesce(sd.seed_no, bl.block_no), 'start_weight', bc.start_weight, 'start_width', bc.start_width,
                 'start_height', bc.start_height, 'added_at_cycle', bc.added_at_cycle) order by bc.cell_no)
               from batch_cells bc left join seeds sd on sd.id = bc.seed_id left join blocks bl on bl.id = bc.block_id
               where bc.batch_id = b.id and bc.held_at_cycle is null),
     'cycles_done', (select count(*) from cycles where batch_id = b.id and status = 'completed'),
     'route', batch_route(b.id), 'now_heights', batch_now_heights(b.id),
     'last_cycle', (select jsonb_build_object('cycle_no', lc.cycle_no, 'is_final', lc.is_final, 'end_at', lc.end_at, 'output', lc.output_type, 'output_weight', lc.output_weight,
                       'machine', (select code from machines where id = lc.machine_id),
                       'chocolate', (select jsonb_build_object('id', id, 'chocolate_no', chocolate_no, 'weight', current_weight, 'length', length,
                                     'width', width, 'height', height, 'status', status,
                                     'faced', exists (select 1 from piece_events e where e.piece_id = lc.output_chocolate_id and e.event_type = 'faced' and e.at >= lc.end_at))
                                   from chocolates where id = lc.output_chocolate_id),
                       'final_heights', (select jsonb_object_agg(bc.cell_no::text, ch.final_height) from cycle_cell_heights ch
                                          join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = lc.id))
                    from cycles lc where lc.batch_id = b.id and lc.status = 'completed' order by lc.cycle_no desc limit 1))
  from batches b where b.id = p_batch
$function$
;
revoke all on function floor_batch_json(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.batch_detail(p_batch_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare b batches;
begin
  if not (can('machines.view') or can('stock.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  select * into b from batches where id = p_batch_id and site_id = any(array(select visible_site_ids())) and deleted_at is null;
  if b.id is null then return null; end if;
  return jsonb_build_object(
    'batch_id', b.id, 'batch_no', b.batch_no, 'former_nos', coalesce(b.former_nos, '[]'::jsonb), 'status', b.status, 'machine', (select code from machines where id = b.machine_id),
    'seed_size', b.seed_size, 'seed_make', b.seed_make, 'recipe', (select name from recipes where id = b.recipe_id),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object(
        'cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col, 'type', bc.piece_type, 'no', coalesce(s.seed_no, bl.block_no),
        'from_seed', (select coalesce(ss.short_code, ss.seed_no) from seeds ss where ss.id = bl.seed_id),
        'color', co.code, 'weight', bc.start_weight, 'start_height', bc.start_height,
        'height', coalesce((select h.final_height from cycle_cell_heights h join cycles c on c.id = h.cycle_id
                             where h.cell_id = bc.id and h.final_height is not null and c.deleted_at is null order by c.cycle_no desc limit 1), bc.start_height),
        'held', bc.held_at_cycle is not null) order by bc.cell_no)
      from batch_cells bc left join seeds s on s.id = bc.seed_id left join blocks bl on bl.id = bc.block_id
      left join colors co on co.id = coalesce(s.color_id, bl.color_id)
      where bc.batch_id = b.id), '[]'::jsonb),
    'photos', coalesce((select jsonb_agg(jsonb_build_object('id', ph.id, 'path', ph.storage_path, 'kind', ph.kind, 'cycle_no', c.cycle_no, 'taken_at', ph.taken_at) order by ph.taken_at desc)
      from photos ph join cycles c on c.id = ph.entity_id
      where ph.entity_type = 'cycle' and c.batch_id = b.id and c.deleted_at is null), '[]'::jsonb));
end $function$
;
