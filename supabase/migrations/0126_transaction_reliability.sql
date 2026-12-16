-- 0126 (owner 16-12-2026): "Batch saved" showed a green tick on an online PC, then /sync said
--   duplicate key value violates unique constraint "batches_batch_no_key".
-- Cause: P1110 and CH_1088 were written on 14-12-2026 (data move) without moving the batch_no / chocolate_no counters on, so every
-- new batch got P1110 again; the failed save rolled the counter back with it, so it stayed stuck.
-- Fix, both idempotent:
--   1. every counter is moved up to at least the highest number already used in its table (never down);
--   2. next_number() skips a number that is already used (in the same format its caller writes), so no generator can hit a
--      unique-key error again, even if numbers are added by hand or imported later.
-- The counter row is locked by the upsert until the transaction ends, so two saves at once still get different numbers.

-- is number v of this counter already used? Formats as written by the callers (box_create, create_purchase_*, floor_*, laser_*, …).
create or replace function public.number_taken(p_kind text, p_scope text, v bigint)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select case p_kind
    when 'batch_no' then exists (select 1 from batches where batch_no = 'P' || v)
                      or exists (select 1 from batches where former_nos @> jsonb_build_array(jsonb_build_object('no', 'P' || v)))
    when 'box_no' then exists (select 1 from storage_boxes where box_no = 'BOX-' || v)
    when 'packet_no' then exists (select 1 from storage_boxes where box_no = 'PKT-' || v)
    when 'chocolate_no' then exists (select 1 from chocolates where chocolate_no = 'CH_' || v)
    when 'barcode_chocolate' then exists (select 1 from chocolates where barcode = '5' || lpad(v::text, 9, '0'))
    when 'barcode_block' then exists (select 1 from blocks where barcode = '3' || lpad(v::text, 9, '0') or block_no = 'B' || v)
    when 'barcode_seed' then exists (select 1 from seeds where barcode = '1' || lpad(v::text, 9, '0') or seed_no = 'S' || v)
    when 'laser_job' then exists (select 1 from laser_jobs where job_no = 'LJ/' || lpad(v::text, 4, '0'))
    when 'polish_job' then exists (select 1 from polish_jobs where job_no = 'PJ/' || lpad(v::text, 4, '0'))
    when 'owner_issue' then exists (select 1 from owner_issues where issue_no = 'OI/' || lpad(v::text, 4, '0'))
    when 'dept_transfer' then exists (select 1 from dept_transfers where transfer_no = 'DT/' || lpad(v::text, 4, '0'))
    when 'cylinder_refill' then exists (select 1 from cylinder_refills where refill_no = 'CY/' || lpad(v::text, 4, '0'))
    when 'maintenance' then exists (select 1 from machine_maintenance where mt_no = 'MT/' || lpad(v::text, 4, '0'))
    when 'repair' then exists (select 1 from repair_jobs where repair_no = 'RP/' || lpad(v::text, 4, '0'))
    when 'purchase_no' then exists (select 1 from purchases where purchase_code = 'PS' || v or purchase_no like 'PUR/%/' || lpad(v::text, 4, '0'))
    when 'moly_no' then exists (select 1 from molies where moly_no = p_scope || '/' || lpad(v::text, 4, '0'))
    else false end
$function$;

create or replace function public.next_number(p_kind text, p_scope text default ''::text)
 returns bigint
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v bigint; tries int := 0;
begin
  loop
    insert into number_sequences(kind, scope, last_value) values (p_kind, p_scope, 1)
    on conflict (kind, scope) do update set last_value = number_sequences.last_value + 1
    returning last_value into v;
    exit when not number_taken(p_kind, p_scope, v);   -- already used (owner 16-12-2026): take the next free one
    tries := tries + 1;
    if tries > 100000 then raise exception 'NO_FREE_NUMBER (%)', p_kind; end if;
  end loop;
  return v;
end $function$;

-- 1. counters up to the highest number in use (never down). Only rows whose table has numbers are touched.
with mx(kind, scope, m) as (
  select 'batch_no', '', greatest((select max(substring(batch_no from '^P([0-9]+)$')::bigint) from batches),
         (select max(substring(f->>'no' from '^P([0-9]+)$')::bigint) from batches, jsonb_array_elements(coalesce(former_nos, '[]'::jsonb)) f))
  union all select 'box_no', '', (select max(substring(box_no from '^BOX-([0-9]+)$')::bigint) from storage_boxes)
  union all select 'packet_no', '', (select max(substring(box_no from '^PKT-([0-9]+)$')::bigint) from storage_boxes)
  union all select 'chocolate_no', '', (select max(substring(chocolate_no from '^CH_([0-9]+)$')::bigint) from chocolates)
  union all select 'barcode_chocolate', '', (select max(substring(barcode from '^5([0-9]{9})$')::bigint) from chocolates)
  union all select 'barcode_block', '', greatest((select max(substring(barcode from '^3([0-9]{9})$')::bigint) from blocks),
         (select max(substring(block_no from '^B([0-9]+)$')::bigint) from blocks))
  union all select 'barcode_seed', '', greatest((select max(substring(barcode from '^1([0-9]{9})$')::bigint) from seeds),
         (select max(substring(seed_no from '^S([0-9]+)$')::bigint) from seeds))
  union all select 'laser_job', '', (select max(substring(job_no from '^LJ/([0-9]+)$')::bigint) from laser_jobs)
  union all select 'polish_job', '', (select max(substring(job_no from '^PJ/([0-9]+)$')::bigint) from polish_jobs)
  union all select 'owner_issue', '', (select max(substring(issue_no from '^OI/([0-9]+)$')::bigint) from owner_issues)
  union all select 'dept_transfer', '', (select max(substring(transfer_no from '^DT/([0-9]+)$')::bigint) from dept_transfers)
  union all select 'cylinder_refill', '', (select max(substring(refill_no from '^CY/([0-9]+)$')::bigint) from cylinder_refills)
  union all select 'maintenance', '', (select max(substring(mt_no from '^MT/([0-9]+)$')::bigint) from machine_maintenance)
  union all select 'repair', '', (select max(substring(repair_no from '^RP/([0-9]+)$')::bigint) from repair_jobs)
  union all select 'purchase_no', '', greatest((select max(substring(purchase_code from '^PS([0-9]+)$')::bigint) from purchases),
         (select max(substring(purchase_no from '^PUR/[0-9]+/([0-9]+)$')::bigint) from purchases))
  union all select 'moly_no', mt.code, (select max(substring(moly_no from '/([0-9]+)$')::bigint) from molies where moly_no like mt.code || '/%')
    from moly_types mt
)
insert into number_sequences(kind, scope, last_value)
select kind, scope, m from mx where m is not null
on conflict (kind, scope) do update set last_value = greatest(number_sequences.last_value, excluded.last_value);
