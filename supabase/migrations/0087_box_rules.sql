-- Owner 09-12-2026: rules for boxes. A box has a purpose:
--   laser : "Hold for laser" – only chocolates still waiting for their laser job: intermediate chocolates whose cycle
--           ended, and final chocolates waiting for seed removal (never issued to the laser since they came out).
--   final : only final chocolates.        any : anything in stock.
-- A box can fill itself: a new chocolate (cycle ended, or old stock added) goes into the site's auto-fill box
-- (a final chocolate prefers an auto-fill "final" box). Issued to the laser = out of the box (0085). A cancelled
-- laser job puts the chocolate back into the box it came from if it still fits; back from facing it does not
-- (its laser job is done: ready for the next layout, not waiting for the laser).
alter table storage_boxes add column if not exists purpose text not null default 'any';
alter table storage_boxes drop constraint if exists storage_boxes_purpose_check;
alter table storage_boxes add constraint storage_boxes_purpose_check check (purpose in ('laser', 'final', 'any'));
alter table storage_boxes add column if not exists auto_fill boolean not null default false;
alter table chocolates add column if not exists last_box_id uuid references storage_boxes(id);

-- waiting for its laser job: in stock and never sent to the laser since it came out of its cycle
create or replace function chocolate_laser_pending(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from chocolates c where c.id = p_id and c.status = 'available')
     and not exists (select 1 from laser_job_inputs i where i.piece_id = p_id and i.status in ('pending', 'received'))
$$;
create or replace function chocolate_is_final(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select y.is_final from chocolates c join cycles y on y.id = c.origin_cycle_id where c.id = p_id), false)
$$;
-- does this chocolate fit this box's rule? null = fits, else the reason
create or replace function box_misfit(p_box storage_boxes, p_choc uuid) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if p_box.purpose = 'laser' and not chocolate_laser_pending(p_choc) then return 'laser job already done or at the laser'; end if;
  if p_box.purpose = 'final' and not chocolate_is_final(p_choc) then return 'not a final chocolate'; end if;
  return null;
end $$;

-- out of stock = out of the box (remember which box, for a cancelled laser job)
create or replace function chocolate_leave_box() returns trigger language plpgsql as $$
begin
  if new.box_id is not null and new.status is distinct from 'available' then new.last_box_id := new.box_id; new.box_id := null; end if;
  return new;
end $$;

-- a new chocolate goes into the auto-fill box of its site
create or replace function chocolate_auto_box() returns trigger
language plpgsql security definer set search_path = public as $$
declare b storage_boxes; fin boolean;
begin
  if new.status <> 'available' or new.box_id is not null then return null; end if;
  fin := chocolate_is_final(new.id);
  select * into b from storage_boxes where site_id = new.site_id and active and auto_fill
     and (purpose = 'laser' or (purpose = 'final' and fin) or purpose = 'any')
   order by (purpose = 'final' and fin) desc, (purpose = 'laser') desc, created_at limit 1;
  if b.id is not null then update chocolates set box_id = b.id, location_id = coalesce(b.location_id, location_id) where id = new.id; end if;
  return null;
end $$;
drop trigger if exists chocolates_auto_box on chocolates;
create trigger chocolates_auto_box after insert on chocolates for each row execute function chocolate_auto_box();

-- a cancelled laser job: back into the box it came from (checked at the end of the save, when the job line is cancelled)
create or replace function laser_cancel_back_to_box() returns trigger
language plpgsql security definer set search_path = public as $$
declare c chocolates; b storage_boxes;
begin
  if new.piece_type <> 'chocolate' or new.status <> 'cancelled' then return null; end if;
  select * into c from chocolates where id = new.piece_id;
  if c.id is null or c.status <> 'available' or c.box_id is not null or c.last_box_id is null then return null; end if;
  select * into b from storage_boxes where id = c.last_box_id and active;
  if b.id is not null and box_misfit(b, c.id) is null then update chocolates set box_id = b.id where id = c.id; end if;
  return null;
end $$;
drop trigger if exists laser_inputs_cancel_box on laser_job_inputs;
create constraint trigger laser_inputs_cancel_box after update of status on laser_job_inputs deferrable initially deferred
  for each row when (new.status = 'cancelled' and old.status is distinct from 'cancelled') execute function laser_cancel_back_to_box();

