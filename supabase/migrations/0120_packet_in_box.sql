-- A packet is kept inside a box (owner 15-12-2026: "PKT-1 is inside the Hold for laser box"). storage_boxes.in_box_id:
-- the box a packet sits in (packets only, never a packet in a packet). Set with box.edit {box_id, in_box_id}; null = loose.
-- A box never turns into a packet or back (box.edit keeps purpose 'packet' as it is).
alter table storage_boxes add column if not exists in_box_id uuid references storage_boxes(id);

create or replace function box_edit(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b storage_boxes; o storage_boxes; inb storage_boxes;
begin
  select * into o from storage_boxes where id = (p->>'box_id')::uuid;
  if o.id is null then raise exception 'UNKNOWN_BOX'; end if;
  if nullif(p->>'purpose', '') is not null and (p->>'purpose' = 'packet') <> (o.purpose = 'packet') then raise exception 'A_PACKET_STAYS_A_PACKET'; end if;
  if nullif(p->>'in_box_id', '') is not null then
    if o.purpose <> 'packet' then raise exception 'ONLY_A_PACKET_GOES_IN_A_BOX'; end if;
    select * into inb from storage_boxes where id = (p->>'in_box_id')::uuid and active;
    if inb.id is null or inb.purpose = 'packet' or inb.site_id <> o.site_id then raise exception 'UNKNOWN_BOX'; end if;
  end if;
  update storage_boxes set name = case when p ? 'name' then nullif(trim(p->>'name'), '') else name end,
         purpose = coalesce(nullif(p->>'purpose', ''), purpose), auto_fill = purpose <> 'packet' and coalesce((p->>'auto_fill')::boolean, auto_fill),
         location_id = case when p ? 'location_id' then nullif(p->>'location_id', '')::uuid when inb.id is not null then coalesce(inb.location_id, location_id) else location_id end,
         in_box_id = case when p ? 'in_box_id' then inb.id else in_box_id end
   where id = o.id returning * into b;
  return jsonb_build_object('box_id', b.id, 'box_no', b.box_no, 'purpose', b.purpose, 'auto_fill', b.auto_fill, 'in_box_id', b.in_box_id,
    'misfits', (select count(*) from chocolates c where c.box_id = b.id and box_misfit(b, c.id) is not null));
end $$;
revoke all on function box_edit(jsonb, timestamptz) from public, anon, authenticated;

-- box_board (0119) + in_box_id / in_box_no
create or replace function box_board() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'box_no', b.box_no, 'name', b.name, 'location', l.name, 'location_id', b.location_id, 'note', b.note,
    'purpose', b.purpose, 'auto_fill', b.auto_fill, 'in_box_id', b.in_box_id, 'in_box_no', (select x.box_no from storage_boxes x where x.id = b.in_box_id),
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
