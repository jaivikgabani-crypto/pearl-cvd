-- 0216: hold workbench facts, the Admin's hold override, polish waves from one packet, and where a piece / batch stands with its polish weights.
--  · hold_box() also says the machine, who held the piece and from which department (read from piece_events: nothing new is stored)
--  · hold.release takes "override_reason": a plain Admin takes a piece that is not REJECT off hold so it can be issued; the reason is written in the
--    piece's history. Without it the release works as before.
--  · polish jobs say which wave of their packet they are ("PKT-5 · wave 2, 3 still in the packet"). Counted from the jobs, nothing stored.
--  · piece_facts() / batch_facts(): department, packet, first weight and the last polish (a weight of one piece only when it was weighed alone)
-- No table or column is added and no existing row is changed. Safe to run again. Run it before the app of this PR (the app of before keeps working on it).
set local lock_timeout = '10s';

create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0216: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

-- the latest "held" line of a piece in a batch: who, and from which department
create or replace function public.hold_origin(p_piece uuid, p_batch uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('held_by', p.name, 'dept', case when e.ref_table like 'polish%' then 'Polish' when e.ref_table like 'laser%' then 'Laser'
      when p.role::text = 'laser' then 'Laser' when p.role::text = 'polish' then 'Polish' else 'Lab' end)
    from piece_events e left join people p on p.id = e.person_id
   where e.piece_id = p_piece and e.batch_id = p_batch and e.event_type = 'held' order by e.at desc, e.id desc limit 1 $$;
revoke all on function public.hold_origin(uuid, uuid) from public, anon, authenticated;

select pg_temp.patch('public.hold_box()', '/* 0216 */', $q$'reason', bc.hold_reason, $q$, $q$'reason', bc.hold_reason, /* 0216 */
      'machine', (select m.code from cycles c join machines m on m.id = c.machine_id where c.batch_id = b.id and c.deleted_at is null and c.cycle_no < bc.held_at_cycle order by c.cycle_no desc limit 1),
      'held_by', hold_origin(coalesce(bc.seed_id, bc.block_id), b.id)->>'held_by', 'dept', hold_origin(coalesce(bc.seed_id, bc.block_id), b.id)->>'dept', $q$);

select pg_temp.patch('public.hold_release(jsonb, timestamptz)', '/* 0216 */', $q$  bc := hold_cell(p);
$q$, $q$  bc := hold_cell(p);
  if p ? 'override_reason' then   /* 0216 */
    if current_person_role()::text <> 'admin' or exists (select 1 from people where id = current_person_id() and is_owner) then raise exception 'ADMIN_ONLY (only an Admin overrides a hold)'; end if;
    if nullif(trim(coalesce(p->>'override_reason', '')), '') is null then raise exception 'REASON_REQUIRED (why is the hold overridden)'; end if;
    if bc.hold_decision = 'REJECT' then raise exception 'HELD_REJECT (a REJECT piece is not overridden: change it to OK first)'; end if;
    if dest = 'scrap' then raise exception 'BAD_DESTINATION'; end if;
  end if;
$q$);
select pg_temp.patch('public.hold_release(jsonb, timestamptz)', '/* 0216 note */', $q$  insert into piece_events($q$, $q$  if p ? 'override_reason' then note := note || ' · Hold overridden: ' || trim(p->>'override_reason'); end if;   /* 0216 note */
  insert into piece_events($q$);

-- the packets a polish job was filled from: which wave of each this job is, and how many pieces are still in it
create or replace function public.polish_packet_waves(p_job uuid) returns jsonb language sql stable security definer set search_path = public as $$
  with me as (select r.* from polish_jobs j join polish_jobs r on r.id = coalesce(j.part_of, j.id) where j.id = p_job),
  boxes as (select distinct pp.from_box_id id from polish_job_pieces pp join polish_jobs x on x.id = pp.job_id, me
             where pp.from_box_id is not null and me.id in (x.id, x.part_of)),
  w as (
    select s.id, s.box_no,
      (select count(distinct r.id) from polish_job_pieces pp join polish_jobs x on x.id = pp.job_id join polish_jobs r on r.id = coalesce(x.part_of, x.id), me
        where pp.from_box_id = s.id and r.status <> 'cancelled' and r.deleted_at is null and r.merged_into is null and (r.issued_at, length(r.job_no), r.job_no) <= (me.issued_at, length(me.job_no), me.job_no)) wave,
      (select count(*) from (select id, status::text st from blocks where box_id = s.id and deleted_at is null union all select id, status::text from seeds where box_id = s.id and deleted_at is null) i
        where i.st not in ('at_laser', 'at_polish', 'consumed', 'dispatched', 'scrapped') and not piece_at_work(i.id)) remain
    from boxes b join storage_boxes s on s.id = b.id and s.purpose = 'packet')
  select jsonb_agg(jsonb_build_object('id', id, 'no', box_no, 'wave', wave, 'left', remain) order by box_no) from w where wave > 1 or remain > 0 $$;
revoke all on function public.polish_packet_waves(uuid) from public, anon, authenticated;
select pg_temp.patch('public.polish_job_json(uuid)', '/* 0216 */', $q$|| polish_wave_json(j.id) /* 0203 */$q$,
  $q$|| polish_wave_json(j.id) /* 0203 */ || jsonb_strip_nulls(jsonb_build_object('packet_waves', polish_packet_waves(j.id))) /* 0216 */$q$);

-- the last polish a piece came back from: ct is the piece's own only when it went back alone; else the group's reading
create or replace function public.polish_last(p_piece uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object('at', coalesce(s.at, j.received_at), 'job_no', j.job_no, 'pcs', n.n,
      'ct', case when n.n = 1 then s.weight end, 'group_ct', case when n.n > 1 then s.weight end))
    from polish_job_pieces pp join polish_jobs j on j.id = pp.job_id and j.status = 'received' and j.deleted_at is null
    left join polish_sends s on s.job_id = j.id and s.deleted_at is null
    cross join lateral (select count(*) n from polish_job_pieces x where x.job_id = j.id and not x.held) n
   where pp.piece_id = p_piece and not pp.held order by coalesce(s.at, j.received_at) desc, j.id desc limit 1 $$;
revoke all on function public.polish_last(uuid) from public, anon, authenticated;

create or replace function public.piece_facts(p_type text, p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare st text; site uuid; bx uuid; lbx uuid; wt numeric; k text; first_ct numeric; pk jsonb;
begin
  if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if;
  if p_type = 'seed' then select status::text, site_id, box_id, last_box_id, weight into st, site, bx, lbx, wt from seeds where id = p_id and deleted_at is null;
  elsif p_type = 'block' then select status::text, site_id, box_id, last_box_id, weight into st, site, bx, lbx, wt from blocks where id = p_id and deleted_at is null;
  else return null; end if;
  if st is null or site <> all(array(select visible_site_ids())) then return null; end if;
  k := piece_where(p_type, p_id, st)->>'k';
  select weight into first_ct from piece_events where piece_id = p_id and weight > 0 order by at, id limit 1;
  select jsonb_build_object('id', s.id, 'no', s.box_no) into pk from storage_boxes s
   where s.purpose = 'packet' and s.id = coalesce(bx, case when k in ('laser', 'polish') then lbx end);
  return jsonb_strip_nulls(jsonb_build_object(
    'dept', case k when 'hold' then 'Hold' when 'laser' then 'Laser' when 'polish' then 'Polish' when 'issued' then 'Issued out' when 'batch' then 'Lab'
                   else case when st in ('scrapped', 'consumed', 'dispatched') then null else 'Stock' end end,
    'packet', pk, 'initial_ct', coalesce(first_ct, nullif(wt, 0)), 'current_ct', nullif(wt, 0), 'polished', polish_last(p_id)));
end $$;
revoke all on function public.piece_facts(text, uuid) from public, anon;
grant execute on function public.piece_facts(text, uuid) to authenticated;

-- a batch: its first total weight, the packets its pieces lie in, and the last round of polish (all its jobs of that round together)
create or replace function public.batch_facts(p_batch uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b batches; pk jsonb; pol jsonb; round int;
begin
  if not can('stock.view') then raise exception 'NOT_ALLOWED: stock'; end if;
  select * into b from batches where id = p_batch and deleted_at is null;
  if b.id is null or b.site_id <> all(array(select visible_site_ids())) then return null; end if;
  select jsonb_agg(jsonb_build_object('id', x.id, 'no', x.box_no, 'pcs', x.n) order by x.box_no) into pk from (
    select s.id, s.box_no, count(*) n from batch_cells c
      join lateral (select box_id from blocks where id = c.block_id and c.block_id is not null union all select box_id from seeds where id = c.seed_id and c.block_id is null) i on true
      join storage_boxes s on s.id = i.box_id and s.purpose = 'packet'
     where c.batch_id = b.id and c.held_at_cycle is null and c.released_at is null and c.deleted_at is null group by s.id, s.box_no) x;
  select max(after_cycle) into round from polish_jobs where batch_id = b.id and status = 'received' and deleted_at is null;
  if round is not null then
    select jsonb_strip_nulls(jsonb_build_object('at', max(coalesce(s.at, j.received_at)),
        'pcs', sum((select count(*) from polish_job_pieces x where x.job_id = j.id and not x.held)),
        'ct', case when count(s.weight) = count(*) then sum(s.weight) end)) into pol
      from polish_jobs j left join polish_sends s on s.job_id = j.id and s.deleted_at is null
     where j.batch_id = b.id and j.after_cycle = round and j.status = 'received' and j.deleted_at is null;
  end if;
  return jsonb_strip_nulls(jsonb_build_object('initial_ct', nullif(b.total_weight, 0), 'packets', pk, 'polished', pol));
end $$;
revoke all on function public.batch_facts(uuid) from public, anon;
grant execute on function public.batch_facts(uuid) to authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname = 'anonymous') then
  execute 'revoke all on function public.piece_facts(text, uuid), public.batch_facts(uuid), public.hold_origin(uuid, uuid), public.polish_packet_waves(uuid), public.polish_last(uuid) from anonymous'; end if; end $$;
notify pgrst, 'reload schema';