create or replace function box_create(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare bid uuid := coalesce(nullif(p->>'box_id', '')::uuid, gen_random_uuid()); b storage_boxes; site uuid;
begin
  select * into b from storage_boxes where id = bid;
  if b.id is not null then return jsonb_build_object('box_id', b.id, 'box_no', b.box_no, 'already', true); end if;
  site := coalesce(nullif(p->>'site_id', '')::uuid, (current_device()).site_id,
                   case when session_user in ('postgres', 'supabase_admin') then (select id from sites order by created_at limit 1) end);
  if site is null then raise exception 'NO_SITE'; end if;
  insert into storage_boxes(id, box_no, name, site_id, location_id, note, purpose, auto_fill, device_id)
  values (bid, 'BOX-' || next_number('box_no'), nullif(trim(p->>'name'), ''), site, nullif(p->>'location_id', '')::uuid, nullif(trim(p->>'note'), ''),
          coalesce(nullif(p->>'purpose', ''), 'any'), coalesce((p->>'auto_fill')::boolean, false), (current_device()).id)
  returning * into b;
  return jsonb_build_object('box_id', b.id, 'box_no', b.box_no);
end $$;

-- name, purpose, auto-fill, place of a box
create or replace function box_edit(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b storage_boxes;
begin
  update storage_boxes set name = case when p ? 'name' then nullif(trim(p->>'name'), '') else name end,
         purpose = coalesce(nullif(p->>'purpose', ''), purpose), auto_fill = coalesce((p->>'auto_fill')::boolean, auto_fill),
         location_id = case when p ? 'location_id' then nullif(p->>'location_id', '')::uuid else location_id end
   where id = (p->>'box_id')::uuid returning * into b;
  if b.id is null then raise exception 'UNKNOWN_BOX'; end if;
  return jsonb_build_object('box_id', b.id, 'box_no', b.box_no, 'purpose', b.purpose, 'auto_fill', b.auto_fill,
    'misfits', (select count(*) from chocolates c where c.box_id = b.id and box_misfit(b, c.id) is not null));
end $$;

create or replace function box_put(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b storage_boxes; ids uuid[]; bad text; n int;
begin
  select * into b from storage_boxes where id = (p->>'box_id')::uuid;
  if b.id is null then raise exception 'UNKNOWN_BOX'; end if;
  ids := array(select (x)::uuid from jsonb_array_elements_text(coalesce(p->'chocolate_ids', '[]'::jsonb)) x);
  select string_agg(chocolate_no, ', ') into bad from chocolates where id = any(ids) and (status <> 'available' or site_id <> b.site_id);
  if bad is not null then raise exception 'NOT_IN_STOCK %', bad; end if;
  select string_agg(chocolate_no || ' (' || box_misfit(b, id) || ')', ', ') into bad from chocolates where id = any(ids) and box_misfit(b, id) is not null;
  if bad is not null then raise exception 'DOES_NOT_FIT_BOX % %', b.box_no, bad; end if;
  update chocolates set box_id = b.id where id = any(ids) and box_id is distinct from b.id;
  get diagnostics n = row_count;
  if b.location_id is not null then update chocolates set location_id = b.location_id where id = any(ids) and location_id is distinct from b.location_id; end if;
  return jsonb_build_object('box_id', b.id, 'box_no', b.box_no, 'moved', n, 'in_box', (select count(*) from chocolates where box_id = b.id));
end $$;
revoke all on function box_create(jsonb, timestamptz), box_edit(jsonb, timestamptz), box_put(jsonb, timestamptz) from public, anon, authenticated;

create or replace function box_board() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'box_no', b.box_no, 'name', b.name, 'location', l.name, 'location_id', b.location_id, 'note', b.note,
    'purpose', b.purpose, 'auto_fill', b.auto_fill,
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'no', c.chocolate_no, 'code', c.short_code, 'weight', coalesce(c.current_weight, c.weight),
        'pcs', c.total_pieces, 'height', c.height, 'color', (select code from colors where id = c.color_id),
        'run', y.run_no, 'machine', (select code from machines where id = y.machine_id), 'ended', y.end_at, 'final', coalesce(y.is_final, false),
        'misfit', box_misfit(b, c.id)) order by c.chocolate_no)
      from chocolates c left join cycles y on y.id = c.origin_cycle_id where c.box_id = b.id), '[]'::jsonb))
    order by length(b.box_no), b.box_no), '[]'::jsonb)
  from storage_boxes b left join stock_locations l on l.id = b.location_id
  where b.active and b.site_id = any(array(select visible_site_ids()))
