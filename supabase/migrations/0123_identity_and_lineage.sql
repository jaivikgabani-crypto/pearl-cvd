-- 0123 (redesign plan phase 2, owner OK 16-12-2026): "Machine · Run Name" (e.g. PE04 · MAY01-26) is how the company knows every piece,
-- packet and job. The stock list, the laser / polish lists and the piece page carry it, and a chocolate shows the blocks separated
-- from it. Read-only functions only; no table changes. Safe to run again.

-- machine + run of a batch: its own name for life (0103), else the machine it is on now; an old Kodllin batch without a run name
-- keeps its batch no. as the run (0103: "old Kodllin batches without a run name keep their batch no.")
create or replace function public.batch_name_json(p_batch uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('machine', (select code from machines where id = coalesce(b.ident_machine_id, b.machine_id)), 'run', coalesce(b.ident_run, b.batch_no))
    from batches b where b.id = p_batch
$$;

-- the batch a piece grew in last: a chocolate's own batch; a block: its chocolate's batch, else the last batch it (or its seed) sat in;
-- a seed: the batch it was sliced from, else the last batch it sat in
create or replace function public.piece_batch(p_type text, p_id uuid) returns uuid language sql stable security definer set search_path = public as $$
  select case p_type
    when 'chocolate' then (select batch_id from chocolates where id = p_id)
    when 'block' then coalesce(
        (select ch.batch_id from blocks b join chocolates ch on ch.id = b.chocolate_id where b.id = p_id),
        (select bc.batch_id from batch_cells bc where bc.block_id = p_id and bc.deleted_at is null order by bc.created_at desc limit 1),
        (select bc.batch_id from blocks b join batch_cells bc on bc.seed_id = b.seed_id where b.id = p_id and bc.deleted_at is null order by bc.created_at desc limit 1))
    when 'seed' then coalesce(
        (select from_batch_id from seeds where id = p_id),
        (select bc.batch_id from batch_cells bc where bc.seed_id = p_id and bc.deleted_at is null order by bc.created_at desc limit 1)) end
$$;
-- a piece's name is the one on its printed label (piece_label_info, owner 10-12-2026): the machine + run of the cycle it last grew in
-- (a chocolate: the cycle it came out of); a batch without cycles falls back to the batch's own name
create or replace function public.batch_last_name_json(p_batch uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('machine', m.code, 'run', coalesce(c.run_no, b.ident_run, b.batch_no))
                     from cycles c join batches b on b.id = c.batch_id left join machines m on m.id = coalesce(c.machine_id, b.ident_machine_id, b.machine_id)
                    where c.batch_id = p_batch and c.deleted_at is null order by c.cycle_no desc limit 1), batch_name_json(p_batch))
$$;
create or replace function public.piece_name_json(p_type text, p_id uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(
    (select jsonb_build_object('machine', m.code, 'run', c.run_no) from chocolates ch join cycles c on c.id = ch.origin_cycle_id
       left join machines m on m.id = c.machine_id where p_type = 'chocolate' and ch.id = p_id and c.run_no is not null),
    batch_last_name_json(piece_batch(p_type, p_id)))
$$;
-- the distinct names of a set of pieces (a laser or polish job): [{machine, run}, …]
create or replace function public.names_of(p_names jsonb) returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(distinct n) filter (where n is not null and (n->>'machine' is not null or n->>'run' is not null)), '[]'::jsonb)
    from jsonb_array_elements(coalesce(p_names, '[]'::jsonb)) n
$$;

