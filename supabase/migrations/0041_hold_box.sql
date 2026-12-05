-- Pearl CVD · Hold pieces box + piece growth (owner 03/05-12-2026)
-- Pieces held at cycle start, at the laser or at polish (defect, or height not suited) are kept in a box named "Hold pieces".
-- From the box a piece goes back to stock (available, with its latest height), is scrapped, or goes back into its batch (if that batch is waiting).
-- piece_growth: the piece's own height in every cycle it ran, for the piece page. Backward compatible: new columns / functions / kinds only.

alter table batch_cells add column if not exists released_at timestamptz, add column if not exists released_to text;

insert into permissions(code, label, grp, sort_order) values ('hold.manage', 'Release / scrap held pieces', 'Stock', 33) on conflict (code) do nothing;
insert into role_permissions(role, code) select r::app_role, 'hold.manage' from unnest(array['admin','supervisor']) r on conflict do nothing;

-- latest known height of a batch piece: last laser / polish / hold record, else its last final height, else its loading height
create or replace function cell_latest_height(p_cell uuid) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(
    (select e.height from piece_events e join batch_cells bc on bc.id = p_cell
      where e.piece_id = coalesce(bc.seed_id, bc.block_id) and e.batch_id = bc.batch_id and e.event_type in ('held','polished','separated') and e.height is not null
      order by e.at desc limit 1),
    (select ch.final_height from cycle_cell_heights ch join cycles c on c.id = ch.cycle_id where ch.cell_id = p_cell and ch.final_height is not null order by c.cycle_no desc limit 1),
    (select start_height from batch_cells where id = p_cell))
$$;

create or replace function hold_box() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (can('stock.view') or can('machines.view')) then raise exception 'NOT_ALLOWED: hold box'; end if;
  return coalesce((select jsonb_agg(x order by x->>'held_at' desc) from (
    select jsonb_build_object('cell_id', bc.id, 'batch_id', b.id, 'batch_no', b.batch_no, 'cell_no', bc.cell_no, 'piece_type', bc.piece_type,
      'piece_id', coalesce(bc.seed_id, bc.block_id), 'piece_no', coalesce(s.seed_no, k.block_no), 'code', coalesce(s.short_code, k.short_code),
      'reason', bc.hold_reason, 'held_at_cycle', bc.held_at_cycle,
      'held_at', coalesce((select max(e.at) from piece_events e where e.piece_id = coalesce(bc.seed_id, bc.block_id) and e.batch_id = b.id and e.event_type = 'held'),
                          (select start_at from cycles where batch_id = b.id and cycle_no = bc.held_at_cycle limit 1), bc.updated_at),
      'height', cell_latest_height(bc.id), 'weight', coalesce(k.weight, bc.start_weight), 'length', coalesce(k.length, s.length), 'width', coalesce(k.width, s.width),
      -- back into its batch only while the batch waits between cycles
      'batch_waiting', b.status in ('loaded','growing') and not exists (select 1 from cycles c where c.batch_id = b.id and c.status = 'running')) x
    from batch_cells bc join batches b on b.id = bc.batch_id
    left join seeds s on s.id = bc.seed_id left join blocks k on k.id = bc.block_id
    where bc.held_at_cycle is not null and bc.released_at is null and b.deleted_at is null and b.site_id in (select visible_site_ids())) z), '[]'::jsonb);
end $$;
revoke all on function hold_box(), cell_latest_height(uuid) from public, anon;
grant execute on function hold_box() to authenticated;

create or replace function hold_cell(p jsonb) returns batch_cells language plpgsql security definer set search_path = public as $$
declare bc batch_cells;
begin
  select * into bc from batch_cells where id = (p->>'cell_id')::uuid for update;
  if bc.id is null or (select site_id from batches where id = bc.batch_id) not in (select visible_site_ids()) then raise exception 'UNKNOWN_PIECE'; end if;
  if bc.held_at_cycle is null then raise exception 'NOT_ON_HOLD'; end if;
  return bc;
end $$;

