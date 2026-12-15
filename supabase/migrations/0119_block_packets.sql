-- Packets (owner 15-12-2026): the separated blocks of one chocolate are kept together in one packet. A packet is a storage box
-- with purpose 'packet' (number PKT-1, PKT-2 …): same label (PEARLBOX QR), scanning it lists every block inside with its
-- weight and height. Only blocks go in a packet (only chocolates in the other boxes). A block leaves its packet by itself
-- when it leaves the lab (issued to laser / polish / owner, consumed, scrapped) or when its batch starts growing again.
alter table storage_boxes drop constraint if exists storage_boxes_purpose_check;
alter table storage_boxes add constraint storage_boxes_purpose_check check (purpose in ('laser', 'final', 'any', 'packet'));
alter table blocks add column if not exists box_id uuid references storage_boxes(id);
alter table blocks add column if not exists last_box_id uuid references storage_boxes(id);
create index if not exists blocks_box_idx on blocks(box_id) where box_id is not null;

-- a block is in the lab while it is available, waiting in its batch, or finished
create or replace function block_leave_box() returns trigger language plpgsql as $$
begin
  if new.box_id is not null and new.status not in ('available', 'in_batch', 'finished') then new.last_box_id := new.box_id; new.box_id := null; end if;
  return new;
end $$;
drop trigger if exists blocks_leave_box on blocks;
create trigger blocks_leave_box before update of status, box_id on blocks for each row execute function block_leave_box();

-- its batch goes back into a machine: the blocks leave their packet
create or replace function cycle_blocks_leave_box() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update blocks k set last_box_id = k.box_id, box_id = null
    from batch_cells bc where bc.batch_id = new.batch_id and bc.block_id = k.id and bc.held_at_cycle is null and k.box_id is not null;
  return null;
end $$;
drop trigger if exists cycles_blocks_leave_box on cycles;
create trigger cycles_blocks_leave_box after insert or update of status on cycles
  for each row when (new.status = 'running' and new.batch_id is not null) execute function cycle_blocks_leave_box();

