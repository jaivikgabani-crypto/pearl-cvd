-- 0121 (owner 15-12-2026): "a chocolate of 28 pieces is separated into 28 blocks, then those blocks are kept in one packet: how
-- the barcode label and this will be in the system". At the laser receive (separate pieces) the lab ticks "Keep them in a new
-- packet": the receive carries packet {box_id, name} and the server makes the packet (PKT-n) right after the receive, holding
-- every block that came out of that chocolate (held pieces are left out: they leave the batch). Each block keeps its own
-- barcode label; the packet gets one label (QR → the list of blocks). Without packet in the payload nothing changes.
create or replace function laser_separate_packet(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k jsonb := p->'packet'; bid uuid; ids jsonb;
begin
  if jsonb_typeof(k) <> 'object' then return '{}'::jsonb; end if;
  bid := coalesce(nullif(p->>'batch_id', '')::uuid,
                  (select ch.batch_id from laser_job_inputs i join chocolates ch on ch.id = i.piece_id where i.id = (p->>'input_id')::uuid and i.piece_type = 'chocolate'));
  if bid is null then return '{}'::jsonb; end if;
  select coalesce(jsonb_agg(b.id order by bc.cell_no), '[]'::jsonb) into ids
    from batch_cells bc join blocks b on b.id = bc.block_id
   where bc.batch_id = bid and bc.held_at_cycle is null and b.deleted_at is null and b.status in ('available', 'in_batch', 'finished');
  if jsonb_array_length(ids) = 0 then return '{}'::jsonb; end if;
  return jsonb_build_object('packet', box_create(jsonb_build_object('box_id', k->>'box_id', 'name', k->>'name', 'purpose', 'packet', 'block_ids', ids,
    'site_id', (select site_id from batches where id = bid)), p_at));
end $$;
revoke all on function laser_separate_packet(jsonb, timestamptz) from public, anon, authenticated;

-- the rest of sync_apply_core is as live; only the receive_separate line changes
do $$ declare d text; n text; begin
  d := pg_get_functiondef('sync_apply_core(text, jsonb, timestamptz)'::regprocedure);
  if position('laser_separate_packet' in d) = 0 then
    n := replace(d, '  if p_kind = ''laser.receive_separate'' then return laser_receive_separate(p, p_at); end if;',
      '  if p_kind = ''laser.receive_separate'' then r := laser_receive_separate(p, p_at); return r || laser_separate_packet(p, p_at); end if;');
    if n = d then raise exception 'sync_apply_core: receive_separate line not found'; end if; execute n; end if;
end $$;
