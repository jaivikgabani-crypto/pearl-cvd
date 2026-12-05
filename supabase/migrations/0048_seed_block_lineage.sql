-- Pearl CVD · a seed that grew into a block (owner 05-12-2026): the seed's page still shows the batches and cycles it grew in,
-- now held by its block. Backward compatible.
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
    where (bc.seed_id = p_id or bc.block_id = p_id or bc.block_id in (select id from blocks where seed_id = p_id)) and b.site_id in (select visible_site_ids()) and c.deleted_at is null), '[]'::jsonb);
end $$;
revoke all on function piece_growth(uuid) from public, anon;
grant execute on function piece_growth(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.piece_history_core(p_query text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare q text := trim(p_query); s seeds; b blocks; c chocolates; res jsonb;
begin
  select * into s from seeds where (seed_no = q or barcode = q) and site_id in (select visible_site_ids()) limit 1;
  if s.id is not null then
    return jsonb_build_object('type', 'seed', 'piece', to_jsonb(s) || jsonb_build_object(
        'size_band', (select label from size_bands where id = s.size_band_id), 'color', (select code from colors where id = s.color_id),
        'stress', (select code from stress_types where id = s.stress_id),
        'purchase', (select jsonb_build_object('purchase_no', purchase_no, 'date', purchase_date, 'party', (select name from parties where id = party_id)) from purchases where id = s.purchase_id)),
      'events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.at, e.id), '[]'::jsonb) from piece_events e where e.piece_type = 'seed' and e.piece_id = s.id),
      'batches', (select coalesce(jsonb_agg(jsonb_build_object('batch_no', bt.batch_no, 'cell_no', bc.cell_no, 'machine', m.code, 'status', bt.status) order by bt.loaded_at), '[]'::jsonb)
                  from batch_cells bc join batches bt on bt.id = bc.batch_id join machines m on m.id = bt.machine_id where bc.seed_id = s.id or bc.block_id in (select id from blocks where seed_id = s.id)),
      'children', (select coalesce(jsonb_agg(jsonb_build_object('type', 'block', 'no', block_no, 'status', status) order by block_no), '[]'::jsonb) from blocks where seed_id = s.id),
      'photos', '[]'::jsonb);
  end if;
  select * into b from blocks where (block_no = q or barcode = q) and site_id in (select visible_site_ids()) limit 1;
  if b.id is not null then
    return jsonb_build_object('type', 'block', 'piece', to_jsonb(b) || jsonb_build_object(
        'size_band', (select label from size_bands where id = b.size_band_id), 'color', (select code from colors where id = b.color_id),
        'stress', (select code from stress_types where id = b.stress_id),
        'parent', (select jsonb_build_object('type', 'block', 'no', block_no) from blocks where id = b.parent_block_id),
        'seed', (select jsonb_build_object('type', 'seed', 'no', seed_no, 'status', status) from seeds where id = b.seed_id),
        'chocolate', (select jsonb_build_object('type', 'chocolate', 'no', chocolate_no) from chocolates where id = b.chocolate_id)),
      'events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.at, e.id), '[]'::jsonb) from piece_events e where e.piece_type = 'block' and e.piece_id = b.id),
      'batches', (select coalesce(jsonb_agg(jsonb_build_object('batch_no', bt.batch_no, 'cell_no', bc.cell_no, 'machine', m.code, 'status', bt.status) order by bt.loaded_at), '[]'::jsonb)
                  from batch_cells bc join batches bt on bt.id = bc.batch_id join machines m on m.id = bt.machine_id where bc.block_id = b.id),
      'children', (select coalesce(jsonb_agg(jsonb_build_object('type', 'block', 'no', block_no, 'status', status) order by block_no), '[]'::jsonb) from blocks where parent_block_id = b.id),
      'photos', '[]'::jsonb);
  end if;
  select * into c from chocolates where (chocolate_no = q or barcode = q or chocolate_no = 'CH_' || q) and site_id in (select visible_site_ids()) limit 1;
  if c.id is not null then
    return jsonb_build_object('type', 'chocolate', 'piece', to_jsonb(c) || jsonb_build_object(
        'batch', (select jsonb_build_object('batch_no', bt.batch_no, 'machine', m.code) from batches bt join machines m on m.id = bt.machine_id where bt.id = c.batch_id),
        'color', (select code from colors where id = c.color_id), 'stress', (select code from stress_types where id = c.stress_id)),
      'events', (select coalesce(jsonb_agg(to_jsonb(e) order by e.at, e.id), '[]'::jsonb) from piece_events e where e.piece_type = 'chocolate' and e.piece_id = c.id),
      'batches', '[]'::jsonb,
      'cycles', (select coalesce(jsonb_agg(jsonb_build_object('cycle_no', cy.cycle_no, 'run_no', cy.run_no, 'start_at', cy.start_at, 'end_at', cy.end_at,
                    'avg_growth_rate', cy.avg_growth_rate, 'mkb_pct', cy.mkb_pct, 'net_weight', cy.net_weight, 'is_final', cy.is_final) order by cy.cycle_no), '[]'::jsonb)
                 from cycles cy where cy.batch_id = c.batch_id and cy.cycle_no <= coalesce((select cycle_no from cycles where id = c.origin_cycle_id), 9999)),
      'children', (select coalesce(jsonb_agg(jsonb_build_object('type', 'block', 'no', block_no, 'status', status) order by block_no), '[]'::jsonb) from blocks where chocolate_id = c.id),
      'photos', (select coalesce(jsonb_agg(jsonb_build_object('path', storage_path, 'kind', kind, 'taken_at', taken_at) order by taken_at), '[]'::jsonb)
                 from photos where entity_type = 'cycle' and entity_id in (select id from cycles where batch_id = c.batch_id)));
  end if;
  return null;
end $function$;
revoke all on function piece_history_core(text) from public, anon, authenticated;
