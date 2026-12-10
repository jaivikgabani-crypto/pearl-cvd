-- 0103 (owner 10-12-2026, "the batch chocolate is identified by the machine number and the run name only"): every batch carries
-- its name for life = the machine it first ran on + that run's name, e.g. PE01 MAY01-26. The current machine is shown in front
-- by the app when it runs elsewhere (PE07 · PE01 MAY01-26), as on the floor today ("PE14/Nov01-26" running on PE17).
alter table batches add column if not exists ident_machine_id uuid references machines(id), add column if not exists ident_run text;
create index if not exists batches_ident_idx on batches (ident_machine_id, ident_run);

-- machine + run from a run name as written on a cycle: "NOV01-26" (this machine), "PE14/Nov01-26", "PE16/PE25/JUL02-26" (first = where it started)
create or replace function public.run_ident(p_run text, p_machine uuid, p_site uuid)
 returns table (machine_id uuid, run text) language sql stable set search_path to 'public' as $$
  select coalesce((select m.id from machines m where position('/' in p_run) > 0 and upper(m.code) = upper(trim(split_part(p_run, '/', 1)))
                     and m.site_id = p_site and m.deleted_at is null limit 1), p_machine),
         upper(trim(regexp_replace(p_run, '^.*/', '')))
  where nullif(trim(regexp_replace(coalesce(p_run, ''), '^.*/', '')), '') is not null
$$;

-- backfill from each batch's FIRST cycle (old Kodllin batches without a run name keep their batch no.)
update batches b set ident_machine_id = ri.machine_id, ident_run = ri.run
  from (select distinct on (c.batch_id) c.batch_id, c.machine_id, c.run_no from cycles c where c.deleted_at is null
        order by c.batch_id, c.cycle_no, c.start_at) fc
  cross join lateral run_ident(fc.run_no, fc.machine_id, (select site_id from batches where id = fc.batch_id)) ri
 where fc.batch_id = b.id and b.ident_run is null;

-- "PE01 MAY01-26", for search and labels
create or replace function public.batch_ident(p_batch uuid) returns text language sql stable set search_path to 'public' as $$
  select (select code from machines where id = b.ident_machine_id) || ' ' || b.ident_run from batches b where b.id = p_batch and b.ident_run is not null
$$;