create or replace function box_create(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare bid uuid := coalesce(nullif(p->>'box_id', '')::uuid, gen_random_uuid()); b storage_boxes; site uuid; pur text := coalesce(nullif(p->>'purpose', ''), 'any');
begin
  select * into b from storage_boxes where id = bid;
  if b.id is not null then return jsonb_build_object('box_id', b.id, 'box_no', b.box_no, 'already', true); end if;
  site := coalesce(nullif(p->>'site_id', '')::uuid, (current_device()).site_id,
                   case when session_user in ('postgres', 'supabase_admin') then (select id from sites order by created_at limit 1) end);
  if site is null then raise exception 'NO_SITE'; end if;
  insert into storage_boxes(id, box_no, name, site_id, location_id, note, purpose, auto_fill, device_id)
  values (bid, case when pur = 'packet' then 'PKT-' || next_number('packet_no') else 'BOX-' || next_number('box_no') end,
          nullif(trim(p->>'name'), ''), site, nullif(p->>'location_id', '')::uuid, nullif(trim(p->>'note'), ''),
          pur, pur <> 'packet' and coalesce((p->>'auto_fill')::boolean, false), (current_device()).id)
  returning * into b;
  -- made with its blocks in one go (from a chocolate / batch): put them in now
  if jsonb_array_length(coalesce(p->'block_ids', '[]'::jsonb)) > 0 then perform box_put(jsonb_build_object('box_id', b.id, 'block_ids', p->'block_ids'), p_at); end if;
  return jsonb_build_object('box_id', b.id, 'box_no', b.box_no);
end $$;

create or replace function box_put(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b storage_boxes; ids uuid[]; kids uuid[]; bad text; n int; m int := 0;
begin
  select * into b from storage_boxes where id = (p->>'box_id')::uuid;
  if b.id is null then raise exception 'UNKNOWN_BOX'; end if;
  ids := array(select (x)::uuid from jsonb_array_elements_text(coalesce(p->'chocolate_ids', '[]'::jsonb)) x);
  kids := array(select (x)::uuid from jsonb_array_elements_text(coalesce(p->'block_ids', '[]'::jsonb)) x);
  if b.purpose = 'packet' and cardinality(ids) > 0 then raise exception 'ONLY_BLOCKS_GO_IN_A_PACKET %', b.box_no; end if;
  if b.purpose <> 'packet' and cardinality(kids) > 0 then raise exception 'BLOCKS_GO_IN_A_PACKET (not in %)', b.box_no; end if;
  select string_agg(chocolate_no, ', ') into bad from chocolates where id = any(ids) and (status <> 'available' or site_id <> b.site_id);
  if bad is not null then raise exception 'NOT_IN_STOCK %', bad; end if;
  select string_agg(chocolate_no || ' (' || box_misfit(b, id) || ')', ', ') into bad from chocolates where id = any(ids) and box_misfit(b, id) is not null;
  if bad is not null then raise exception 'DOES_NOT_FIT_BOX % %', b.box_no, bad; end if;
  select string_agg(block_no || ' (' || replace(status, '_', ' ') || ')', ', ') into bad from blocks
   where id = any(kids) and (status not in ('available', 'in_batch', 'finished') or site_id <> b.site_id or deleted_at is not null);
  if bad is not null then raise exception 'NOT_IN_THE_LAB %', bad; end if;
  update chocolates set box_id = b.id where id = any(ids) and box_id is distinct from b.id;
  get diagnostics n = row_count;
  update blocks set box_id = b.id where id = any(kids) and box_id is distinct from b.id;
  get diagnostics m = row_count;
  if b.location_id is not null then
    update chocolates set location_id = b.location_id where id = any(ids) and location_id is distinct from b.location_id;
    update blocks set location_id = b.location_id where id = any(kids) and location_id is distinct from b.location_id;
  end if;
  return jsonb_build_object('box_id', b.id, 'box_no', b.box_no, 'moved', n + m,
    'in_box', (select count(*) from chocolates where box_id = b.id) + (select count(*) from blocks where box_id = b.id));
end $$;

create or replace function box_take(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int; m int;
begin
  update chocolates set box_id = null where box_id is not null
     and id = any(array(select (x)::uuid from jsonb_array_elements_text(coalesce(p->'chocolate_ids', '[]'::jsonb)) x));
  get diagnostics n = row_count;
  update blocks set last_box_id = box_id, box_id = null where box_id is not null
     and id = any(array(select (x)::uuid from jsonb_array_elements_text(coalesce(p->'block_ids', '[]'::jsonb)) x));
  get diagnostics m = row_count;
  return jsonb_build_object('taken', n + m);
end $$;
revoke all on function box_create(jsonb, timestamptz), box_put(jsonb, timestamptz), box_take(jsonb, timestamptz) from public, anon, authenticated;

-- blocks in a packet are listed like the chocolates of a box (type 'block', one piece each, batch name as the run)
create or replace function box_board() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'box_no', b.box_no, 'name', b.name, 'location', l.name, 'location_id', b.location_id, 'note', b.note,
    'purpose', b.purpose, 'auto_fill', b.auto_fill,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'no', c.chocolate_no, 'code', c.short_code, 'weight', coalesce(c.current_weight, c.weight),
        'pcs', c.total_pieces, 'height', c.height, 'color', (select code from colors where id = c.color_id),
        'run', y.run_no, 'machine', (select code from machines where id = y.machine_id), 'ended', y.end_at, 'final', coalesce(y.is_final, false),
        'misfit', box_misfit(b, c.id)) order by c.chocolate_no)
      from chocolates c left join cycles y on y.id = c.origin_cycle_id where c.box_id = b.id), '[]'::jsonb)
      || coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'type', 'block', 'no', k.block_no, 'code', k.short_code, 'weight', k.weight,
        'pcs', 1, 'height', k.height, 'color', (select code from colors where id = k.color_id), 'status', k.status,
        'run', batch_ident(bc.batch_id), 'machine', (select m.code from batches bt join machines m on m.id = bt.ident_machine_id where bt.id = bc.batch_id),
        'cell', bc.cell_no) order by bc.cell_no nulls last, k.block_no)
      from blocks k left join lateral (select x.batch_id, x.cell_no from batch_cells x where x.block_id = k.id order by x.created_at desc limit 1) bc on true
      where k.box_id = b.id), '[]'::jsonb))
    order by b.purpose = 'packet', length(b.box_no), b.box_no), '[]'::jsonb)
  from storage_boxes b left join stock_locations l on l.id = b.location_id
  where b.active and b.site_id = any(array(select visible_site_ids()))
$$;
revoke all on function box_board() from public, anon; grant execute on function box_board() to authenticated;

-- scanned / typed codes → blocks in the lab. A block (B22407, its barcode or label), a chocolate (C1073 / CH_1073:
-- the blocks it was separated into) or a batch (P1091: its blocks). Each with the packet it is in now.
create or replace function packet_find(p_codes text[]) returns jsonb
language sql stable security definer set search_path = public as $$
  with q as (select distinct upper(trim(x)) c from unnest(p_codes) x where trim(x) <> ''),
  hit as (
    select q.c, k.id from q join blocks k on upper(k.block_no) = q.c or upper(k.short_code) = q.c or k.barcode = q.c
    union all
    select q.c, bc.block_id from q join chocolates ch on upper(ch.chocolate_no) = q.c or upper(ch.short_code) = q.c
      join batch_cells bc on bc.batch_id = ch.batch_id and bc.block_id is not null and bc.held_at_cycle is null
    union all
    select q.c, bc.block_id from q join batches bt on upper(bt.batch_no) = q.c
      join batch_cells bc on bc.batch_id = bt.id and bc.block_id is not null and bc.held_at_cycle is null)
  select jsonb_build_object(
    'blocks', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'no', k.block_no, 'code', k.short_code, 'weight', k.weight, 'height', k.height,
        'status', k.status, 'in_lab', k.status in ('available', 'in_batch', 'finished'),
        'box_no', (select box_no from storage_boxes where id = k.box_id),
        'run', (select batch_ident(x.batch_id) from batch_cells x where x.block_id = k.id order by x.created_at desc limit 1)) order by k.block_no)
      from blocks k where k.id in (select id from hit) and k.deleted_at is null and k.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'missing', coalesce((select jsonb_agg(q.c) from q where not exists (select 1 from hit where hit.c = q.c)), '[]'::jsonb))
$$;
revoke all on function packet_find(text[]) from public, anon; grant execute on function packet_find(text[]) to authenticated;