-- 1. stock list for the pickers: machine (index 8) and run (index 9), as on the label (last cycle), on every seed, block and finished block, so pickers can show and
-- search "PE04 May 01" offline. Blocks get null at index 7 (seeds keep their origin text there). Same lookups as piece_batch, inlined
-- (0100: no per-row function calls in this list; the lookups use the batch_cells block / seed indexes).
create or replace function floor_pieces() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'seeds', coalesce((select jsonb_agg(jsonb_build_array(s.id, s.seed_no, s.barcode, s.weight, s.length, s.width, s.height,
                         case when s.origin = 'slice' then 'Sliced from block ' || coalesce(bl.block_no, '?') || coalesce(' · ' || bt.batch_no, '')
                                || coalesce(' (' || rc.name || ')', '')
                              when rec.found then 'Seed removed from block ' || coalesce(rec.block_no, '?') end,
                         nm.machine, nm.run))
                       from seeds s
                       left join blocks bl on bl.id = s.from_block_id
                       left join batches bt on bt.id = s.from_batch_id
                       left join recipes rc on rc.id = bt.recipe_id
                       left join lateral (
                         select true as found, (select ib.block_no from laser_job_outputs o2 join laser_job_inputs i on i.id = o2.input_id
                                                 join blocks ib on ib.id = i.piece_id
                                                 where o2.piece_type = 'seed' and o2.piece_id = s.id and o2.role = 'recovered_seed'
                                                 order by o2.id desc limit 1) as block_no
                         from laser_job_outputs o where o.piece_type = 'seed' and o.piece_id = s.id and o.role = 'recovered_seed' limit 1
                       ) rec on s.origin is distinct from 'slice'
                       left join lateral (
                         select m.code as machine, coalesce(lc.run_no, x.ident_run, x.batch_no) as run from batches x
                           left join lateral (select c.machine_id, c.run_no from cycles c where c.batch_id = x.id and c.deleted_at is null order by c.cycle_no desc limit 1) lc on true
                           left join machines m on m.id = coalesce(lc.machine_id, x.ident_machine_id, x.machine_id)
                          where x.id = coalesce(s.from_batch_id, (select bc.batch_id from batch_cells bc where bc.seed_id = s.id and bc.deleted_at is null
                                                                   order by bc.created_at desc limit 1))
                       ) nm on true
                       where s.status = 'available' and s.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'blocks', coalesce((select jsonb_agg(jsonb_build_array(b.id, b.block_no, b.barcode, b.weight, b.length, b.width, b.height, null, nm.machine, nm.run))
                        from blocks b
                        left join lateral (
                          select m.code as machine, coalesce(lc.run_no, x.ident_run, x.batch_no) as run from batches x
                           left join lateral (select c.machine_id, c.run_no from cycles c where c.batch_id = x.id and c.deleted_at is null order by c.cycle_no desc limit 1) lc on true
                           left join machines m on m.id = coalesce(lc.machine_id, x.ident_machine_id, x.machine_id)
                           where x.id = coalesce((select ch.batch_id from chocolates ch where ch.id = b.chocolate_id),
                                                 (select bc.batch_id from batch_cells bc where bc.block_id = b.id and bc.deleted_at is null order by bc.created_at desc limit 1),
                                                 (select bc.batch_id from batch_cells bc where bc.seed_id = b.seed_id and b.seed_id is not null and bc.deleted_at is null
                                                   order by bc.created_at desc limit 1))
                        ) nm on true
                        where b.status = 'available' and b.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'finished', coalesce((select jsonb_agg(jsonb_build_array(b.id, b.block_no, b.barcode, b.weight, b.length, b.width, b.height, null, nm.machine, nm.run))
                          from blocks b
                          left join lateral (
                            select m.code as machine, coalesce(lc.run_no, x.ident_run, x.batch_no) as run from batches x
                           left join lateral (select c.machine_id, c.run_no from cycles c where c.batch_id = x.id and c.deleted_at is null order by c.cycle_no desc limit 1) lc on true
                           left join machines m on m.id = coalesce(lc.machine_id, x.ident_machine_id, x.machine_id)
                             where x.id = coalesce((select ch.batch_id from chocolates ch where ch.id = b.chocolate_id),
                                                   (select bc.batch_id from batch_cells bc where bc.block_id = b.id and bc.deleted_at is null order by bc.created_at desc limit 1),
                                                   (select bc.batch_id from batch_cells bc where bc.seed_id = b.seed_id and b.seed_id is not null and bc.deleted_at is null
                                                     order by bc.created_at desc limit 1))
                          ) nm on true
                          where b.status = 'finished' and b.site_id = any(array(select visible_site_ids()))), '[]'::jsonb))
$$;

-- 2. lineage: every step carries its machine + run and its packet; a chocolate shows the blocks separated from it
create or replace function lineage_step(p_type text, p_id uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case p_type
    when 'seed' then (select jsonb_build_object('type', 'seed', 'id', s.id, 'no', s.seed_no, 'code', s.short_code, 'weight', s.weight, 'status', s.status,
        'kind', o->>'kind', 'text', coalesce(o->>'text', ''),
        'batch_no', (select bt.batch_no from batch_cells bc join batches bt on bt.id = bc.batch_id where bc.seed_id = s.id order by bc.created_at desc limit 1),
        'machine', (select m.code from batch_cells bc join batches bt on bt.id = bc.batch_id join machines m on m.id = bt.machine_id where bc.seed_id = s.id order by bc.created_at desc limit 1),
        'lot', coalesce(s.lot_no, (select c.run_no from batch_cells bc join cycles c on c.batch_id = bc.batch_id where bc.seed_id = s.id and c.run_no is not null order by c.cycle_no limit 1)),
        'name', piece_name_json('seed', s.id), 'height', s.height)
      from seeds s cross join lateral seed_origin(s.id) o where s.id = p_id)
    when 'block' then (select jsonb_build_object('type', 'block', 'id', b.id, 'no', b.block_no, 'code', b.short_code, 'weight', b.weight, 'status', b.status, 'grow_count', b.grow_count,
        'batch_no', (select bt.batch_no from batch_cells bc join batches bt on bt.id = bc.batch_id where bc.block_id = b.id or (bc.seed_id = b.seed_id and b.seed_id is not null) order by bc.created_at desc limit 1),
        'machine', (select m.code from batch_cells bc join batches bt on bt.id = bc.batch_id join machines m on m.id = bt.machine_id where bc.block_id = b.id or (bc.seed_id = b.seed_id and b.seed_id is not null) order by bc.created_at desc limit 1),
        'lot', (select c.run_no from batch_cells bc join cycles c on c.batch_id = bc.batch_id where (bc.block_id = b.id or (bc.seed_id = b.seed_id and b.seed_id is not null)) and c.run_no is not null order by c.cycle_no desc limit 1),
        'name', piece_name_json('block', b.id), 'height', b.height,
        'packet', (select jsonb_build_object('id', x.id, 'no', x.box_no, 'purpose', x.purpose) from storage_boxes x where x.id = b.box_id))
      from blocks b where b.id = p_id)
    when 'chocolate' then (select jsonb_build_object('type', 'chocolate', 'id', ch.id, 'no', ch.chocolate_no, 'code', ch.short_code, 'weight', coalesce(ch.current_weight, ch.weight),
        'status', ch.status, 'batch_no', (select batch_no from batches where id = ch.batch_id), 'name', piece_name_json('chocolate', ch.id), 'height', ch.height,
        'packet', (select jsonb_build_object('id', x.id, 'no', x.box_no, 'purpose', x.purpose) from storage_boxes x where x.id = ch.box_id))
      from chocolates ch where ch.id = p_id) end
$$;

create or replace function piece_lineage_core(p_type text, p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare back jsonb := '[]'::jsonb; fwd jsonb := '[]'::jsonb; t text := p_type; i uuid := p_id; n int := 0; nxt uuid;
begin
  -- back to the first seed (at most 20 steps; a loop in bad data stops there). A chocolate is its own start.
  while i is not null and n < 20 loop
    back := back || jsonb_build_array(lineage_step(t, i)); n := n + 1;
    if t = 'block' then
      select coalesce(seed_id, parent_block_id), case when seed_id is not null then 'seed' else 'block' end into nxt, t from blocks where id = i;
    elsif t = 'seed' then
      select from_block_id into nxt from seeds where id = i and origin = 'slice'; t := 'block';
    else nxt := null;
    end if;
    i := nxt;
  end loop;
  -- forward: everything that came from it, with its depth (at most 12 levels); a chocolate's separated blocks are its first level
  with recursive tree(type, id, depth) as (
      select p_type, p_id, 0
    union all
      select k.type, k.id, tr.depth + 1 from tree tr
      cross join lateral (
        select 'block'::text type, b.id from blocks b where tr.type = 'chocolate' and b.chocolate_id = tr.id and b.deleted_at is null
        union all select 'block', b.id from blocks b where tr.type = 'seed' and b.seed_id = tr.id and b.deleted_at is null
        union all select 'block', b.id from blocks b where tr.type = 'block' and b.parent_block_id = tr.id and b.deleted_at is null
        union all select 'seed', s.id from seeds s where tr.type = 'block' and s.from_block_id = tr.id and s.deleted_at is null) k
      where tr.depth < 12)
  select coalesce(jsonb_agg(lineage_step(type, id) || jsonb_build_object('depth', depth) order by depth, type desc, id), '[]'::jsonb) into fwd
    from tree where depth > 0;
  return jsonb_build_object('back', back, 'forward', fwd);
end $$;

create or replace function piece_lineage(p_query text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if;
  r := piece_history_v2(p_query);
  if r is null or r->>'type' not in ('seed', 'block', 'chocolate') then return null; end if;
  return piece_lineage_core(r->>'type', (r->'piece'->>'id')::uuid);
end $$;

-- 3. jobs carry the names of their pieces: polish board (also stock / packet jobs without a batch), laser loss report, laser register
create or replace function public.polish_job_json(p_job uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', j.id, 'job_no', j.job_no, 'batch_id', j.batch_id, 'batch_no', b.batch_no, 'after_cycle', j.after_cycle, 'sides', j.sides, 'side', coalesce(j.side, case when j.sides = 2 then 'both' else 'growth' end),
    'sides_text', polish_sides_text(j.id), 'status', j.status, 'issued_at', j.issued_at, 'received_at', j.received_at, 'notes', j.notes,
    'to', (select name from people where id = j.issued_to), 'by', (select name from people where id = j.issued_by),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object('cell_no', pp.cell_no, 'type', pp.piece_type, 'piece_id', pp.piece_id, 'no', pp.piece_no,
        'code', coalesce((select short_code from seeds where id = pp.piece_id), (select short_code from blocks where id = pp.piece_id)),
        'sides', coalesce(pp.sides, j.sides), 'side', coalesce(pp.side, j.side, case when coalesce(pp.sides, j.sides) = 2 then 'both' else 'growth' end), 'before', pp.height_before, 'after', pp.height_after, 'held', pp.held, 'reason', pp.hold_reason) order by pp.cell_no)
      from polish_job_pieces pp where pp.job_id = j.id), '[]'::jsonb),
    'names', case when j.batch_id is not null then names_of(jsonb_build_array(batch_name_json(j.batch_id)))
                  else names_of((select jsonb_agg(piece_name_json(pp.piece_type, pp.piece_id)) from polish_job_pieces pp where pp.job_id = j.id)) end)
  from polish_jobs j left join batches b on b.id = j.batch_id where j.id = p_job
$$;

create or replace function public.laser_job_names(p_job uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select names_of((select jsonb_agg(piece_name_json(i.piece_type, i.piece_id)) from laser_job_inputs i where i.job_id = p_job))
$$;

create or replace function public.laser_loss_report_core(p_from date, p_to date) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('job_no', j.job_no, 'operation', j.operation, 'status', j.status, 'issued_at', j.issued_at, 'received_at', j.received_at,
              'to', coalesce((select name from people where id = j.issued_to_person), (select name from parties where id = j.issued_to_party)),
              'outside', j.issued_to_party is not null, 'pieces', (select count(*) from laser_job_inputs where job_id = j.id and status <> 'cancelled'),
              'in', j.input_weight, 'out', j.output_weight, 'loss', j.loss_weight, 'loss_pct', j.loss_pct, 'charge', j.charge, 'challan_no', j.challan_no,
              'names', laser_job_names(j.id)) order by j.issued_at desc)
            from laser_jobs j where j.site_id = any(array(select visible_site_ids())) and j.issued_at::date between p_from and p_to and j.status <> 'cancelled'), '[]'::jsonb),
    'by_group', coalesce((select jsonb_agg(g) from (
        select jsonb_build_object('operation', j.operation, 'to', coalesce(pp.name, pa.name), 'piece_type', i.piece_type,
               'pieces', count(*), 'in', round(sum(i.issue_weight), 3),
               'out', round(sum((select coalesce(sum(o.weight), 0) from laser_job_outputs o where o.input_id = i.id)), 3)) g
        from laser_jobs j join laser_job_inputs i on i.job_id = j.id and i.status = 'received'
        left join people pp on pp.id = j.issued_to_person left join parties pa on pa.id = j.issued_to_party
        where j.site_id = any(array(select visible_site_ids())) and j.issued_at::date between p_from and p_to
        group by j.operation, coalesce(pp.name, pa.name), i.piece_type) q), '[]'::jsonb))