-- action: hold.release { cell_id, to: 'stock' | 'scrap' | 'batch', height?, reason? }
create or replace function hold_release(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare bc batch_cells; b batches; dest text := coalesce(p->>'to', 'stock'); h numeric; pid uuid; pno text; ptype text; note text;
begin
  select * into bc from batch_cells where id = (p->>'cell_id')::uuid;
  if bc.released_at is not null then return jsonb_build_object('cell_id', bc.id, 'already', bc.released_to); end if;   -- sent twice
  bc := hold_cell(p);
  select * into b from batches where id = bc.batch_id;
  pid := coalesce(bc.seed_id, bc.block_id); ptype := bc.piece_type;
  pno := coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id));
  h := coalesce(jnum(p, 'height'), cell_latest_height(bc.id));
  if dest = 'stock' then
    if ptype = 'seed' then update seeds set status = 'available', height = coalesce(h, height), grow_count = grow_count + case when exists (select 1 from cycle_cell_heights where cell_id = bc.id and final_height is not null) then 1 else 0 end where id = pid;
    else update blocks set status = 'available', height = coalesce(h, height), size_band_id = coalesce(band_for_height(h), size_band_id) where id = pid; end if;
    update batch_cells set released_at = p_at, released_to = 'stock' where id = bc.id;
    note := 'From the hold box back to stock (was in ' || coalesce(b.batch_no, 'batch') || ', cell ' || bc.cell_no || ')';
  elsif dest = 'scrap' then
    if coalesce(nullif(p->>'reason', ''), '') = '' then raise exception 'SCRAP_REASON_REQUIRED'; end if;
    if ptype = 'seed' then update seeds set status = 'scrapped', scrap_reason = p->>'reason' where id = pid;
    else update blocks set status = 'scrapped', scrap_reason = p->>'reason' where id = pid; end if;
    update batch_cells set released_at = p_at, released_to = 'scrap' where id = bc.id;
    note := 'Scrapped from the hold box: ' || (p->>'reason');
  elsif dest = 'batch' then
    if b.status not in ('loaded','growing') or exists (select 1 from cycles where batch_id = b.id and status = 'running') then raise exception 'BATCH_NOT_WAITING (only between cycles)'; end if;
    if exists (select 1 from batch_cells where batch_id = b.id and held_at_cycle is null and row = bc.row and col = bc.col) then raise exception 'SPOT_TAKEN (cell % is used by another piece)', bc.cell_no; end if;
    update batch_cells set held_at_cycle = null, hold_reason = null where id = bc.id;
    update batches set total_pieces = (select count(*) from batch_cells where batch_id = b.id and held_at_cycle is null) where id = b.id;
    note := 'From the hold box back into ' || coalesce(b.batch_no, 'its batch') || ', cell ' || bc.cell_no;
  else raise exception 'BAD_DESTINATION'; end if;
  insert into piece_events(piece_type, piece_id, piece_no, event_type, at, height, batch_id, site_id, note, person_id, ref_table, ref_id)
  values (ptype, pid, pno, case dest when 'scrap' then 'scrapped' when 'batch' then 'unheld' else 'released' end, p_at, h, b.id, b.site_id, note, current_person_id(), 'batch_cells', bc.id);
  return jsonb_build_object('cell_id', bc.id, 'to', dest, 'height', h);
end $$;
revoke all on function hold_release(jsonb, timestamptz), hold_cell(jsonb) from public, anon, authenticated;

-- the piece's own height in every cycle it ran (piece page)
create or replace function piece_growth(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('batch_no', b.batch_no, 'batch_id', b.id, 'cell_no', bc.cell_no, 'cycle_no', c.cycle_no,
      'machine', (select code from machines where id = c.machine_id), 'start_at', c.start_at, 'end_at', c.end_at, 'status', c.status, 'is_final', c.is_final,
      'output', c.output_type, 'start', ch.start_height, 'final', ch.final_height,
      'hours', round(extract(epoch from (coalesce(c.end_at, now()) - c.start_at)) / 3600, 1),
      'rate', case when ch.final_height > 0 and c.end_at > c.start_at then round((ch.final_height - ch.start_height) * 1000 / (extract(epoch from (c.end_at - c.start_at)) / 3600), 2) end)
      order by c.start_at)
    from batch_cells bc join batches b on b.id = bc.batch_id
    join cycle_cell_heights ch on ch.cell_id = bc.id join cycles c on c.id = ch.cycle_id
    where (bc.seed_id = p_id or bc.block_id = p_id) and b.site_id in (select visible_site_ids()) and c.deleted_at is null), '[]'::jsonb);
end $$;
revoke all on function piece_growth(uuid) from public, anon;
grant execute on function piece_growth(uuid) to authenticated;

create or replace function sync_required_permission(p_kind text) returns text language sql immutable as $$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle'
    when 'reading.add' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'machine.photos' then 'floor.photos'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work'
    when 'hold.release' then 'hold.manage' end $$;

create or replace function sync_apply_core(p_kind text, p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if p_kind = 'utility.add' then return utility_add(p, p_at); end if;
  if p_kind = 'laser.receive_separate' then return laser_receive_separate(p, p_at); end if;
  if p_kind = 'polish.issue' then return polish_issue(p, p_at); end if;
  if p_kind = 'polish.receive' then return polish_receive(p, p_at); end if;
  if p_kind = 'hold.release' then return hold_release(p, p_at); end if;
  return sync_apply_floor(p_kind, p, p_at);
end $$;
revoke all on function sync_apply_core(text, jsonb, timestamptz) from public, anon, authenticated;
