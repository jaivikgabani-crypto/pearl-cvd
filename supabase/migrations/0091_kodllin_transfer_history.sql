-- Pearl CVD · old Kodllin dept transfers and process issues (laser cutting, PKT, polishing) on the Transfers & issues page (owner 09-12-2026).
-- Read only: the imported raw records (import_raw) are shown as they were; nothing in stock or piece status changes.
create or replace function kodllin_transfer_history(p_since timestamptz default now() - interval '30 days')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not (can('reports.view') or can('admin.manage')) then raise exception 'NOT_ALLOWED: reports'; end if;
  with src as (
    select 'transfer'::text kind, data d from import_raw where entity = 'dept_transfer'
    union all
    select 'process', data from import_raw where entity = 'laser_issue'
    union all   -- the one polishing issue in Kodllin
    select 'process', data from import_raw where entity = 'k:issue_trans' and data->>'process_id' = '6'
  ), rows as (
    select kind, d, ((d->>'created_at')::timestamp at time zone 'Asia/Kolkata') at_ts,
           coalesce(d->>'chocolate_details', d->>'seed_details', '') det
      from src where d->>'deleted_at' is null and d->>'created_at' ~ '^\d{4}-\d{2}-\d{2}'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'kind', kind, 'id', (d->>'id')::int, 'no', coalesce(d->>'transaction_no', 'Kodllin ' || (d->>'id')), 'at', at_ts,
      'process', case d->>'process_id' when '2' then 'Laser Cutting' when '13' then 'Laser Cutting PKT' when '6' then 'Seed & Block Polishing' else null end,
      'to', coalesce(nullif(trim(concat_ws(' ', d->'to_karigar'->>'first_name', d->'to_karigar'->>'last_name')), ''),
                     nullif(trim(regexp_replace(d->'to_manager'->>'first_name', '[-.]+$', '')), '')),
      'by', nullif(trim(concat_ws(' ', d->'creator'->>'first_name', d->'creator'->>'last_name')), ''),
      'item', d->>'seed_item_type', 'batch', d->>'batch_no_value', 'status', d->'status'->>'status',
      'pcs', nullif(d->>'total_seeds', '')::numeric, 'ct', nullif(d->>'total_issue_weight', '')::numeric,
      'remark', nullif(d->>'remark', ''),
      'lines', (select coalesce(jsonb_agg(jsonb_build_array(m[1], nullif(coalesce(m[2], m[3]), ''))), '[]'::jsonb)
                  from regexp_matches(det, 's:7:"seed_no";s:\d+:"([^"]*)";s:11:"seed_weight";(?:s:\d+:"([^"]*)"|[id]:([0-9.]+)|N)', 'g') m)
    ) order by at_ts desc), '[]'::jsonb) into r
    from (select * from rows where at_ts >= p_since order by at_ts desc limit 600) x;
  return r;
end $$;
revoke all on function kodllin_transfer_history(timestamptz) from public;
grant execute on function kodllin_transfer_history(timestamptz) to authenticated;