$$;

create or replace function public.laser_register(p_days integer default 30) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (can('laser.view') or can('reports.view')) then raise exception 'NOT_ALLOWED: laser'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', j.id, 'job_no', j.job_no, 'issued_at', j.issued_at, 'operation', j.operation, 'processes', to_jsonb(j.processes), 'status', j.status,
      'lab_out', (select name from people where id = j.issued_by), 'laser_in', coalesce((select name from people where id = j.taken_by), (select name from parties where id = j.issued_to_party)),
      'to', coalesce((select name from people where id = j.issued_to_person), (select name from parties where id = j.issued_to_party)), 'outside', j.issued_to_party is not null,
      'pcs', (select count(*) from laser_job_inputs i where i.job_id = j.id),
      'names', laser_job_names(j.id),
      'lots', (select jsonb_agg(jsonb_build_object('piece_no', i.piece_no, 'piece_type', i.piece_type, 'status', i.status, 'received_at', i.received_at,
                 'lot', case when i.piece_type = 'chocolate' then (select coalesce(c.run_no, c.kodllin_job_no, b.batch_no) from chocolates ch join batches b on b.id = ch.batch_id
                                                                    left join cycles c on c.output_chocolate_id = ch.id where ch.id = i.piece_id limit 1) end,
                 'lot_pcs', case when i.piece_type = 'chocolate' then (select count(*) from chocolates ch join batch_cells bc on bc.batch_id = ch.batch_id where ch.id = i.piece_id) end,
                 'laser_out', (select name from people where id = i.returned_by), 'lab_in', (select name from people where id = i.received_by)) order by i.piece_no)
               from laser_job_inputs i where i.job_id = j.id)
    ) order by j.issued_at desc) from laser_jobs j
    where j.site_id = any(array(select visible_site_ids())) and j.issued_at > now() - make_interval(days => greatest(1, least(p_days, 400)))), '[]'::jsonb);
end $$;

-- helpers are internal: only the app's own functions (security definer) call them
revoke all on function batch_name_json(uuid), batch_last_name_json(uuid), piece_batch(text, uuid), piece_name_json(text, uuid), laser_job_names(uuid) from public, anon, authenticated;
revoke all on function lineage_step(text, uuid), piece_lineage_core(text, uuid) from public, anon, authenticated;
