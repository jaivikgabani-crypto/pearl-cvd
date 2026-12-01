-- Bulk Kodllin import (app.importing = on) does not fire audit / ledger triggers row by row
create or replace function app_audit() returns trigger language plpgsql security definer set search_path = public as $$
declare j_old jsonb; j_new jsonb;
begin
  if current_setting('app.importing', true) = 'on' then return coalesce(new, old); end if;   -- bulk import: recorded in import_runs instead
  if tg_op in ('UPDATE','DELETE') then j_old := to_jsonb(old) - 'pin_hash'; end if;
  if tg_op in ('INSERT','UPDATE') then j_new := to_jsonb(new) - 'pin_hash'; end if;
  insert into audit_log(table_name, row_id, action, person_id, device_id, before, after)
  values (tg_table_name,
          coalesce((j_new->>'id')::uuid, (j_old->>'id')::uuid),
          tg_op,
          coalesce((j_new->>'updated_by')::uuid, (j_new->>'created_by')::uuid, current_person_id()),
          coalesce((j_new->>'device_id')::uuid, (current_device()).id),
          j_old, j_new);
  return coalesce(new, old);
end $$;


create or replace function app_piece_event() returns trigger language plpgsql security definer set search_path = public as $$
declare
  ptype text := case tg_table_name when 'seeds' then 'seed' when 'blocks' then 'block' else 'chocolate' end;
  pno text; ev text := nullif(current_setting('app.event_type', true), '');
  j jsonb := to_jsonb(new); o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  bid uuid; cid uuid; w numeric;
begin
  if current_setting('app.importing', true) = 'on' then return new; end if;   -- bulk import writes Kodllin's own history instead
  pno := coalesce(j->>'seed_no', j->>'block_no', j->>'chocolate_no');
  if tg_op = 'UPDATE' then
    if (o->>'status') is not distinct from (j->>'status')
       and (o->>'weight') is not distinct from (j->>'weight') and (o->>'current_weight') is not distinct from (j->>'current_weight')
       and (o->>'length') is not distinct from (j->>'length') and (o->>'width') is not distinct from (j->>'width')
       and (o->>'height') is not distinct from (j->>'height') and ev is null then
      return new;    -- nothing that matters for genealogy changed
    end if;
  end if;
  if ev is null then
    ev := case
      when tg_op = 'INSERT' and (j->>'kodllin_id') is not null then 'imported'
      when tg_op = 'INSERT' and (j->>'purchase_id') is not null then 'purchased'
      when tg_op = 'INSERT' and ptype = 'chocolate' then 'grown'
      when tg_op = 'INSERT' then 'created'
      when j->>'status' = 'scrapped' and o->>'status' <> 'scrapped' then 'scrapped'
      when o->>'status' = 'scrapped' and j->>'status' <> 'scrapped' then 'unscrapped'
      when j->>'status' in ('in_batch','in_machine') and o->>'status' not in ('in_batch','in_machine') then 'loaded'
      when j->>'status' = 'consumed' and ptype <> 'chocolate' then 'grown_into_chocolate'
      when j->>'status' = 'consumed' then 'consumed'
      when j->>'status' = 'completed' then 'completed'
      when (o->>'status') is distinct from (j->>'status') then 'status_changed'
      else 'measured' end;
  end if;
  -- context: which batch / cycle
  if ptype = 'chocolate' then
    bid := (j->>'batch_id')::uuid;
    cid := case when ev = 'grown' then (j->>'origin_cycle_id')::uuid
                else (select c.id from cycles c where c.input_chocolate_id = new.id order by c.cycle_no desc limit 1) end;
  elsif ev in ('loaded','grown_into_chocolate') then
    select bc.batch_id into bid from batch_cells bc where (ptype = 'seed' and bc.seed_id = new.id) or (ptype = 'block' and bc.block_id = new.id)
     order by bc.created_at desc limit 1;
    if ev = 'grown_into_chocolate' then
      select c.id into cid from cycles c where c.batch_id = bid and c.is_final order by c.cycle_no desc limit 1;
    end if;
  end if;
  w := coalesce((j->>'current_weight')::numeric, (j->>'weight')::numeric);
  insert into piece_events(piece_type, piece_id, piece_no, event_type, at, from_status, to_status, weight, length, width, height,
                           batch_id, cycle_id, purchase_id, site_id, note, person_id, device_id)
  values (ptype, new.id, pno, ev, now(), o->>'status', j->>'status', w, (j->>'length')::numeric, (j->>'width')::numeric, (j->>'height')::numeric,
          bid, cid, (j->>'purchase_id')::uuid, (j->>'site_id')::uuid, nullif(current_setting('app.event_note', true), ''),
          current_person_id(), (current_device()).id);
  return new;
end $$;
