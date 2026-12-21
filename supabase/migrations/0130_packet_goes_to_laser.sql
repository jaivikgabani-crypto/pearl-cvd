-- A packet can go to the laser with its blocks (owner 20-12-2026: "give label for pkt of 4 pcs" issued to Paresh Laser).
-- Blocks at the laser keep their packet, so the packet label and its scan still show them; any other status leaves it as before.
create or replace function block_leave_box() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.box_id is not null and new.status not in ('available', 'in_batch', 'finished')
     and not (new.status = 'at_laser' and exists (select 1 from storage_boxes where id = new.box_id and purpose = 'packet')) then
    new.last_box_id := new.box_id; new.box_id := null;
  end if;
  return new;
end $$;
