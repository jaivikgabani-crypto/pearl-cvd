-- 0188 (owner 28-12-2026): the laser sends the first pieces of a job ahead to polish, the rest later. When polish accepts the later lot while the first
-- is still open there, its pieces JOIN that job: one job, one "All N pieces" send, one packet. Same laser job, same batch, same cycle, same side only.
--  · the open job keeps its number and everything typed for its pieces; only the total ct and the group photo of its draft are taken out (they were of fewer pieces)
--  · the joined job is put away (deleted_at, merged_into): its receipt stays in the history with its own pieces and ct
--  · pieces that came in more than one packet leave as ONE new packet; "Only some now" works as before
-- Only new columns and functions; no row of before is changed. Safe to run again. Run it before the app of this PR (the app of before keeps working on it).
set local lock_timeout = '10s';

create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0188: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table public.polish_jobs add column if not exists merged_into uuid references public.polish_jobs(id);
create index if not exists polish_jobs_merged_into on public.polish_jobs(merged_into) where merged_into is not null;
alter table public.handovers add column if not exists receipt_ct numeric;   -- the ct of this receipt, kept when its job was joined with another

-- what a receipt held, written down before its job changes
create or replace function public.polish_receipt_keep(p_job uuid, p_ct numeric) returns void language sql security definer set search_path = public as $$
  update handovers set receipt_ct = p_ct, pieces = (select coalesce(jsonb_agg(jsonb_build_object('id', piece_id, 'no', piece_no, 'type', piece_type) order by cell_no), '[]'::jsonb) from polish_job_pieces where job_id = p_job)
   where id = p_job and kind = 'polish' and pieces is null $$;

create or replace function public.polish_join(p_job uuid, p_at timestamptz) returns uuid language plpgsql security definer set search_path = public as $$
declare n polish_jobs; t polish_jobs; laser uuid; wn numeric; wt numeric; top int; moved int;
begin
  select * into n from polish_jobs where id = p_job and deleted_at is null and status = 'issued' and part_of is null and merged_into is null;
  if n.id is null then return null; end if;
  select s.job_id into laser from handovers h join laser_sends s on s.id = h.send_id where h.id = n.id and h.kind = 'polish';
  if laser is null then return null; end if;   -- not from the laser
  perform pg_advisory_xact_lock(hashtext('polish join ' || laser));   -- two accepts at once: one after the other
  select j.* into t from polish_jobs j join handovers h on h.id = j.id and h.kind = 'polish' and h.status = 'accepted' join laser_sends s on s.id = h.send_id
   where s.job_id = laser and j.id <> n.id and j.site_id = n.site_id and j.status = 'issued' and j.deleted_at is null and j.part_of is null and j.merged_into is null
     and j.batch_id is not distinct from n.batch_id and j.after_cycle is not distinct from n.after_cycle and j.side = n.side and j.sides = n.sides and j.rework_reason is not distinct from n.rework_reason
   order by j.issued_at, j.id limit 1 for update of j;
  if t.id is null then return null; end if;
  select * into n from polish_jobs where id = p_job for update;
  wt := polish_weight_in(t.id); wn := polish_weight_in(n.id);
  perform polish_receipt_keep(t.id, wt); perform polish_receipt_keep(n.id, wn);
  select count(*) into moved from polish_job_pieces where job_id = n.id;
  -- batch pieces keep their cell number (one batch); stock pieces are numbered on after the ones there, whose numbers (and typed work) stay
  if n.batch_id is null then
    select coalesce(max(cell_no), 0) into top from polish_job_pieces where job_id = t.id;
    update polish_job_pieces p set cell_no = top + x.r from (select id, row_number() over (order by cell_no) r from polish_job_pieces where job_id = n.id) x where p.id = x.id;
  end if;
  update polish_job_pieces set job_id = t.id where job_id = n.id;
  update polish_jobs set weight_in = wt + wn, notes = concat_ws(' · ', nullif(notes, ''), 'Joined ' || n.job_no || ' (+' || moved || ' pcs)') where id = t.id;   -- one of the two not known: not known
  update polish_jobs set merged_into = t.id, weight_in = wn, deleted_at = p_at where id = n.id;
  update work_drafts set data = data - 'total' - 'photos', version = version + 1, updated_at = now() where kind = 'polish' and ref_id = t.id and data is not null and (data ? 'total' or data ? 'photos');
  return t.id;
