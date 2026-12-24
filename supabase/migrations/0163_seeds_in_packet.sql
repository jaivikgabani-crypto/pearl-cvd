-- 0163 (owner 24-12-2026): seeds can be kept in a packet with their blocks (PKT-21: 6 OK blocks + 2 OK seeds).
--  · seeds.box_id / last_box_id, as on blocks; only a packet holds seeds; a seed leaves by itself when it is loaded, issued, scrapped…
--  · box_board gets a separate "seeds" list per box: "items" is unchanged, so the laser / polish pickers never offer a seed as a block.
-- Safe to run twice. No data changes here.
alter table seeds add column if not exists box_id uuid references storage_boxes(id);
alter table seeds add column if not exists last_box_id uuid references storage_boxes(id);
create index if not exists seeds_box_idx on seeds(box_id) where box_id is not null;

create or replace function seed_leave_box() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.box_id is null then return new; end if;
  if new.status <> 'available' or new.deleted_at is not null then
    new.last_box_id := new.box_id; new.box_id := null;
  elsif new.box_id is distinct from old.box_id and not exists (select 1 from storage_boxes where id = new.box_id and purpose = 'packet' and active and site_id = new.site_id) then
    raise exception 'SEEDS_GO_IN_A_PACKET';
  end if;
  return new;
end $$;
drop trigger if exists seeds_leave_box on seeds;
create trigger seeds_leave_box before update of status, box_id, deleted_at on seeds for each row execute function seed_leave_box();

create or replace function box_board() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'box_no', b.box_no, 'name', b.name, 'location', l.name, 'location_id', b.location_id, 'note', b.note,
    'purpose', b.purpose, 'auto_fill', b.auto_fill, 'in_box_id', b.in_box_id, 'created_at', b.created_at, 'in_box_no', (select x.box_no from storage_boxes x where x.id = b.in_box_id),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'no', c.chocolate_no, 'code', c.short_code, 'weight', coalesce(c.current_weight, c.weight),
        'pcs', c.total_pieces, 'height', c.height, 'color', (select code from colors where id = c.color_id),
        'run', y.run_no, 'machine', (select code from machines where id = y.machine_id), 'ended', y.end_at, 'final', coalesce(y.is_final, false),
        'misfit', box_misfit(b, c.id)) order by c.chocolate_no)
      from chocolates c left join cycles y on y.id = c.origin_cycle_id where c.box_id = b.id), '[]'::jsonb)
      || coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'type', 'block', 'no', k.block_no, 'code', k.short_code, 'weight', k.weight,
        'pcs', 1, 'height', k.height, 'color', (select code from colors where id = k.color_id), 'status', k.status,
        'run', batch_ident(bc.batch_id), 'machine', (select m.code from batches bt join machines m on m.id = bt.ident_machine_id where bt.id = bc.batch_id),
        'cell', bc.cell_no, 'length', k.length, 'width', k.width) order by bc.cell_no nulls last, k.block_no)
      from blocks k left join lateral (select x.batch_id, x.cell_no from batch_cells x where x.block_id = k.id order by x.created_at desc limit 1) bc on true
      where k.box_id = b.id), '[]'::jsonb),
    'seeds', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'type', 'seed', 'no', s.seed_no, 'code', s.short_code, 'weight', s.weight,
        'pcs', 1, 'height', s.height, 'color', (select code from colors where id = s.color_id), 'length', s.length, 'width', s.width) order by s.short_code)
      from seeds s where s.box_id = b.id and s.deleted_at is null), '[]'::jsonb))
    order by b.purpose = 'packet', length(b.box_no), b.box_no), '[]'::jsonb)
  from storage_boxes b left join stock_locations l on l.id = b.location_id
  where b.active and b.site_id = any(array(select visible_site_ids()))
$$;