-- make a batch: the machine picked (or the one it is loaded on) + the run name filled in
CREATE OR REPLACE FUNCTION public.floor_batch_load(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb := floor_batch_load_main(p, p_at); bid uuid := (r->>'batch_id')::uuid;
        mid uuid := coalesce(nullif(p->>'machine_id', '')::uuid, nullif(p->>'ident_machine_id', '')::uuid);
        run text := upper(trim(coalesce(p->>'ident_run', '')));
begin
  perform floor_add_photos(p->'photos', (select site_id from batches where id = bid), 'batch', bid, 'plotting');
  if run <> '' and mid is not null then
    update batches b set ident_machine_id = mid, ident_run = run
     where b.id = bid and b.ident_run is null and exists (select 1 from machines m where m.id = mid and m.site_id = b.site_id and m.deleted_at is null);
  end if;
  return r;
end $function$;

-- start a cycle: a batch without a name takes it from its first cycle; a first cycle without a run name takes the batch's
CREATE OR REPLACE FUNCTION public.floor_cycle_start(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare bid uuid; cid text := coalesce(p->>'cycle_id', ''); ph jsonb; r jsonb; c cycles; b batches;
begin
  if jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) = 0 then
    bid := coalesce(nullif(p->>'batch_id', '')::uuid, (select batch_id from machine_state where machine_id = nullif(p->>'machine_id', '')::uuid));
    if bid is not null and not exists (select 1 from cycles where batch_id = bid) then
      -- the batch's plotting photo, as the photo of its first cycle (same file, its own row; id fixed per cycle so a retry adds nothing)
      select coalesce(jsonb_agg(jsonb_build_object('id', md5(cid || ph2.id::text)::uuid, 'path', ph2.storage_path, 'kind', 'plotting', 'taken_at', ph2.taken_at)), '[]'::jsonb) into ph
        from photos ph2 where ph2.entity_type = 'batch' and ph2.entity_id = bid and ph2.kind = 'plotting' and ph2.deleted_at is null;
      if jsonb_array_length(ph) > 0 then p := p || jsonb_build_object('photos', ph); end if;
    end if;
  end if;
  r := floor_cycle_start_main(p, p_at);
  select * into c from cycles where id = nullif(cid, '')::uuid;
  if c.id is not null and c.batch_id is not null
     and not exists (select 1 from cycles x where x.batch_id = c.batch_id and x.deleted_at is null and x.id <> c.id and x.cycle_no < c.cycle_no) then
    select * into b from batches where id = c.batch_id;
    if b.ident_run is null and nullif(trim(c.run_no), '') is not null then
      update batches set (ident_machine_id, ident_run) = (select ri.machine_id, ri.run from run_ident(c.run_no, c.machine_id, b.site_id) ri) where id = b.id;
    elsif b.ident_run is not null and nullif(trim(c.run_no), '') is null then
      update cycles set run_no = case when b.ident_machine_id = c.machine_id then b.ident_run
                                      else (select code from machines where id = b.ident_machine_id) || '/' || b.ident_run end where id = c.id;
    end if;
  end if;
  return r;
end $function$;

-- the batch's name on every batch shown in the app (floor_batch_json as in 0102, plpgsql; only the two name fields added)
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
     'total_pieces', b.total_pieces, 'total_weight', b.total_weight, 'loaded_at', b.loaded_at,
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

-- the suggested run no. also counts batches already named for that machine this month (not started yet)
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
                     'weight_entering', case when c.input_type = 'batch' then (select sum(start_weight) from batch_cells where batch_id = c.batch_id)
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

-- the batch page shows the name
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
    'batch_id', b.id, 'batch_no', b.batch_no, 'ident_machine', (select code from machines where id = b.ident_machine_id), 'ident_run', b.ident_run, 'former_nos', coalesce(b.former_nos, '[]'::jsonb), 'status', b.status, 'machine', (select code from machines where id = b.machine_id),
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
end $function$;

-- name shown with a cycle's chocolate (Laser): the batch's name, its first machine in front when this cycle ran elsewhere
-- ("PE01/MAY01-26" next to machine PE07, shown PE07 · PE01 May 01); a batch without a name keeps the cycle's run name / Kodllin job no.
create or replace function public.cycle_batch_name(p_cycle uuid) returns text language sql stable set search_path to 'public' as $$
  select case when b.ident_run is null then coalesce(c.run_no, c.kodllin_job_no)
              when b.ident_machine_id = c.machine_id then b.ident_run
              else (select code from machines where id = b.ident_machine_id) || '/' || b.ident_run end
    from cycles c left join batches b on b.id = c.batch_id where c.id = p_cycle
$$;

-- Laser: every chocolate shows the batch's name (laser_snapshot as in 0096, only the run name changed)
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

-- result sheet: find a batch by its name too (batch_result as before, plus the name lookup and the name in the answer)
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
        'initial_wt', case when c.cycle_no = 1 or c.input_type = 'batch' then (select sum(start_weight) from batch_cells where batch_id = b.id)
                      else coalesce((select e.weight from piece_events e where e.piece_id = c.input_chocolate_id and e.event_type = 'faced' and e.weight > 0 and e.at <= c.start_at order by e.at desc limit 1),
                                    (select ch.weight from cycles pc join chocolates ch on ch.id = pc.output_chocolate_id where pc.batch_id = b.id and pc.cycle_no = c.cycle_no - 1),
                                    (select weight from chocolates where id = c.input_chocolate_id)) end,
        'final_wt', (select weight from chocolates where id = c.output_chocolate_id), 'chocolate_no', (select chocolate_no from chocolates where id = c.output_chocolate_id),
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