end $$;

select pg_temp.patch('public.handover_accepted(handovers)', 'polish_join', $q$  if h.kind = 'vault' then$q$, $q$  if h.kind = 'polish' then perform polish_join(h.id, coalesce(h.done_at, now())); end if;   -- 0188
  if h.kind = 'vault' then$q$);
-- the list at polish never shows a job that was put away
select pg_temp.patch('public.polish_board_core()', '/* 0188 */', $q$where status = 'issued' and site_id$q$, $q$where status = 'issued' and deleted_at is null /* 0188 */ and site_id$q$);
-- pieces from more than one packet of a joined job leave as one new packet
select pg_temp.patch('public.polish_pack(uuid, uuid, timestamptz)', '/* 0188 */', $q$    continue when par is null and not split;$q$, $q$    if exists (select 1 from polish_jobs where merged_into = root.id) and (select count(distinct coalesce(from_box_id::text, '')) from polish_job_pieces where job_id = j.id and piece_id = any(ids)) > 1 then   /* 0188 */
      bx := packet_for(j.site_id, ids, hold, null, null, false, md5(p_send || '-' || hold)::uuid, cardinality(ids), p_at);
      res := res || jsonb_build_array(packet_brief(bx, ids)); continue; end if;
    continue when par is null and not split;$q$);
-- a part of a joined job is not a receipt of its own: its pieces are in the receipts already
select pg_temp.patch('public.polish_split(uuid, integer[], uuid, timestamptz)', '/* 0188:', $q$  insert into polish_jobs(id, job_no,$q$, $q$  update handovers set pieces = '[]'::jsonb where id = p_part and exists (select 1 from handovers x where x.id = j.id and x.pieces is not null);   /* 0188: already in the receipts */
  insert into polish_jobs(id, job_no,$q$);
-- the history: a receipt that was kept says its own pieces and ct, and which job it joined
select pg_temp.patch('public.handover_ids(handovers)', '/* 0188 */', $q$when 'polish' then array(select piece_id from polish_job_pieces where job_id = h.id and piece_id is not null)$q$,
  $q$when 'polish' then case when h.pieces is not null /* 0188 */ then array(select (e->>'id')::uuid from jsonb_array_elements(h.pieces) e) else array(select piece_id from polish_job_pieces where job_id = h.id and piece_id is not null) end$q$);
select pg_temp.patch('public.issue_history(text, timestamptz, text, integer, text, text)', '/* 0188 */', $q$h.deleted_at is null and h.site_id = any(sites)$q$, $q$h.deleted_at is null and h.site_id = any(sites) and not (h.kind = 'polish' and h.pieces is not distinct from '[]'::jsonb) /* 0188 */$q$);
select pg_temp.patch('public.history_row(uuid, text, timestamptz)', '/* 0188 */', $q$  elsif p_kind = 'transfer' then$q$, $q$    if h.pieces is not null then ct := coalesce(h.receipt_ct, (pieces_ct(ids)).ct); end if;   /* 0188 */
    if pj.merged_into is not null then r := r || (select jsonb_build_object('joined', t.job_no, 'joined_id', t.id, 'job_status', t.status) from polish_jobs t where t.id = pj.merged_into); end if;
  elsif p_kind = 'transfer' then$q$);
select pg_temp.patch('public.history_row(uuid, text, timestamptz)', 'h.pieces is null', $q$where p_kind = 'polish' and job_id = p_id$q$, $q$where p_kind = 'polish' and job_id = p_id and h.pieces is null$q$);
select pg_temp.patch('public.history_row(uuid, text, timestamptz)', 'or (p_kind', $q$where p_kind in ('laser_return', 'polish_return', 'vault') limit 200$q$, $q$where p_kind in ('laser_return', 'polish_return', 'vault') or (p_kind = 'polish' and h.pieces is not null) limit 200$q$);

-- ── rights: only inside a save
do $$ declare f record; begin
  for f in select p.oid::regprocedure fn from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('polish_join', 'polish_receipt_keep') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.fn);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function %s from anonymous', f.fn); end if;
  end loop;
end $$;