$$;
revoke all on function box_board() from public, anon; grant execute on function box_board() to authenticated;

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
                    chocolate_laser_pending(ch.id)))
                  from chocolates ch where ch.status = 'available' and ch.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'locations', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.name) from stock_locations l
                  where l.site_id = (current_device()).site_id), '[]'::jsonb),
    'alert_hours', coalesce((select (value #>> '{}')::numeric from settings where key = 'laser_pending_alert_hours'), 24),
    'bands', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'label', label, 'length', length, 'width', width, 'min', thickness_min, 'max', thickness_max) order by label)
                  from size_bands where active), '[]'::jsonb),
    'colors', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from colors), '[]'::jsonb),
    'stress', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from stress_types), '[]'::jsonb))
$function$;

create or replace function sync_required_permission(p_kind text) returns text
language sql immutable as $$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle'
    when 'reading.add' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
    when 'machine.photos' then 'floor.photos'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.cancel' then 'polish.supervise'
    when 'hold.release' then 'hold.manage'
    when 'batch.finish' then 'final.record'
    when 'stock.old_chocolate' then 'stock.purchase'
    when 'box.create' then 'stock.view' when 'box.put' then 'stock.view' when 'box.take' then 'stock.view' when 'box.edit' then 'stock.view'
    when 'cylinder.issue' then 'utility.entry' when 'cylinder.receive' then 'utility.entry'
    when 'final.details' then 'final.record' when 'owner.issue' then 'owner.issue' when 'owner.cancel' then 'owner.issue' end $$;

create or replace function sync_apply_core(p_kind text, p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb;
begin
  if p_kind = 'utility.add' then return utility_add(p, p_at); end if;
  if p_kind = 'laser.receive_separate' then return laser_receive_separate(p, p_at); end if;
  if p_kind = 'polish.issue' then return polish_issue(p, p_at); end if;
  if p_kind = 'polish.receive' then return polish_receive(p, p_at); end if;
  if p_kind = 'polish.cancel' then return polish_cancel(p, p_at); end if;
  if p_kind = 'hold.release' then return hold_release(p, p_at); end if;
  if p_kind = 'batch.finish' then return batch_finish(p, p_at); end if;
  if p_kind = 'stock.old_chocolate' then return old_chocolate_add(p, p_at); end if;
  if p_kind = 'box.create' then return box_create(p, p_at); end if;
  if p_kind = 'box.put' then return box_put(p, p_at); end if;
  if p_kind = 'box.take' then return box_take(p, p_at); end if;
  if p_kind = 'box.edit' then return box_edit(p, p_at); end if;
  if p_kind = 'cylinder.issue' then return cylinder_issue(p, p_at); end if;
  if p_kind = 'cylinder.receive' then return cylinder_receive(p, p_at); end if;
  if p_kind = 'maintenance.start' then return maintenance_start(p, p_at); end if;
  if p_kind = 'maintenance.end' then return maintenance_end(p, p_at); end if;
  if p_kind = 'maintenance.part' then return maintenance_part(p, p_at); end if;
  if p_kind = 'repair.send' then return repair_send(p, p_at); end if;
  if p_kind = 'repair.back' then return repair_back(p, p_at); end if;
  if p_kind = 'final.details' then return final_details(p, p_at); end if;
  if p_kind = 'owner.issue' then return owner_issue(p, p_at); end if;
  if p_kind = 'owner.cancel' then return owner_issue_cancel(p, p_at); end if;
  r := sync_apply_floor(p_kind, p, p_at);
  if p_kind = 'cycle.end' and r ? 'cycle_id' and r->>'result' = 'pieces' then r := r || jsonb_build_object('new_blocks', cycle_pieces_to_blocks((r->>'cycle_id')::uuid, p_at)); end if;
  if p_kind = 'cycle.end' and coalesce((p->>'is_final')::boolean, false) and r ? 'cycle_id' then perform final_pieces_finished((r->>'cycle_id')::uuid); end if;
  if p_kind = 'laser.receive_facing' and 'Seed Remove' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}')) then
    perform block_seed_remove(i.piece_id, p_at, i.job_id) from laser_job_inputs i
     where i.job_id = (p->>'job_id')::uuid and i.piece_type = 'block' and i.id in (select (x->>'input_id')::uuid from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) x);
  end if;
  return r;
end $function$;
revoke all on function sync_apply_core(text, jsonb, timestamptz) from public, anon, authenticated;

