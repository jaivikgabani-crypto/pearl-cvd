-- 0183 (owner 27-12-2026, PR #156): Issues and Receives apart, and the laser rules on the server.
-- 1. issue_history takes a direction: 'out' = issued (laser, polish, dept transfer, owner, old Kodllin slip), 'in' = came back (from the laser, from
--    polish, to the Lab Office Vault; a lot the laser hands on to polish is one too, its issue to polish is a line of its own). Filtered here and not on
--    the phone, so every page is full. Left out = both, as before: a phone of before keeps working.
-- 2. A job for Facing AND Seed Remove has two heights (block, seed): the history says both.
-- 3. Only faced goes to polish: a block that stays after slicing is lower because slices came off, not because it was faced.
-- Nothing is dropped but the old signature of issue_history (the new one answers the same calls). No row is changed. Safe to run again.
-- Run it before the app of PR #156.
set local lock_timeout = '10s';   -- a busy table: stop with nothing changed, run again later

-- one text replaced in a live definition; stops when the text is not there exactly once (so a newer live version is never overwritten)
create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0183: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── 1. the history, one direction at a time. Two functions of one name would make a call without p_dir ambiguous, so the old one goes first
drop function if exists public.issue_history(text, timestamptz, text, int, text);
create or replace function public.issue_history(p_filter text default 'all', p_before timestamptz default null, p_before_id text default null, p_limit int default 30, p_q text default null, p_dir text default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := current_person_id(); rl text := current_person_role()::text; full_ boolean := can('reports.view') or can('admin.manage'); lz boolean; pl boolean; n int := least(greatest(coalesce(p_limit, 30), 1), 100);
        sites uuid[] := array(select visible_site_ids()); cur timestamptz := coalesce(p_before, 'infinity'); cid text := coalesce(p_before_id, '~'); q text := nullif(trim(coalesce(p_q, '')), ''); like_q text; hits uuid[] := '{}'; sl jsonb; x jsonb; rows_ jsonb; more boolean;
begin
  if me is null then raise exception 'NOT_ALLOWED: sign in first'; end if;
  if p_filter not in ('all', 'laser', 'polish', 'transfer', 'owner', 'old') then raise exception 'UNKNOWN_FILTER'; end if;
  if p_dir is not null and p_dir not in ('out', 'in') then raise exception 'UNKNOWN_DIRECTION'; end if;
  lz := full_ or rl in ('laser', 'supervisor', 'admin'); pl := full_ or rl in ('polish', 'supervisor', 'admin');
  if (p_filter = 'laser' and not lz) or (p_filter = 'polish' and not pl) or (p_filter in ('owner', 'old') and not full_) then raise exception 'NOT_ALLOWED: history'; end if;
  if q is not null then   -- by any name: PKT-41-A, LJ/0031, B22331, a Pearl Exim code, a scanned label
    like_q := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%'; sl := scan_lookup(q);
    for x in select value from jsonb_array_elements(case when sl->>'type' = 'choose' then sl->'options' when sl is not null then jsonb_build_array(sl) else '[]'::jsonb end) loop
      continue when nullif(x->>'id', '') is null;
      hits := hits || case coalesce(x->>'type', x->>'kind') when 'packet' then array(select id from blocks where box_id = (x->>'id')::uuid union select id from seeds where box_id = (x->>'id')::uuid)
        when 'batch' then array(select coalesce(block_id, seed_id) from batch_cells where batch_id = (x->>'id')::uuid union select id from chocolates where batch_id = (x->>'id')::uuid) else array[(x->>'id')::uuid] end;
    end loop; end if;
  with src as (
    select h.id::text id, h.sent_at at, h.kind, h.ref_no, h.id hid from handovers h
     where p_filter <> 'old' and (p_dir is null or (h.kind in ('laser_return', 'polish_return', 'vault')) = (p_dir = 'in')) and h.deleted_at is null and h.site_id = any(sites) and (h.sent_at, h.id::text) < (cur, cid)
       and case p_filter when 'all' then true when 'laser' then h.kind in ('laser', 'laser_return', 'vault') when 'polish' then h.kind in ('polish', 'polish_return') or (h.gate = 'polish' and p_dir is null) else h.kind = p_filter end
       and (full_ or (lz and h.kind in ('laser', 'laser_return', 'vault')) or (pl and (h.kind in ('polish', 'polish_return') or h.gate = 'polish')) or (h.kind <> 'owner' and me in (h.from_person, h.to_person, h.done_by)))
       and (q is null or h.ref_no ilike like_q or h.packets::text ilike like_q or handover_ids(h) && hits or (h.kind = 'laser' and exists (select 1 from laser_job_inputs i where i.job_id = h.id and i.piece_no ilike like_q))
         or (h.kind = 'polish' and exists (select 1 from polish_job_pieces i where i.job_id = h.id and i.piece_no ilike like_q)) or h.pieces::text ilike like_q
         or (h.kind = 'transfer' and exists (select 1 from dept_transfer_lines i where i.transfer_id = h.id and i.piece_no ilike like_q)) or (h.kind = 'owner' and exists (select 1 from owner_issue_pieces i where i.issue_id = h.id and i.piece_no ilike like_q)))
     order by h.sent_at desc, h.id::text desc limit n + 1),
  -- issues with no handover: to an outside party, or from before handovers (19-12-2026)
  bare as (select * from (
    select j.id::text id, j.issued_at at, 'laser' kind, j.job_no ref_no, null::uuid hid, array(select piece_id from laser_job_inputs where job_id = j.id) ids from laser_jobs j where p_filter in ('all', 'laser') and lz and j.deleted_at is null and j.site_id = any(sites)
    union all select j.id::text, j.issued_at, 'polish', j.job_no, null, array(select piece_id from polish_job_pieces where job_id = j.id) from polish_jobs j where p_filter in ('all', 'polish') and pl and j.deleted_at is null and j.site_id = any(sites)
    union all select t.id::text, t.at, 'transfer', t.transfer_no, null, array(select piece_id from dept_transfer_lines where transfer_id = t.id) from dept_transfers t where p_filter in ('all', 'transfer') and full_ and t.deleted_at is null and t.site_id = any(sites)
    union all select o.id::text, o.issued_at, 'owner', o.issue_no, null, array(select piece_id from owner_issue_pieces where issue_id = o.id) from owner_issues o where p_filter in ('all', 'owner') and full_ and o.deleted_at is null and o.site_id = any(sites)) b
     where p_dir is distinct from 'in' and (b.at, b.id) < (cur, cid) and not exists (select 1 from handovers h where h.id = b.id::uuid)
       and (q is null or b.ref_no ilike like_q or b.ids && hits or exists (select 1 from laser_job_inputs i where i.job_id = b.id::uuid and i.piece_no ilike like_q))
     order by b.at desc, b.id desc limit n + 1),
  old as (select 'k' || (d->>'id') || '-' || k id, ((d->>'created_at')::timestamp at time zone 'Asia/Kolkata') at, k, d from (
      select 'transfer' k, data d from import_raw where entity = 'dept_transfer' union all select 'process', data from import_raw where entity = 'laser_issue'
      union all select 'process', data from import_raw where entity = 'k:issue_trans' and data->>'process_id' = '6') z
     where p_filter in ('all', 'old') and p_dir is distinct from 'in' and full_ and d->>'deleted_at' is null and d->>'created_at' ~ '^\d{4}-\d{2}-\d{2}' and (q is null or d->>'transaction_no' ilike like_q or d->>'batch_no_value' ilike like_q or coalesce(d->>'chocolate_details', d->>'seed_details', '') ilike like_q)),
  oldp as (select * from old where (at, id) < (cur, cid) order by at desc, id desc limit n + 1),
  pick as (select * from (select id, at, kind, ref_no, hid, null::jsonb d, null::text k from src union all select id, at, kind, ref_no, null, null, null from bare union all select id, at, 'old', d->>'transaction_no', null, d, k from oldp) u order by at desc, id desc limit n + 1),
  num as (select p.*, row_number() over (order by p.at desc, p.id desc) rn from pick p)
  select jsonb_agg(case when num.kind = 'old' then jsonb_build_object('id', num.id, 'kind', 'old', 'ref_no', coalesce(num.ref_no, 'Kodllin ' || (d->>'id')), 'at', num.at, 'status', d->'status'->>'status',
      'what', case when k = 'transfer' then 'Dept transfer' else case d->>'process_id' when '2' then 'Laser Cutting' when '13' then 'Laser Cutting PKT' when '6' then 'Seed & Block Polishing' else 'Process issue' end end,
      'to', coalesce(nullif(trim(concat_ws(' ', d->'to_karigar'->>'first_name', d->'to_karigar'->>'last_name')), ''), nullif(trim(regexp_replace(d->'to_manager'->>'first_name', '[-.]+$', '')), '')),
      'from', nullif(trim(concat_ws(' ', d->'creator'->>'first_name', d->'creator'->>'last_name')), ''), 'batch_no', d->>'batch_no_value', 'pcs', nullif(d->>'total_seeds', '')::numeric, 'ct', nullif(d->>'total_issue_weight', '')::numeric,
      'lines', (select coalesce(jsonb_agg(jsonb_build_object('no', m[1], 'weight', nullif(coalesce(m[2], m[3]), '')::numeric)), '[]'::jsonb) from regexp_matches(coalesce(d->>'chocolate_details', d->>'seed_details', ''), 's:7:"seed_no";s:\d+:"([^"]*)";s:11:"seed_weight";(?:s:\d+:"([^"]*)"|[id]:([0-9.]+)|N)', 'g') m))
      else history_row(num.id::uuid, num.kind, num.at) end order by num.at desc, num.id desc) filter (where num.rn <= n), coalesce(max(num.rn), 0) > n into rows_, more from num;
  return jsonb_build_object('rows', coalesce(rows_, '[]'::jsonb), 'more', more, 'next', case when more then jsonb_build_object('at', rows_->-1->>'at', 'id', rows_->-1->>'id') end);
end $$;

-- ── 2. the seed height beside the height after facing
select pg_temp.patch('public.history_row(uuid, text, timestamptz)', '/* 0183 */', $q$'target_um', coalesce(lj.target_um, lj.sr_target_um),$q$, $q$'target_um', coalesce(lj.target_um, lj.sr_target_um), 'sr_target_um', lj.sr_target_um, 'slices_per', lj.slices_per /* 0183 */,$q$);

-- ── 3. faced = issued for facing, or height came off by facing. A block with slices cut from it (same piece, a child_plate beside it) needs Facing issued
select pg_temp.patch('public.laser_send_go(uuid, uuid[], uuid, jsonb, timestamptz)', '/* 0183 */', $q$or o.height < o.height_before)))$q$,
$q$or (o.height < o.height_before and not (o.piece_type = 'block' and exists (select 1 from laser_job_outputs k /* 0183 */
                             where k.send_id = p_send and k.input_id = o.input_id and k.cell_no is not distinct from o.cell_no and k.role = 'child_plate' and k.deleted_at is null))))))$q$);

-- ── rights: the history for a signed-in phone, the rest only inside a save
do $$ declare f record; begin
  for f in select p.oid::regprocedure fn, p.proname nm from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('issue_history', 'history_row', 'laser_send_go') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.fn);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function %s from anonymous', f.fn); end if;
    if f.nm = 'issue_history' then execute format('grant execute on function %s to authenticated', f.fn); end if;
  end loop;
end $$;
