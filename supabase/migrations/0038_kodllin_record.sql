-- Owner (04-12-2026): every field of every Kodllin record must be in the app. kodllin_raw_all.mjs keeps each Kodllin list row
-- and detail file in import_raw ('k:<table>' / 'k:<table>:detail'); this returns them for one piece, batch or machine. Read only.
create or replace function kodllin_record(p_type text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare k int; ents text[];
begin
  if not (can('stock.view') or can('machines.view') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  case p_type
    when 'seed' then select kodllin_id into k from seeds where id = p_id and site_id in (select visible_site_ids());
      ents := array['k:seeds','k:seed-transactions:detail'];
    when 'block' then select kodllin_id into k from blocks where id = p_id and site_id in (select visible_site_ids());
      ents := array['k:block','k:block-transactions:detail'];
    when 'chocolate' then select kodllin_id into k from chocolates where id = p_id and site_id in (select visible_site_ids());
      ents := array['k:chocolate','k:chocolate-details:detail','k:chocolate-seeds:detail','k:chocolate-transactions:detail'];
    when 'batch' then select kodllin_id into k from batches where id = p_id and site_id in (select visible_site_ids());
      ents := array['k:growing-batchs','k:growing-batch-details:detail','k:completed_batch'];
    when 'machine' then select kodllin_id into k from machines where id = p_id and site_id in (select visible_site_ids());
      ents := array['k:machine','k:machine-status-list'];
    else return '[]'::jsonb;
  end case;
  if k is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('entity', r.entity, 'data', r.data) order by array_position(ents, r.entity))
    from import_raw r where r.entity = any(ents) and r.kodllin_id = k), '[]'::jsonb);
end $$;
revoke all on function kodllin_record(text, uuid) from public, anon;
grant execute on function kodllin_record(text, uuid) to authenticated;
