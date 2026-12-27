-- 0179 (owner 27-12-2026, PR #152 "Laser & Polish flow").
-- 1. New columns and one new table (drafts). Nothing is dropped, no row of before is changed.
-- 2. Packets that were split keep their number and get a letter (PKT-41-A, PKT-41-B, …) and know the packet they came out of.
-- 3. Laser: one "lot" of work with ONE ct for the blocks and ONE for the seeds; a chocolate or a packet can be sent in parts; a block can become seeds only.
-- 4. Laser → polish waits for a Shift Incharge or an Admin (their PIN), who chooses the side and may hold pieces for the Lab Office. Old phones end up behind the same gate.
-- 5. Polish: a part that comes back is its own packet; a height in the wrong unit is refused.
-- 6. Final blocks can go to the laser from their batch too, and come back Final.
-- 7. Drafts shared by all phones; the full history of issues and receipts, page by page.
-- Safe to run again. Run it before the app of PR #152 (the app of before keeps working on it).
set local lock_timeout = '10s';   -- a busy table: stop with nothing changed, run again later

-- one text replaced in a live definition; stops when the text is not there exactly once (so a newer live version is never overwritten)
create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0179: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── 1. columns and the drafts table
alter table public.laser_jobs add column if not exists target_um int check (target_um between 50 and 20000), add column if not exists slices_per int check (slices_per between 1 and 50), add column if not exists pkt_base text;
alter table public.laser_job_inputs add column if not exists part_of uuid references public.laser_job_inputs(id),   -- a piece of a chocolate that was sent in parts: it waits on the same job
  add column if not exists full_weight numeric,   -- the chocolate's own ct at issue, when issue_weight is only the share of the part sent first
  add column if not exists pkt_base text, add column if not exists from_box_id uuid references public.storage_boxes(id);
alter table public.polish_jobs add column if not exists pkt_base text;
alter table public.polish_job_pieces add column if not exists from_box_id uuid references public.storage_boxes(id);   -- the packet it was in when it was issued
alter table public.laser_job_outputs add column if not exists lot text check (lot in ('blocks', 'seeds'));   -- only on the row that holds the ct of pieces weighed together
alter table public.laser_sends add column if not exists approver uuid references public.people(id), add column if not exists polish_to uuid references public.people(id), add column if not exists side text check (side in ('growth', 'seed', 'both')),
  add column if not exists piece_sides jsonb, add column if not exists approved_by uuid references public.people(id), add column if not exists approved_at timestamptz;
alter table public.handovers add column if not exists gate text check (gate = 'polish'), add column if not exists packets jsonb;
alter table public.storage_boxes add column if not exists pkt_base text, add column if not exists pkt_letter int, add column if not exists parent_box_id uuid references public.storage_boxes(id),
  add column if not exists holds text check (holds in ('blocks', 'seeds')), add column if not exists made_pcs int, add column if not exists family_pcs int;
create index if not exists laser_job_inputs_part_of on public.laser_job_inputs(part_of) where part_of is not null;
create index if not exists storage_boxes_pkt_base on public.storage_boxes(pkt_base) where pkt_base is not null;
create index if not exists handovers_history on public.handovers(sent_at desc, id desc) where deleted_at is null;
-- one more place a lot can be weighed: the seeds of a laser lot
do $$ begin
  if (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.weighed_lots'::regclass and conname = 'weighed_lots_source_check') !~ 'laser_seeds' then
    alter table public.weighed_lots drop constraint weighed_lots_source_check;
    alter table public.weighed_lots add constraint weighed_lots_source_check check (source in ('laser', 'polish', 'cycle', 'laser_seeds'));
  end if;
end $$;
create table if not exists public.work_drafts (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id),
  kind text not null check (kind in ('laser', 'polish')),
  ref_id uuid not null,   -- laser_jobs / polish_jobs
  version int not null default 1,
  data jsonb,             -- null = sent (or cleared): the next one starts empty
  updated_by uuid references public.people(id),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (kind, ref_id));
alter table public.work_drafts enable row level security;   -- read and written only by the two functions below
do $$ begin
  revoke all on table public.work_drafts from public, anon, authenticated;
  if exists (select 1 from pg_roles where rolname = 'anonymous') then revoke all on table public.work_drafts from anonymous; end if;
end $$;

-- ── 2. packets: number, letter, where they came out of
create or replace function public.pkt_letter(p_n int) returns text language sql immutable as $$ select case when p_n < 26 then chr(65 + p_n) else chr(64 + p_n / 26) || chr(65 + p_n % 26) end $$;
-- the packet a piece is in when it is issued (a seed, and a block at polish, leaves its packet as long as it is away)
create or replace function public.note_packet() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.from_box_id is null and new.piece_id is not null then
    select b.id into new.from_box_id from storage_boxes b where b.purpose = 'packet' and b.id = coalesce((select box_id from blocks where id = new.piece_id), (select box_id from seeds where id = new.piece_id)); end if;
  return new;
end $$;
drop trigger if exists note_packet on public.laser_job_inputs; drop trigger if exists note_packet on public.polish_job_pieces;
create trigger note_packet before insert on public.laser_job_inputs for each row execute function public.note_packet();
create trigger note_packet before insert on public.polish_job_pieces for each row execute function public.note_packet();
-- "PKT-41-A · 15 pcs · 70.20 ct" as the cards show it; p_ids: only these pieces of it
create or replace function public.packet_brief(p_box uuid, p_ids uuid[] default null) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object('id', b.id, 'no', b.box_no, 'name', b.name, 'holds', coalesce(b.holds, case when x.s > 0 and x.k = 0 then 'seeds' else 'blocks' end), 'parent', (select box_no from storage_boxes where id = b.parent_box_id),
      'pcs', cardinality(x.ids), 'ct', w.ct, 'about', nullif(w.about, false), 'avg_h', x.h))
    from storage_boxes b cross join lateral (select coalesce(array_agg(z.id), '{}') ids, count(*) filter (where z.t = 's') s, count(*) filter (where z.t = 'k') k, round(avg(z.height), 3) h
        from (select id, height, 'k' t from blocks where case when p_ids is null then box_id = p_box else id = any(p_ids) end and deleted_at is null union all select id, height, 's' from seeds where case when p_ids is null then box_id = p_box else id = any(p_ids) end and deleted_at is null) z) x
    cross join lateral pieces_ct(x.ids) w where b.id = p_box $$;
-- these pieces as one packet: the packet they are when it is exactly them, else a new one (with the next letter when something was split)
create or replace function public.packet_for(p_site uuid, p_ids uuid[], p_holds text, p_from uuid, p_base text, p_split boolean, p_box uuid, p_family int, p_at timestamptz) returns uuid language plpgsql security definer set search_path = public as $$
declare o storage_boxes; base text := p_base; n int; no text; whole boolean;
begin
  if cardinality(p_ids) = 0 then return null; end if;
  if exists (select 1 from storage_boxes where id = p_box) then return p_box; end if;   -- sent twice
  select * into o from storage_boxes where id = p_from and purpose = 'packet';
  -- nothing of it is anywhere else: in the packet, or away at the laser / polish
  whole := o.id is not null and not exists (select 1 from blocks where box_id = o.id and id <> all(p_ids)) and not exists (select 1 from seeds where box_id = o.id and id <> all(p_ids))
    and not exists (select 1 from polish_job_pieces x join polish_jobs j on j.id = x.job_id where x.from_box_id = o.id and j.status = 'issued' and j.deleted_at is null and x.piece_id <> all(p_ids))
    and not exists (select 1 from laser_job_inputs x join laser_jobs j on j.id = x.job_id where x.from_box_id = o.id and x.status = 'pending' and j.deleted_at is null and x.piece_id <> all(p_ids));
  p_split := p_split or exists (select 1 from storage_boxes where parent_box_id = o.id and holds = p_holds);   -- part of it is a packet of its own already: so is the rest
  if whole and not p_split then
    perform box_put(jsonb_build_object('box_id', o.id, 'block_ids', (select coalesce(jsonb_agg(id), '[]') from blocks where id = any(p_ids)), 'seed_ids', (select coalesce(jsonb_agg(id), '[]') from seeds where id = any(p_ids))), p_at);
    return o.id;
  end if;
  base := coalesce(case when o.id is not null then coalesce(o.pkt_base, o.box_no) end, base);
  if base is null then base := 'PKT-' || next_number('packet_no'); end if;
  if p_split or o.id is not null then
    perform pg_advisory_xact_lock(hashtext('packet ' || base));   -- two phones never take the same letter
    n := greatest(coalesce((select max(pkt_letter) + 1 from storage_boxes where pkt_base = base), 0), 2 * coalesce((select max(split_seq) from storage_boxes where box_no = base), 0));   -- letters printed by the split of before (0134) are not used again
    no := base || '-' || pkt_letter(n);
  else no := base; end if;
  insert into storage_boxes(id, box_no, name, site_id, purpose, auto_fill, device_id, pkt_base, pkt_letter, parent_box_id, holds, made_pcs, family_pcs)
  values (p_box, no, null, p_site, 'packet', false, (current_device()).id, base, n, o.id, p_holds, cardinality(p_ids), coalesce(p_family, o.made_pcs));
  if o.id is not null and o.made_pcs is null then   -- a packet of before: how many it held when it was first split
    update storage_boxes set made_pcs = cardinality(array(select id from blocks where box_id = o.id or id = any(p_ids) and p_holds = 'blocks' union select id from seeds where box_id = o.id
      union select x.piece_id from polish_job_pieces x join polish_jobs j on j.id = x.job_id where x.from_box_id = o.id and j.status = 'issued' and j.deleted_at is null
      union select x.piece_id from laser_job_inputs x join laser_jobs j on j.id = x.job_id where x.from_box_id = o.id and (x.status = 'pending' or x.updated_at >= now()) and j.deleted_at is null)) where id = o.id; end if;
  perform box_put(jsonb_build_object('box_id', p_box, 'block_ids', (select coalesce(jsonb_agg(id), '[]') from blocks where id = any(p_ids)), 'seed_ids', (select coalesce(jsonb_agg(id), '[]') from seeds where id = any(p_ids))), p_at);
  return p_box;
end $$;
-- where a packet stands in its family, level by level: [[{"pcs":32}], [{"no":"PKT-41-A","pcs":15}, {"pcs":17,"open":true}], …] = "32 → 15 + 17"
create or replace function public.packet_lineage(p_box uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b storage_boxes; p storage_boxes; res jsonb := '[]'; lv jsonb; got int; tot int; guard int := 0;
begin
  select * into b from storage_boxes where id = p_box;
  while b.id is not null and b.pkt_letter is not null and guard < 12 loop
    guard := guard + 1; p := null; select * into p from storage_boxes where id = b.parent_box_id;
    select coalesce(jsonb_agg(jsonb_build_object('no', s.box_no, 'pcs', s.made_pcs) order by s.pkt_letter), '[]'), sum(s.made_pcs) into lv, got from storage_boxes s
      where s.pkt_base = b.pkt_base and s.pkt_letter is not null and s.parent_box_id is not distinct from b.parent_box_id and s.holds is not distinct from b.holds;
    tot := case when b.holds = 'seeds' and coalesce(p.holds, '') <> 'seeds' then null else coalesce(p.made_pcs, b.family_pcs) end;
    if tot > got then lv := lv || jsonb_build_array(jsonb_build_object('pcs', tot - got, 'open', true)); end if;
    res := jsonb_build_array(lv) || res;
    if p.id is null or p.pkt_letter is null then
      if tot is not null then res := jsonb_build_array(jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('no', p.box_no, 'pcs', tot)))) || res; end if;
      exit; end if;
    b := p;
  end loop;
  return nullif(res, '[]'::jsonb);
end $$;
-- the pieces of a handover, whatever kind it is
create or replace function public.handover_ids(h handovers) returns uuid[] language sql stable security definer set search_path = public as $$
  select case h.kind when 'laser' then array(select piece_id from laser_job_inputs where job_id = h.id and part_of is null) when 'polish' then array(select piece_id from polish_job_pieces where job_id = h.id and piece_id is not null)
    when 'transfer' then array(select piece_id from dept_transfer_lines where transfer_id = h.id) when 'owner' then array(select piece_id from owner_issue_pieces where issue_id = h.id)
    else array(select (e->>'id')::uuid from jsonb_array_elements(coalesce(h.pieces, '[]')) e) end $$;
-- the packets of a handover as they are when it is saved: the history shows these, also after the pieces moved on
create or replace function public.handover_packs() returns trigger language plpgsql security definer set search_path = public as $$
declare h handovers;
begin
  select * into h from handovers where id = new.id; if h.id is null or h.packets is not null then return null; end if;
  update handovers set packets = (select jsonb_agg(packet_brief(g.b, g.ids) order by g.b) from (
      select x.b, array_agg(x.id) ids from (select u.id, coalesce((select box_id from blocks where id = u.id), (select box_id from seeds where id = u.id),
          (select from_box_id from polish_job_pieces where job_id = h.id and piece_id = u.id limit 1), (select from_box_id from laser_job_inputs where job_id = h.id and piece_id = u.id limit 1),
          case when h.kind = 'owner' then coalesce((select last_box_id from blocks where id = u.id), (select last_box_id from seeds where id = u.id)) end) b from unnest(handover_ids(h)) u(id)) x
        join storage_boxes s on s.id = x.b and s.purpose = 'packet' group by x.b) g) where id = h.id;
  return null;
end $$;
drop trigger if exists handover_packs on public.handovers;
create constraint trigger handover_packs after insert on public.handovers deferrable initially deferred for each row execute function public.handover_packs();
-- an issue taken back: seeds (and stock blocks) go back into the packet they came out of
create or replace function public.pieces_back_to_packet() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'polish_jobs' then
    update blocks k set box_id = x.from_box_id from polish_job_pieces x where x.job_id = new.id and x.from_box_id is not null and k.id = x.piece_id and k.box_id is null and k.status in ('available', 'in_batch', 'finished');
    update seeds k set box_id = x.from_box_id from polish_job_pieces x where x.job_id = new.id and x.from_box_id is not null and k.id = x.piece_id and k.box_id is null and k.status = 'available';
  elsif new.from_box_id is not null then
    update seeds k set box_id = new.from_box_id where k.id = new.piece_id and k.box_id is null and k.status = 'available'; end if;
  return null;
end $$;
drop trigger if exists pieces_back_to_packet on public.polish_jobs; drop trigger if exists pieces_back_to_packet on public.laser_job_inputs;
create constraint trigger pieces_back_to_packet after update of status on public.polish_jobs deferrable initially deferred for each row when (new.status = 'cancelled' and old.status <> 'cancelled') execute function public.pieces_back_to_packet();
create constraint trigger pieces_back_to_packet after update of status on public.laser_job_inputs deferrable initially deferred for each row when (new.status = 'cancelled' and old.status <> 'cancelled') execute function public.pieces_back_to_packet();
-- a seeds packet is named after the batch its seeds came from; every packet says its letter
select pg_temp.patch('public.pe_packet(uuid)', 'pkt_letter', $q$'split_seq', sb.split_seq, 'name', sb.name))$q$, $q$'split_seq', sb.split_seq, 'letter', pkt_letter(sb.pkt_letter), 'holds', sb.holds, 'name', sb.name))$q$);
select pg_temp.patch('public.pe_packet(uuid)', '/* 0179 seeds */', $q$         where h.batch_id is not null group by h.batch_id order by count(*) desc, h.batch_id limit 1)) x) o on true$q$, $q$         where h.batch_id is not null group by h.batch_id order by count(*) desc, h.batch_id limit 1)
        || array(select z.b from (select coalesce(s.from_batch_id, (select c.batch_id from blocks k join batch_cells c on c.block_id = k.id where k.seed_id = s.id order by c.created_at desc limit 1)) b from seeds s   /* 0179 seeds */
              where s.deleted_at is null and (s.box_id = sb.id or (s.last_box_id = sb.id and not exists (select 1 from seeds y2 where y2.box_id = sb.id))) and not exists (select 1 from blocks y3 where sb.id in (y3.box_id, y3.last_box_id))) z
            where z.b is not null group by z.b order by count(*) desc, z.b limit 1)) x) o on true$q$);
select pg_temp.patch('public.packet_codes(uuid[])', 'sd on true', $q$ order by count(*) desc limit 1) o on true$q$, $q$ order by count(*) desc limit 1) o on true
  left join lateral (select pe_packet(sb.id) j where sb.holds = 'seeds') sd on true$q$);
select pg_temp.patch('public.packet_codes(uuid[])', 'pkt_letter', $q$      'machine', o.machine, 'now_machine', case when o.ran <> o.machine then o.ran end, 'run', o.run,$q$, $q$      'letter', pkt_letter(sb.pkt_letter), 'holds', sb.holds,
      'machine', coalesce(o.machine, sd.j->>'machine'), 'now_machine', case when o.ran <> o.machine then o.ran else case when o.machine is null then sd.j->>'now_machine' end end, 'run', coalesce(o.run, sd.j->>'run'),$q$);
select pg_temp.patch('public.scan_lookup(text)', 'PKT-\d+(?:', $q$|PKT-\d+|$q$, $q$|PKT-\d+(?:-[A-Z]{1,2})?|$q$);

-- ── 3. laser: target height, expected slices, a lot of work
create or replace function public.laser_target(p jsonb) returns int language plpgsql immutable as $$
declare v numeric := jnum(p, 'target_um');
begin
  if v is null then return null; end if;
  if v not between 50 and 20000 then raise exception 'TARGET_HEIGHT (the height after the laser is between 50 and 20000 µm)'; end if;
  return round(v)::int;
end $$;
-- a height that cannot be one: 3.24 typed as µm, or 32400 (owner 27-12-2026: warn at ±5 %, stop only here)
create or replace function public.height_unit(p_name text, p_h numeric, p_near numeric) returns void language plpgsql immutable as $$
begin
  if p_h is null then return; end if;
  if p_h < 0.05 or p_h > 25 or (p_near > 0 and (p_h > p_near * 5 or p_h < p_near / 5)) then raise exception 'UNIT_MISTAKE (%: % µm cannot be right, check the unit)', p_name, round(p_h * 1000, 1); end if;
end $$;
select pg_temp.patch('public.laser_issue(jsonb, timestamptz)', '/* 0179 final */', $q$      update blocks set status = 'available' where id = (it->>'piece_id')::uuid and status = 'in_batch';$q$,
$q$      /* 0179 final */ if not replay and exists (select 1 from blocks where id = (it->>'piece_id')::uuid and status = 'finished') then fin := fin || (it->>'piece_id')::uuid; end if;
      update blocks set status = 'available' where id = (it->>'piece_id')::uuid and (status = 'in_batch' or id = any(fin));$q$);
select pg_temp.patch('public.laser_issue(jsonb, timestamptz)', '/* 0179 target */', $q$  if cardinality(fin) > 0 then
    update laser_job_inputs set was_finished$q$, $q$  if not replay then   /* 0179 target */
    update laser_jobs j set target_um = coalesce(laser_target(p), j.sr_target_um), slices_per = nullif(p->>'slices_per', '')::int where j.id = (p->>'job_id')::uuid;
    if not p ? 'sr_target_um' and laser_target(p) <= 5000 then update laser_jobs set sr_target_um = target_um where id = (p->>'job_id')::uuid and 'Seed Remove' = any(processes); end if;   -- phones of before read this one
  end if;
  if cardinality(fin) > 0 then
    update laser_job_inputs set was_finished$q$);
-- back from the laser: Final stays Final (also after Slice / Seed Remove); a piece of a chocolate sent in parts goes back to its batch
create or replace function public.laser_back_to_batch(p_job uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.importing', 'on', true);
  update blocks bl set status = 'finished' from laser_job_inputs i
   where i.job_id = p_job and i.piece_type = 'block' and i.piece_id = bl.id and i.was_finished and bl.status = 'available' and i.status in ('received', 'cancelled');
  update blocks bl set status = 'in_batch' from laser_job_inputs i
   where i.job_id = p_job and i.piece_type = 'block' and i.piece_id = bl.id and i.status in ('received', 'cancelled') and bl.status = 'available'
     and (i.part_of is not null or (select batch_id from laser_jobs where id = p_job) is not null);
  perform set_config('app.importing', 'off', true);
end $$;
create or replace function public.laser_receive_pkt_block(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb := laser_receive_pkt_block_core(p, p_at);
begin perform laser_mark_return(p, array[(p->>'input_id')::uuid]); perform laser_back_to_batch((p->>'job_id')::uuid); return r; end $$;

-- the batch of a piece, as long as it is one of its pieces
create or replace function public.piece_cell(p_block uuid) returns public.batch_cells language sql stable security definer set search_path = public as $$
  select bc.* from batch_cells bc join batches b on b.id = bc.batch_id where bc.block_id = p_block and bc.held_at_cycle is null and bc.released_at is null and bc.deleted_at is null and b.deleted_at is null and b.status <> 'cancelled'
   order by b.loaded_at desc nulls last limit 1 $$;

-- the most these lines can weigh together: what was issued, less what other parts of the same chocolate weighed already
create or replace function public.laser_lot_limit(p_job uuid, p_ins uuid[]) returns numeric language plpgsql stable security definer set search_path = public as $$
declare r laser_job_inputs; begin
  select x.* into r from laser_job_inputs i join laser_job_inputs x on x.id = coalesce(i.part_of, i.id) where i.id = any(p_ins) and x.full_weight is not null limit 1;
  if r.id is not null then return r.full_weight - coalesce((select sum(o.weight) from laser_job_outputs o join laser_job_inputs y on y.id = o.input_id where r.id in (y.id, y.part_of) and o.input_id <> all(p_ins) and o.deleted_at is null), 0); end if;
  if not exists (select 1 from laser_job_inputs where id = any(p_ins) and issue_weight is null) then return (select sum(issue_weight) from laser_job_inputs where id = any(p_ins)); end if;
  return (select nullif(input_weight, 0) from laser_jobs where id = p_job) - coalesce((select sum(o.weight) from laser_job_outputs o where o.job_id = p_job and o.input_id <> all(p_ins) and o.deleted_at is null), 0);
end $$;

-- One lot of laser work: rows = one line per piece that is sent NOW, one ct for all blocks and one for all seeds.
--   {kind:'lot', input_id: the chocolate (none for blocks / seeds), layout_version, blocks_total, seeds_total,
--    rows: [{cell_no (chocolate) | input_id, before, height, weight?, hold, reason, seed:{before,height,weight?}, slices:[{before,height,weight?}], main_remains}]}
create or replace function public.laser_lot(j laser_jobs, w jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := current_person_id(); procs text[] := coalesce(j.processes, '{}'); facing boolean := 'Same Ht Facing' = any(coalesce(j.processes, '{}'));
  ci laser_job_inputs; i laser_job_inputs; ch chocolates; c cycles; bc batch_cells; r jsonb; x jsonb; sd jsonb; k blocks; s seeds; src laser_job_inputs;
  ins uuid[] := '{}'; bl uuid[] := '{}'; bl0 uuid[] := '{}'; sl uuid[] := '{}'; sl0 uuid[] := '{}'; bids uuid[] := '{}'; made jsonb := '[]'; kids jsonb := '[]';
  nm text; pid uuid; pno text; ptype text; cno int; bh numeric; wt numeric; held boolean; conv boolean; remain boolean; cut numeric; n int := 0; nheld int := 0; nall int; share numeric := 1; hs numeric; ht numeric; hn int;
  bown numeric := 0; sown numeric := 0; heldw numeric := 0; btot numeric; stot numeric; tot numeric; lim numeric; sn bigint; sno text; sid uuid; white uuid; t2 uuid; first uuid; v_mode text; b record;
begin
  select id into white from colors where code = 'WHITE'; select id into t2 from stress_types where code = 'T2';
  if jsonb_array_length(coalesce(w->'rows', '[]')) = 0 then raise exception 'NO_PIECES (enter at least one piece)'; end if;
  if nullif(w->>'input_id', '') is not null then   -- ── a chocolate: number every piece once, now
    ci := laser_input(j.id, (w->>'input_id')::uuid);
    if ci.piece_type <> 'chocolate' then raise exception 'NOT_A_CHOCOLATE %', ci.piece_no; end if;
    perform layout_guard('laser.receive_separate', w);
    select * into ch from chocolates where id = ci.piece_id for update; select * into c from cycles where id = ch.origin_cycle_id;
    if c.id is null then raise exception 'CHOCOLATE_HAS_NO_CYCLE %', ch.chocolate_no; end if;
    for bc in select * from batch_cells where batch_id = ch.batch_id and held_at_cycle is null order by cell_no loop
      if bc.seed_id is not null then
        pid := seed_to_block(bc.id, null, null, p_at, 'in_batch', 'laser_job', j.id);
        made := made || jsonb_build_array(jsonb_build_object('cell_no', bc.cell_no, 'block_no', (select block_no from blocks where id = pid)));
      else update blocks set weight = null, height = coalesce((select final_height from cycle_cell_heights where cycle_id = c.id and cell_id = bc.id), height) where id = bc.block_id; end if;   -- its ct from before it grew is no longer true
    end loop;
    select count(*), sum(k2.height), sum(k2.height) filter (where bc2.cell_no in (select (e->>'cell_no')::int from jsonb_array_elements(w->'rows') e)), count(k2.height) into nall, ht, hs, hn
      from batch_cells bc2 join blocks k2 on k2.id = bc2.block_id where bc2.batch_id = ch.batch_id and bc2.held_at_cycle is null;
    n := (select count(distinct (e->>'cell_no')::int) from jsonb_array_elements(w->'rows') e);
    if n <> jsonb_array_length(w->'rows') or n <> (select count(*) from batch_cells where batch_id = ch.batch_id and held_at_cycle is null and cell_no in (select (e->>'cell_no')::int from jsonb_array_elements(w->'rows') e)) then raise exception 'UNKNOWN_CELL (a piece number that is not in this chocolate)'; end if;
    perform set_config('app.importing', 'on', true); update chocolates set status = 'consumed', current_weight = 0 where id = ch.id; perform set_config('app.importing', 'off', true);
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, from_status, to_status, weight, batch_id, cycle_id, site_id, note, person_id, ref_table, ref_id)
    values ('chocolate', ch.id, ch.chocolate_no, 'separated', p_at, 'at_laser', 'consumed', ci.issue_weight, ch.batch_id, c.id, j.site_id, nall || ' pieces, each keeps its number', me, 'laser_job', j.id);
    if n < nall then   -- the rest stays on this job, piece by piece
      share := case when hn = nall and ht > 0 then hs / ht else n::numeric / nall end;
      insert into laser_job_inputs(id, job_id, piece_type, piece_id, piece_no, issue_length, issue_width, issue_height, part_of, was_finished)
      select md5(ci.id || k2.id::text)::uuid, j.id, 'block', k2.id, k2.block_no, k2.length, k2.width, k2.height, ci.id, coalesce(c.is_final, false)
        from batch_cells bc2 join blocks k2 on k2.id = bc2.block_id where bc2.batch_id = ch.batch_id and bc2.held_at_cycle is null and bc2.cell_no not in (select (e->>'cell_no')::int from jsonb_array_elements(w->'rows') e);
      perform set_config('app.importing', 'on', true); update blocks set status = 'at_laser' where id in (select piece_id from laser_job_inputs where part_of = ci.id); perform set_config('app.importing', 'off', true);
      update laser_job_inputs set full_weight = issue_weight, issue_weight = round(issue_weight * share, 4) where id = ci.id;   -- lines without a ct share the rest of the job (laser_job_totals)
      update laser_jobs set batch_id = coalesce(batch_id, ch.batch_id) where id = j.id;   -- its batch waits for the pieces still here (cycle.start asks this)
    end if;
    ins := array[ci.id]; bids := array[ch.batch_id]; n := 0;
  end if;

  for r in select value from jsonb_array_elements(w->'rows') loop   -- ── each piece
    held := coalesce((r->>'hold')::boolean, false); k := null; s := null;
    if ci.id is not null then
      i := ci; select * into bc from batch_cells where batch_id = ch.batch_id and held_at_cycle is null and cell_no = (r->>'cell_no')::int; ptype := 'block'; pid := bc.block_id;
    else i := laser_input(j.id, (r->>'input_id')::uuid);
      if i.piece_type = 'chocolate' then raise exception 'ONE_CHOCOLATE_PER_SEND (send each chocolate on its own, with its own photo)'; end if;
      ins := ins || i.id; ptype := i.piece_type; pid := i.piece_id; bc := null; if ptype = 'block' then bc := piece_cell(pid); end if;
      if n > 0 and i.part_of is distinct from src.id then raise exception 'ONE_CHOCOLATE_PER_SEND (these pieces come from different chocolates: send each on its own)'; end if;
      select * into src from laser_job_inputs where id = i.part_of;
      if bc.id is not null and (src.id is not null or j.batch_id = bc.batch_id) then select * into c from cycles where batch_id = bc.batch_id and status = 'completed' and deleted_at is null order by cycle_no desc limit 1; bids := bids || bc.batch_id; else bc := null; c := null; end if;
    end if;
    first := coalesce(first, i.id); cno := bc.cell_no;
    if ptype = 'block' then select * into k from blocks where id = pid for update; pno := k.block_no; else select * into s from seeds where id = pid for update; pno := s.seed_no; end if;
    nm := case when cno is not null then 'piece ' || cno else pno end; n := n + 1; wt := jnum(r, 'weight'); bh := coalesce(jnum(r, 'before'), k.height, s.height);
    if held then
      if bc.id is null then raise exception 'HOLD_ONLY_IN_BATCH (%: only a piece of a batch can be held)', nm; end if;
      if coalesce(wt, 0) <= 0 then raise exception 'WEIGHT_REQUIRED (held piece %: weigh it on its own)', cno; end if;
      update batch_cells set held_at_cycle = c.cycle_no + 1, hold_reason = coalesce(nullif(r->>'reason', ''), 'Held at laser') where id = bc.id;
      perform app_event('held'); perform set_config('app.event_note', 'Held at laser: ' || coalesce(nullif(r->>'reason', ''), '-'), true);
      update blocks set weight = wt, status = case when i.was_finished or c.is_final then 'finished' else 'in_batch' end, last_box_id = coalesce(box_id, last_box_id), box_id = null where id = pid;
      perform app_event(null); perform set_config('app.event_note', '', true);
      insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, height, height_before) values (j.id, i.id, case when ci.id is not null then 'cell_piece' else 'same_piece' end, 'block', pid, pno, cno, wt, k.height, jnum(r, 'before'));
      heldw := heldw + wt; nheld := nheld + 1;
      update laser_job_inputs set status = 'received', received_at = p_at, mode = case when ci.id is not null then 'separate' else 'facing' end where id = i.id and status = 'pending' and ci.id is null;
      continue;
    end if;
    x := coalesce(r->'slices', '[]'); sd := case when jsonb_typeof(r->'seed') = 'object' then r->'seed' end; remain := coalesce((r->>'main_remains')::boolean, false); conv := jsonb_array_length(x) > 0 and not remain;
    if ptype = 'seed' and (jsonb_array_length(x) > 0 or sd is not null) then raise exception 'SEEDS_GO_TO_FACING_ONLY'; end if;
    if jsonb_array_length(x) > 0 and not 'Slice' = any(procs) then raise exception 'SLICE_NOT_ISSUED (tick Slice at issue)'; end if;
    if 'Slice' = any(procs) and not 'Seed Remove' = any(procs) and jsonb_array_length(x) = 0 and coalesce((r->>'uncut')::boolean, false) is not true then raise exception 'AT_LEAST_ONE_SLICE_REQUIRED (%)', nm; end if;
    if 'Seed Remove' = any(procs) and sd is null and not conv and k.seed_id is not null and not k.seed_separated and k.parent_block_id is null and coalesce((r->>'uncut')::boolean, false) is not true then raise exception 'SEED_REQUIRED (%: enter the seed that came off)', nm; end if;
    if not conv then
      perform laser_send_part(r, nm, false, facing or sd is not null or remain);
      perform height_unit(nm, jnum(r, 'height'), bh); end if;
    perform height_unit(nm || ' before', jnum(r, 'before'), coalesce(k.height, s.height));
    if jsonb_array_length(x) > 0 then   -- kerf: the slices (and the block that stays) come out of the height of the block
      if coalesce(jnum(r, 'before'), 0) <= 0 then raise exception 'HEIGHT_REQUIRED (%: height of the block before slicing)', nm; end if;
      cut := 0;
      for sd in select value from jsonb_array_elements(x) loop perform laser_send_part(sd, 'a slice of ' || nm, false, true); perform height_unit('a slice of ' || nm, jnum(sd, 'before'), null); perform height_unit('a slice of ' || nm, jnum(sd, 'height'), null);
        cut := cut + greatest(jnum(sd, 'before'), jnum(sd, 'height')); end loop;
      if remain then cut := cut + jnum(r, 'height'); end if;
      if cut > jnum(r, 'before') then raise exception 'KERF (%: % µm of slices do not fit in a block of % µm)', nm, round(cut * 1000), round(jnum(r, 'before') * 1000); end if;
      sd := case when jsonb_typeof(r->'seed') = 'object' then r->'seed' end;
    end if;
    if sd is not null then perform laser_send_part(sd, 'seed of ' || nm, false, true); perform height_unit('seed of ' || nm, jnum(sd, 'height'), null); end if;
    -- the piece itself
    v_mode := case when jsonb_array_length(x) > 0 then 'slice' when sd is not null then 'seed_removal' when ci.id is not null then 'separate' else 'facing' end;
    if conv then
      perform app_event('sliced'); perform set_config('app.event_note', 'Sliced into ' || jsonb_array_length(x) || ' seed' || case when jsonb_array_length(x) = 1 then '' else 's' end || ', nothing of the block is left', true);
      update blocks set status = 'consumed', weight = null where id = pid; update weighed_lot_pieces set is_current = false where piece_id = pid and is_current;
      if bc.id is not null then update batch_cells set held_at_cycle = coalesce(c.cycle_no, 0) + 1, hold_reason = 'Sliced into seeds', released_at = p_at, released_to = 'sliced' where id = bc.id; end if;
    else
      perform app_event(case v_mode when 'slice' then 'sliced' when 'seed_removal' then 'seed_removed' when 'separate' then 'separated' else 'faced' end);
      perform set_config('app.event_note', case when ci.id is not null then 'Separated at laser from ' || ch.chocolate_no || ', keeps its number' else '' end, true);
      if ptype = 'seed' then update seeds set weight = wt, length = coalesce(jnum(r, 'length'), length), width = coalesce(jnum(r, 'width'), width), height = jnum(r, 'height'), size_band_id = coalesce(band_for_height(jnum(r, 'height')), size_band_id), status = 'available' where id = pid;
      else update blocks set weight = wt, length = coalesce(jnum(r, 'length'), length), width = coalesce(jnum(r, 'width'), width), height = jnum(r, 'height'), size_band_id = coalesce(band_for_height(jnum(r, 'height')), size_band_id),
             seed_separated = seed_separated or (sd is not null and seed_id is null), status = case when i.was_finished or (bc.id is not null and c.is_final) then 'finished' when bc.id is not null then 'in_batch' else 'available' end where id = pid; end if;
      insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, length, width, height, height_before)
      values (j.id, i.id, case when ci.id is not null then 'cell_piece' else 'same_piece' end, ptype, pid, pno, cno, wt, jnum(r, 'length'), jnum(r, 'width'), jnum(r, 'height'), jnum(r, 'before'));
      if ptype = 'seed' then sl := sl || pid; if wt > 0 then sown := sown + wt; else sl0 := sl0 || pid; end if;
      else bl := bl || pid; if wt > 0 then bown := bown + wt; else bl0 := bl0 || pid; end if; end if;
    end if;
    perform app_event(null); perform set_config('app.event_note', '', true);
    if sd is not null then   -- the mother seed: its own number again
      if k.seed_id is null or k.seed_separated or k.parent_block_id is not null then raise exception 'NO_SEED_ATTACHED (%)', nm; end if;
      select * into s from seeds where id = k.seed_id for update;
      perform set_config('app.importing', 'on', true);
      update seeds set weight = jnum(sd, 'weight'), height = jnum(sd, 'height'), length = coalesce(jnum(sd, 'length'), length), width = coalesce(jnum(sd, 'width'), width), size_band_id = coalesce(band_for_height(jnum(sd, 'height')), size_band_id) where id = s.id;
      perform set_config('app.importing', 'off', true);
      insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, length, width, height, height_before)
      values (j.id, i.id, 'recovered_seed', 'seed', s.id, s.seed_no, cno, jnum(sd, 'weight'), jnum(sd, 'length'), jnum(sd, 'width'), jnum(sd, 'height'), jnum(sd, 'before'));
      if conv then   -- the block is gone: only the seed changes
        perform app_event('seed_removed'); update seeds set status = 'available' where id = s.id; perform app_event(null); update blocks set seed_separated = true where id = pid;
      else perform block_seed_remove(pid, p_at, j.id); end if;
      sl := sl || s.id; if jnum(sd, 'weight') > 0 then sown := sown + jnum(sd, 'weight'); else sl0 := sl0 || s.id; end if;
    end if;
    for sd in select value from jsonb_array_elements(x) loop   -- each slice: a new seed that knows its block and batch
      sn := next_number('barcode_seed'); sno := 'S' || sn;
      perform app_event('sliced'); perform set_config('app.event_note', 'Sliced from block ' || pno || coalesce(' · ' || (select batch_no from batches where id = coalesce(bc.batch_id, (piece_cell(pid)).batch_id)), ''), true);
      insert into seeds(seed_no, barcode, site_id, size_band_id, color_id, stress_id, weight, length, width, height, status, origin, from_block_id, from_batch_id)
      values (sno, '1' || lpad(sn::text, 9, '0'), j.site_id, band_for_height(jnum(sd, 'height')), coalesce(k.color_id, white), coalesce(k.stress_id, t2), jnum(sd, 'weight'), coalesce(jnum(sd, 'length'), k.length), coalesce(jnum(sd, 'width'), k.width), jnum(sd, 'height'), 'available', 'slice', pid,
              coalesce(bc.batch_id, (select x2.batch_id from batch_cells x2 join batches y on y.id = x2.batch_id where x2.block_id = pid order by y.loaded_at desc nulls last limit 1), (select z.batch_id from chocolates z where z.id = k.chocolate_id))) returning id into sid;
      perform app_event(null); perform set_config('app.event_note', '', true);
      insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, length, width, height, height_before)
      values (j.id, i.id, 'child_plate', 'seed', sid, sno, cno, jnum(sd, 'weight'), jnum(sd, 'length'), jnum(sd, 'width'), jnum(sd, 'height'), jnum(sd, 'before'));
      kids := kids || jsonb_build_array(jsonb_build_object('cell_no', cno, 'seed_no', sno, 'from', pno));
      sl := sl || sid; if jnum(sd, 'weight') > 0 then sown := sown + jnum(sd, 'weight'); else sl0 := sl0 || sid; end if;
    end loop;
    if ci.id is null then update laser_job_inputs set status = 'received', received_at = p_at, mode = v_mode where id = i.id; end if;
  end loop;
  if cardinality(bl) + cardinality(sl) = 0 then raise exception 'NO_PIECES (every piece is on hold: take at least one off hold)'; end if;

  -- ── ct: one for the blocks, one for the seeds; pieces weighed on their own count inside it
  btot := case when cardinality(bl0) = 0 then bown else jnum(w, 'blocks_total') end; stot := case when cardinality(sl0) = 0 then sown else jnum(w, 'seeds_total') end;
  if cardinality(bl0) > 0 and coalesce(btot, 0) <= 0 then raise exception 'TOTAL_WEIGHT_REQUIRED (weigh all blocks together)'; end if;
  if cardinality(sl0) > 0 and coalesce(stot, 0) <= 0 then raise exception 'TOTAL_WEIGHT_REQUIRED (weigh all seeds together)'; end if;
  if (cardinality(bl0) > 0 and btot <= bown) or (cardinality(sl0) > 0 and stot <= sown) then raise exception 'TOTAL_WEIGHT_TOO_SMALL (the pieces weighed one by one are already %)', case when btot <= bown then bown else sown end; end if;
  tot := btot + stot + heldw;
  lim := laser_lot_limit(j.id, ins);
  if tot > lim then raise exception 'WEIGHT_CANNOT_GROW (% > % ct)', tot, lim; end if;
  if cardinality(bl0) > 0 then
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight, lot) values (j.id, first, 'cell_piece', 'chocolate', ch.id, coalesce(ch.chocolate_no, 'All blocks'), btot - bown, 'blocks');
    perform weigh_lot('laser', first, j.site_id, p_at, btot - bown, bl0); end if;
  if cardinality(sl0) > 0 then
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight, lot) values (j.id, first, 'cell_piece', 'chocolate', ch.id, 'All seeds', stot - sown, 'seeds');
    perform weigh_lot('laser_seeds', first, j.site_id, p_at, stot - sown, sl0); end if;

  -- ── the batch goes on with its blocks only
  perform set_config('app.lot_moves', 'on', true);
  if ci.id is not null then
    if share < 1 then update laser_job_inputs set issue_weight = greatest(issue_weight, tot) where id = ci.id; end if;   -- the rest can never weigh more than what is left of the chocolate
    update cycles set output_type = 'pieces', output_weight = btot + coalesce((select full_weight - issue_weight from laser_job_inputs where id = ci.id), 0) where id = c.id;   -- the part still here with its share, until it is weighed
  elsif src.id is not null then
    update cycles set output_weight = greatest(output_weight - (src.full_weight - src.issue_weight) * cardinality(ins) / (select count(*) from laser_job_inputs where part_of = src.id) + btot, 0) where id = (select origin_cycle_id from chocolates where id = src.piece_id) and output_type = 'pieces';
  elsif cardinality(bids) > 0 and stot + heldw > 0 then update cycles set output_weight = greatest(output_weight - stot - heldw, 0) where id = c.id and output_type = 'pieces' and output_weight is not null; end if;
  perform set_config('app.lot_moves', '', true);
  for b in select distinct u.id from unnest(bids) u(id) loop
    update batches set total_pieces = (select count(*) from batch_cells where batch_id = b.id and held_at_cycle is null) where id = b.id;
    update batches set status = 'completed', notes = concat_ws(' · ', nullif(notes, ''), 'Every block was sliced into seeds') where id = b.id and status in ('loaded', 'growing')
      and not exists (select 1 from batch_cells where batch_id = b.id and deleted_at is null and released_at is null) and not exists (select 1 from machine_state where batch_id = b.id);
  end loop;
  if ci.id is not null then update laser_job_inputs set status = 'received', received_at = p_at, mode = 'separate' where id = ci.id; end if;
  perform laser_mark_return(jsonb_build_object('job_id', j.id, 'returned_by', me), ins);
  perform laser_job_totals(j.id, p_at);
  return jsonb_build_object('inputs', to_jsonb(ins), 'pieces', n - nheld, 'held', nheld, 'new_blocks', made, 'new_seeds', kids, 'left', (select count(*) from laser_job_inputs where job_id = j.id and status = 'pending'));
end $$;
-- the packets of what one send made: blocks and seeds each their own
create or replace function public.laser_pack(p_send uuid, p_job uuid, p_ins uuid[], p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare j laser_jobs; root laser_job_inputs; bl uuid[]; sl uuid[]; par uuid; base text; split boolean; fam int; bx uuid; sx uuid;
begin
  select * into j from laser_jobs where id = p_job;
  select array_agg(distinct o.piece_id) filter (where o.piece_type = 'block'), array_agg(distinct o.piece_id) filter (where o.piece_type = 'seed') into bl, sl from laser_job_outputs o
   where o.input_id = any(p_ins) and o.deleted_at is null and o.piece_type in ('block', 'seed') and not exists (select 1 from batch_cells x where x.block_id = o.piece_id and x.held_at_cycle is not null and x.released_at is null);
  bl := coalesce(bl, '{}'); sl := coalesce(sl, '{}');
  select r.* into root from laser_job_inputs i join laser_job_inputs r on r.id = coalesce(i.part_of, i.id) where i.id = any(p_ins) and r.piece_type = 'chocolate' limit 1;
  select x.b into par from (select coalesce((select s.id from blocks k join storage_boxes s on s.id = k.box_id and s.purpose = 'packet' where k.id = i.piece_id), i.from_box_id) b from laser_job_inputs i where i.id = any(p_ins)) x where x.b is not null group by x.b order by count(*) desc, x.b limit 1;
  if root.id is not null and par is null then
    base := root.pkt_base; split := base is not null or exists (select 1 from laser_job_inputs where part_of = root.id and status = 'pending'); fam := (select count(*) from laser_job_inputs where part_of = root.id) + (select count(*) from laser_job_outputs where input_id = root.id and role = 'cell_piece' and piece_type = 'block');
  elsif par is not null then
    split := exists (select 1 from laser_job_inputs i join storage_boxes f on f.id = i.from_box_id where i.job_id = j.id and i.status <> 'cancelled' and not (i.id = any(p_ins)) and coalesce(f.pkt_base, f.box_no) = (select coalesce(pkt_base, box_no) from storage_boxes where id = par));
  else base := j.pkt_base; split := base is not null or exists (select 1 from laser_job_inputs i where i.job_id = j.id and i.status <> 'cancelled' and not (i.id = any(p_ins))); fam := (select count(*) from laser_job_inputs where job_id = j.id and status <> 'cancelled'); end if;
  split := split or (cardinality(bl) > 0 and cardinality(sl) > 0);
  if par is null and not split and cardinality(bl) + cardinality(sl) = 1 then return '[]'; end if;   -- one loose piece needs no packet
  if par is null and split and base is null then base := 'PKT-' || next_number('packet_no');
    if root.id is not null then update laser_job_inputs set pkt_base = base where id = root.id; else update laser_jobs set pkt_base = base where id = j.id; end if; end if;
  bx := packet_for(j.site_id, bl, 'blocks', par, base, split, md5(p_send || '-blocks')::uuid, fam, p_at);
  sx := packet_for(j.site_id, sl, 'seeds', par, base, split, md5(p_send || '-seeds')::uuid, null, p_at);
  return coalesce((select jsonb_agg(packet_brief(u.id, u.ids)) from (values (bx, bl), (sx, sl)) u(id, ids) where u.id is not null), '[]');
end $$;
select pg_temp.patch('public.laser_send(jsonb, timestamptz)', '/* 0179 lot */', $q$  for w in select value from jsonb_array_elements(p->'work') loop
    i := laser_input($q$, $q$  for w in select value from jsonb_array_elements(p->'work') loop
    if w->>'kind' = 'lot' then   /* 0179 lot */
      if jsonb_array_length(p->'work') > 1 then raise exception 'ONE_LOT_PER_SEND (send this lot on its own, with its own photo)'; end if;
      r := laser_lot(j, w, p_at); ids := array(select (e #>> '{}')::uuid from jsonb_array_elements(r->'inputs') e); r := r - 'inputs'; continue; end if;
    i := laser_input($q$);
select pg_temp.patch('public.laser_send(jsonb, timestamptz)', '/* 0179 pack */', $q$  select sum(weight) into wout from laser_job_outputs where send_id = sid;$q$, $q$  if p->>'dest' = 'polish' or p#>>'{work,0,kind}' = 'lot' then r := r || jsonb_build_object('packets', laser_pack(sid, j.id, ids, p_at)); end if;   /* 0179 pack */
  update work_drafts set data = null, version = version + 1, updated_by = me, updated_at = now() where kind = 'laser' and ref_id = j.id and data is not null;
  select sum(weight) into wout from laser_job_outputs where send_id = sid;$q$);
-- the ct of a lot is weighed by laser_lot itself; a corrected total still moves it
create or replace function public.weigh_from_laser() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then perform weigh_lot_fix(case when new.lot = 'seeds' then 'laser_seeds' else 'laser' end, new.input_id, new.weight); return null; end if;
  if new.lot is not null then return null; end if;   -- 0179
  perform weigh_lot('laser', new.input_id, (select site_id from laser_jobs where id = new.job_id), coalesce(new.created_at, now()), new.weight,
    array(select o.piece_id from laser_job_outputs o where o.input_id = new.input_id and o.role = 'cell_piece' and o.piece_type <> 'chocolate' and coalesce(o.weight, 0) = 0 and o.deleted_at is null));
  return null;
end $$;
select pg_temp.patch('public.weigh_grown()', 'app.lot_moves', $q$  if new.output_weight is distinct from old.output_weight then$q$, $q$  if new.output_weight is distinct from old.output_weight and coalesce(current_setting('app.lot_moves', true), '') <> 'on' then$q$);
-- a chocolate sent in parts: the cycle's ct is already the ct after the laser, so the job's loss never comes off again (the rule of 0178, in its three places)
do $$ declare f text; begin
  foreach f in array array['batch_weight_now(uuid)', (select oid::regprocedure::text from pg_proc where proname = 'floor_batch_json' and pronamespace = 'public'::regnamespace), (select oid::regprocedure::text from pg_proc where proname = 'floor_snapshot' and pronamespace = 'public'::regnamespace)] loop
    perform pg_temp.patch(f::regprocedure, '0179 part', $q$      and lc.output_weight <= (select sum(o.weight) from laser_job_outputs o where o.input_id = li.id and o.role = 'cell_piece' and o.deleted_at is null)) /* 0178 loss */$q$,
      $q$      and (li.full_weight is not null /* 0179 part */ or lc.output_weight <= (select sum(o.weight) from laser_job_outputs o where o.input_id = li.id and o.role = 'cell_piece' and o.deleted_at is null))) /* 0178 loss */$q$);
  end loop;
end $$;
-- what the laser board shows more: target, expected slices, where each piece of a part belongs, its packet, a saved draft
select pg_temp.patch('public.laser_snapshot_core()', '''target_um''', $q$'sr_target_um', j.sr_target_um, 'by',$q$, $q$'sr_target_um', j.sr_target_um, 'target_um', j.target_um, 'slices_per', j.slices_per,
        'draft', (select jsonb_build_object('by', (select name from people where id = d.updated_by), 'at', d.updated_at) from work_drafts d where d.kind = 'laser' and d.ref_id = j.id and d.data is not null), 'by',$q$);
select pg_temp.patch('public.laser_snapshot_core()', '''part_of''', $q$                     'batch_no', (select bt.batch_no from chocolates ch join batches bt on bt.id = ch.batch_id where ch.id = i.piece_id),$q$,
$q$                     'part_of', i.part_of, 'full_weight', i.full_weight, 'cell_no', case when i.piece_type = 'block' and i.status = 'pending' then (piece_cell(i.piece_id)).cell_no end,
                     'packet', (select box_no from storage_boxes where id = i.from_box_id),
                     'batch_no', (select bt.batch_no from chocolates ch join batches bt on bt.id = ch.batch_id where ch.id = coalesce((select x.piece_id from laser_job_inputs x where x.id = i.part_of), i.piece_id)),$q$);
select pg_temp.patch('public.laser_snapshot_core()', '/* 0179 run */', $q$'machine', (select m.code from chocolates ch join cycles c on c.id = ch.origin_cycle_id join machines m on m.id = c.machine_id where ch.id = i.piece_id),
                     'run', (select cycle_batch_name(ch.origin_cycle_id) from chocolates ch where ch.id = i.piece_id),$q$,
$q$'machine', (select m.code from chocolates ch join cycles c on c.id = ch.origin_cycle_id join machines m on m.id = c.machine_id where ch.id = coalesce((select x.piece_id from laser_job_inputs x where x.id = i.part_of), i.piece_id)),   /* 0179 run */
                     'run', (select cycle_batch_name(ch.origin_cycle_id) from chocolates ch where ch.id = coalesce((select x.piece_id from laser_job_inputs x where x.id = i.part_of), i.piece_id)),$q$);
select pg_temp.patch('public.open_job(text, uuid)', '''target_um''', $q$'sr_target_um', l.sr_target_um, 'notes', l.notes,$q$, $q$'sr_target_um', l.sr_target_um, 'target_um', l.target_um, 'slices_per', l.slices_per, 'notes', l.notes,$q$);   -- what a scan of a lot at the laser shows
-- an Admin may correct the target and the expected slices of an open job
select pg_temp.patch('public.job_edit(jsonb, timestamptz)', '/* 0179 was */', $q$    was := jsonb_build_object('processes', to_jsonb(l.processes), 'sr_target_um', l.sr_target_um, 'notes', l.notes);$q$,
$q$    if s ? 'target_um' and not s ? 'sr_target_um' and 'Seed Remove' = any(pr) and coalesce(laser_target(s), 0) <= 5000 then um := laser_target(s); end if;
    was := jsonb_build_object('processes', to_jsonb(l.processes), 'sr_target_um', l.sr_target_um, 'notes', l.notes, 'target_um', l.target_um, 'slices_per', l.slices_per);   /* 0179 was */$q$);
select pg_temp.patch('public.job_edit(jsonb, timestamptz)', '/* 0179 nw */', $q$'notes', case when s ? 'notes' then nullif(trim(s->>'notes'), '') else l.notes end);$q$,
$q$'notes', case when s ? 'notes' then nullif(trim(s->>'notes'), '') else l.notes end,   /* 0179 nw */
      'target_um', case when s ? 'target_um' then laser_target(s) when s ? 'sr_target_um' and l.target_um is not distinct from l.sr_target_um then um else l.target_um end,
      'slices_per', case when s ? 'slices_per' then nullif(s->>'slices_per', '')::int else l.slices_per end);$q$);
select pg_temp.patch('public.job_edit(jsonb, timestamptz)', '/* 0179 set */', $q$sr_target_um = um, notes = nw->>'notes' where id = l.id;$q$,
$q$sr_target_um = um, notes = nw->>'notes', target_um = (nw->>'target_um')::int, slices_per = (nw->>'slices_per')::int where id = l.id;   /* 0179 set */$q$);

-- ── 4. laser → polish waits for a Shift Incharge or an Admin
-- who may approve: a Shift Incharge or an Admin of the place (never the owner)
create or replace function public.may_release(p_person uuid, p_site uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from people p where p.id = p_person and p.role in ('admin', 'supervisor') and p.active and p.deleted_at is null and not coalesce(p.is_owner, false)
    and (p.role = 'admin' or p.home_site_id = p_site or exists (select 1 from person_sites x where x.person_id = p.id and x.site_id = p_site))) $$;
create or replace function public.handover_for_me(h handovers, me uuid) returns boolean language sql stable security definer set search_path = public as $$
  select me is not null and case when h.gate = 'polish' then   -- 0179: any of them may cover for the one chosen, never who sent it
      me is distinct from h.from_person and me is distinct from (select person_id from laser_sends where id = h.send_id) and may_release(me, h.site_id)
    else (h.to_person = me or (h.kind = 'laser' and h.from_person is distinct from me and exists (
    select 1 from people p where p.id = me and p.role = 'laser' and p.active and p.deleted_at is null and not coalesce(p.is_owner, false)
      and (p.home_site_id = h.site_id or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = h.site_id))))) end $$;
create or replace function public.gate_approver(p_site uuid, p_want uuid, p_sender uuid) returns uuid language plpgsql stable security definer set search_path = public as $$
declare me uuid := current_person_id(); r uuid;
begin
  if p_want is not null then
    if not may_release(p_want, p_site) then raise exception 'APPROVER_REQUIRED (choose an Admin or a Shift Incharge)'; end if;
    if p_want = me or p_want = p_sender then raise exception 'NOT_YOUR_OWN (somebody else must approve what you send)'; end if;
    return p_want; end if;
  r := lab_office_admin(p_site);   -- a phone of before names nobody: the Lab Office admin
  if r is null or r = me or r = p_sender then
    select id into r from people where id is distinct from me and id is distinct from p_sender and may_release(id, p_site) order by (role = 'admin') desc, name limit 1; end if;
  if r is null then raise exception 'APPROVER_REQUIRED (no Admin or Shift Incharge to approve it)'; end if;
  return r;
end $$;
create or replace function public.laser_send_go(p_send uuid, p_only uuid[], p_hand uuid, p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare s laser_sends; j laser_jobs; adm uuid; who uuid; bid uuid; pol uuid[]; r jsonb := '{}'::jsonb; pcs jsonb; hid uuid; gid uuid; app uuid; wh jsonb := p->'to_polish';
        why text := nullif(trim(coalesce(p->>'override_reason', '')), ''); faced boolean;
begin
  select * into s from laser_sends where id = p_send; select * into j from laser_jobs where id = s.job_id;
  adm := lab_office_admin(j.site_id);
  if p->>'dest' = 'polish' then
    if nullif(p->>'to_person', '') is not null then   -- who takes it to polish: a phone of before asks the laser, now the approver says it
      select id into who from people where id = (p->>'to_person')::uuid and role = 'polish' and active and deleted_at is null and not coalesce(is_owner, false);
      if who is null then raise exception 'POLISH_PERSON_REQUIRED (choose who takes it to polish)'; end if; end if;
    app := gate_approver(j.site_id, nullif(p->>'approver', '')::uuid, s.person_id);
    if exists (select 1 from laser_job_outputs where send_id = p_send and piece_type = 'chocolate' and role = 'same_piece') then
      raise exception 'SEPARATE_FIRST (a whole chocolate cannot be polished: send it to the Lab Office Vault)'; end if;
    select coalesce(max(ch.batch_id::text)::uuid, j.batch_id) into bid from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id and i.piece_type = 'chocolate'
      join chocolates ch on ch.id = i.piece_id where o.send_id = p_send;
    -- pieces of a batch keep their place in it; what is held goes to the vault; seeds of a batch go to polish only when that was asked
    select array_agg(distinct o.piece_id) into pol from laser_job_outputs o where o.send_id = p_send and o.deleted_at is null and o.piece_type in ('block', 'seed') and (p_only is null or o.piece_id = any(p_only))
       and case when bid is not null and o.piece_type = 'block' then exists (select 1 from batch_cells bc where bc.block_id = o.piece_id and bc.batch_id = bid and bc.held_at_cycle is null)
                when bid is not null and jsonb_typeof(wh) is distinct from 'array' then false else true end
       and (jsonb_typeof(wh) is distinct from 'array' or wh ? (o.piece_type || 's'));
    if pol is null then raise exception 'NO_PIECES (nothing here can go to polish: send it to the Lab Office Vault)'; end if;
    if exists (select 1 from batch_cells c join polish_job_pieces pp on pp.piece_id = coalesce(c.seed_id, c.block_id) join polish_jobs x on x.id = pp.job_id where c.batch_id = bid and c.held_at_cycle is null and coalesce(c.seed_id, c.block_id) = any(pol) and x.acid_status = 'pending' and x.deleted_at is null) then
      raise exception 'ACID_BOILING_PENDING (boil the polished pieces in acid first)'; end if;
    -- faced = height before and after are both there, and it was issued for facing or height really came off (or an earlier job faced this batch)
    faced := not exists (select 1 from laser_job_outputs o where o.send_id = p_send and o.piece_id = any(pol) and not (o.piece_type = 'chocolate')
                           and (o.height is null or o.height_before is null or not ('Same Ht Facing' = any(coalesce(j.processes, '{}')) or o.height < o.height_before)))
             or (bid is not null and not 'Same Ht Facing' = any(coalesce(j.processes, '{}')) and batch_is_faced(bid));
    if not faced then
      if why is null or not is_plain_admin() then raise exception 'FACED_ONLY (an unfaced piece cannot be polished: send it to the Lab Office Vault)'; end if;
      insert into admin_overrides(id, site_id, kind, field, new_value, reason, at, person_id)
      values (gen_random_uuid(), j.site_id, 'polish_unfaced', 'laser.send', jsonb_build_object('send_id', p_send, 'job_id', j.id), why, p_at, current_person_id());
    end if;
    if p_hand is not null then update handovers set status = 'cancelled', done_at = p_at, done_by = current_person_id(), reason = 'Corrected and sent to polish' where id = p_hand; end if;
    gid := md5(p_send || '-gate-' || coalesce(p_hand::text, ''))::uuid; pcs := laser_send_pieces(p_send, pol);
    perform handover_open_list(gid, j.site_id, 'laser_return', j.job_no, app, p_at, j.id, pcs);
    update handovers set send_id = p_send, gate = 'polish' where id = gid;
    update laser_sends set approver = app, polish_to = who, side = nullif(p->>'side', ''), piece_sides = p->'piece_sides', approved_by = null, approved_at = null where id = p_send;
    pcs := laser_send_pieces(p_send, p_only, pol); hid := md5(p_send || '-rest-' || gid)::uuid;
    r := jsonb_build_object('gate_id', gid, 'approver', (select name from people where id = app), 'to_polish', cardinality(pol), 'to_lab', coalesce(jsonb_array_length(pcs), 0));
  else
    pcs := laser_send_pieces(p_send, p_only); hid := coalesce(p_hand, p_send);
    r := jsonb_build_object('to_lab', jsonb_array_length(pcs));
  end if;
  update laser_sends set dest = p->>'dest' where id = p_send;
  -- back to the lab: the Lab Office admin confirms with their PIN; an outside party's lot was taken in by the lab itself
  if pcs is null or j.issued_to_party is not null then
    if hid = p_hand then update handovers set status = 'accepted', done_at = p_at, done_by = current_person_id() where id = hid; end if;
    return r; end if;
  if adm is null then raise exception 'NO_LAB_OFFICE_ADMIN (no admin to receive it)'; end if;
  if hid = p_hand then
    update handovers set status = case when adm = current_person_id() then 'accepted' else 'pending_receipt' end, sent_at = p_at, from_person = current_person_id(), to_person = adm, gate = null,
           done_at = case when adm = current_person_id() then p_at end, done_by = case when adm = current_person_id() then adm end, reason = null, pieces = pcs where id = hid;
  else
    perform handover_open_list(hid, j.site_id, 'laser_return', j.job_no, adm, p_at, j.id, pcs);
    update handovers set send_id = p_send where id = hid;
  end if;
  return r;
end $$;
-- one piece leaves its lot with its own ct: the lot weighs that much less
create or replace function public.weigh_lot_out(p_piece uuid, p_ct numeric) returns void language plpgsql security definer set search_path = public as $$
declare w weighed_lots; rest numeric;
begin
  select l.* into w from weighed_lots l join weighed_lot_pieces x on x.lot_id = l.id where x.piece_id = p_piece and x.is_current for update of l;
  if w.id is null then return; end if;
  if w.ct <= p_ct or w.pcs < 2 then raise exception 'TOTAL_WEIGHT_TOO_SMALL (the whole lot is % ct)', w.ct; end if;
  update weighed_lot_pieces set is_current = false where lot_id = w.id and piece_id = p_piece;
  select sum(part) into rest from weighed_lot_pieces where lot_id = w.id and is_current;
  update weighed_lot_pieces set part = part * (w.ct - p_ct) / nullif(rest, 0) where lot_id = w.id and is_current;
  update weighed_lots set ct = ct - p_ct, pcs = pcs - 1 where id = w.id;
end $$;
-- the approval: side(s), what is held for the Lab Office (each with its own ct), then the lot goes to polish
create or replace function public.laser_release(h handovers, p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := current_person_id(); s laser_sends; j laser_jobs; o laser_job_outputs; rest laser_job_outputs; x jsonb; ids uuid[] := handover_ids(h); held uuid[] := '{}'; hp jsonb; pol uuid; adm uuid; wt numeric; bc batch_cells; c cycles; bid uuid;
        sd text; ps jsonb; cells int[]; stock jsonb; pj uuid; r jsonb; jobs jsonb := '[]'; nos text[] := '{}'; hid uuid;
begin
  select * into s from laser_sends where id = h.send_id for update; select * into j from laser_jobs where id = s.job_id for update;
  sd := coalesce(nullif(p->>'side', ''), s.side); ps := coalesce(p->'piece_sides', s.piece_sides, '{}'::jsonb);
  if sd is null or sd not in ('growth', 'seed', 'both') then raise exception 'SIDE_REQUIRED (choose the side to polish: Growth, Seed or Both)'; end if;
  pol := coalesce(nullif(p->>'to_person', '')::uuid, s.polish_to);
  if pol is null and (select count(*) from people where role = 'polish' and active and deleted_at is null and not coalesce(is_owner, false) and (home_site_id = j.site_id or exists (select 1 from person_sites y where y.person_id = people.id and y.site_id = j.site_id))) = 1 then
    select id into pol from people where role = 'polish' and active and deleted_at is null and not coalesce(is_owner, false) and (home_site_id = j.site_id or exists (select 1 from person_sites y where y.person_id = people.id and y.site_id = j.site_id)); end if;
  if not exists (select 1 from people where id = pol and role = 'polish' and active and deleted_at is null and not coalesce(is_owner, false)) then raise exception 'POLISH_PERSON_REQUIRED (choose who takes it to polish)'; end if;
  -- accepted first: its pieces are free to move on from here
  update handovers set status = 'accepted', done_at = p_at, done_by = me, received_note = nullif(left(trim(coalesce(p->>'note', '')), 300), '') where id = h.id;
  for x in select value from jsonb_array_elements(case when jsonb_typeof(p->'holds') = 'array' then p->'holds' else '[]'::jsonb end) loop
    select * into o from laser_job_outputs where send_id = s.id and piece_id = (x->>'id')::uuid and piece_id = any(ids) and deleted_at is null and not (role = 'cell_piece' and piece_type = 'chocolate') for update;
    if o.id is null then raise exception 'NOT_IN_THIS_LOT (held piece)'; end if;
    continue when o.piece_id = any(held);
    if nullif(trim(coalesce(x->>'reason', '')), '') is null then raise exception 'REASON_REQUIRED (%: why is it held)', coalesce('piece ' || o.cell_no, o.piece_no); end if;
    wt := coalesce(o.weight, jnum(x, 'weight'));
    if coalesce(wt, 0) <= 0 then raise exception 'WEIGHT_REQUIRED (held %: weigh it on its own)', coalesce('piece ' || o.cell_no, o.piece_no); end if;
    if o.weight is null then   -- it was weighed inside the lot: take it out of it
      select * into rest from laser_job_outputs where send_id = s.id and role = 'cell_piece' and piece_type = 'chocolate' and deleted_at is null and coalesce(lot, 'blocks') = o.piece_type || 's' for update;
      perform weigh_lot_out(o.piece_id, wt);
      if rest.id is not null then
        perform set_config('app.lot_moves', 'on', true); update laser_job_outputs set weight = weight - wt where id = rest.id; end if;
      update laser_job_outputs set weight = wt where id = o.id;
    end if;
    bc := null; if o.piece_type = 'block' then select * into bc from batch_cells where block_id = o.piece_id and held_at_cycle is null and released_at is null and deleted_at is null and batch_id = coalesce((select ch.batch_id from laser_job_inputs i join laser_job_inputs t on t.id = coalesce(i.part_of, i.id) join chocolates ch on ch.id = t.piece_id where i.id = o.input_id), j.batch_id) for update; end if;
    if bc.id is not null then
      select * into c from cycles where batch_id = bc.batch_id and status = 'completed' and deleted_at is null order by cycle_no desc limit 1;
      update batch_cells set held_at_cycle = c.cycle_no + 1, hold_reason = trim(x->>'reason') where id = bc.id;
      perform set_config('app.lot_moves', 'on', true); update cycles set output_weight = greatest(output_weight - wt, 0) where id = c.id and output_type = 'pieces' and output_weight is not null; bid := bc.batch_id;
    end if;
    perform set_config('app.lot_moves', '', true);
    perform app_event('held'); perform set_config('app.event_note', 'Held at the approval: ' || trim(x->>'reason'), true);
    if o.piece_type = 'seed' then update seeds set weight = wt, last_box_id = coalesce(box_id, last_box_id), box_id = null where id = o.piece_id;
    else update blocks set weight = wt, last_box_id = coalesce(box_id, last_box_id), box_id = null where id = o.piece_id; end if;
    perform app_event(null); perform set_config('app.event_note', '', true);
    held := held || o.piece_id;
  end loop;
  if bid is not null then update batches set total_pieces = (select count(*) from batch_cells where batch_id = bid and held_at_cycle is null) where id = bid; end if;
  ids := array(select u from unnest(ids) u where u <> all(held));
  if cardinality(ids) = 0 then raise exception 'NO_PIECES (every piece is held: turn the lot back instead)'; end if;
  if cardinality(held) > 0 then
    adm := lab_office_admin(j.site_id); if adm is null then raise exception 'NO_LAB_OFFICE_ADMIN (no admin to receive it)'; end if;
    hp := laser_send_pieces(s.id, held); hid := md5(h.id || '-held')::uuid;
    perform handover_open_list(hid, j.site_id, 'laser_return', j.job_no, adm, p_at, j.id, hp);
    update handovers set send_id = s.id, reason = coalesce(reason, 'Held at the approval') where id = hid;
  end if;
  update laser_sends set approved_by = me, approved_at = p_at, side = sd, piece_sides = ps, polish_to = pol where id = s.id;
  -- blocks of a batch as pieces of that batch, everything else as stock pieces
  bid := coalesce((select ch.batch_id from laser_job_outputs q join laser_job_inputs i on i.id = q.input_id join laser_job_inputs t on t.id = coalesce(i.part_of, i.id) join chocolates ch on ch.id = t.piece_id where q.send_id = s.id limit 1), j.batch_id);
  select array_agg(b.cell_no order by b.cell_no) into cells from batch_cells b where b.batch_id = bid and b.held_at_cycle is null and b.block_id = any(ids);
  select jsonb_agg(jsonb_build_object('piece_type', case when k.id is null then 'seed' else 'block' end, 'piece_id', u.id) order by u.o) into stock from unnest(ids) with ordinality u(id, o) left join blocks k on k.id = u.id
    where not exists (select 1 from batch_cells b where b.batch_id = bid and b.held_at_cycle is null and b.block_id = u.id);
  for x in select value from jsonb_array_elements(jsonb_build_array(case when cells is not null then jsonb_build_object('batch_id', bid, 'cells', to_jsonb(cells), 'piece_sides', ps) end, case when stock is not null then jsonb_build_object('pieces', stock) end)) loop
    continue when x = 'null'::jsonb;
    pj := md5(h.id || case when x ? 'batch_id' then '-polish' else '-polish-stock' end)::uuid;
    x := x || jsonb_build_object('job_id', pj, 'from_laser_job', j.id, 'issued_to', pol, 'side', sd, 'notes', concat_ws(' · ', 'From laser ' || coalesce(j.job_no, ''), nullif(trim(coalesce(p->>'note', '')), '')));
    perform station_guard('polish.issue', x);
    r := polish_issue(x, p_at); update handovers set send_id = s.id where id = pj; nos := nos || (r->>'job_no'); jobs := jobs || to_jsonb(pj);
  end loop;
  return jsonb_build_object('id', h.id, 'ref_no', h.ref_no, 'status', 'accepted', 'polish_job_id', jobs->0, 'polish_job_no', array_to_string(nos, ' + '), 'polish_jobs', jobs, 'to_polish', cardinality(ids), 'held', cardinality(held));
end $$;
select pg_temp.patch('public.handover_confirm(jsonb, timestamptz)', 'laser_release', $q$  if w is not null and w <= 0 then raise exception 'WEIGHT_MUST_BE_POSITIVE'; end if;$q$, $q$  if h.gate = 'polish' then return laser_release(h, p, p_at); end if;   -- 0179
  if w is not null and w <= 0 then raise exception 'WEIGHT_MUST_BE_POSITIVE'; end if;$q$);
select pg_temp.patch('public.handover_confirm(jsonb, timestamptz)', 'NOT_YOUR_OWN', $q$  if not handover_for_me(h, me) then$q$, $q$  if h.gate = 'polish' and (me = h.from_person or me = (select person_id from laser_sends where id = h.send_id)) then raise exception 'NOT_YOUR_OWN (somebody else must approve what you send)'; end if;
  if not handover_for_me(h, me) then$q$);
select pg_temp.patch('public.handover_override(jsonb, timestamptz)', 'h.gate', $q$  if why is null then raise exception 'REASON_REQUIRED (why the receiver cannot accept)'; end if;$q$, $q$  if h.gate = 'polish' then raise exception 'APPROVE_IT (open the lot, choose the side and approve it with your own PIN)'; end if;
  if why is null then raise exception 'REASON_REQUIRED (why the receiver cannot accept)'; end if;$q$);
-- turned back by polish: it is the laser's lot again, not the approver's
select pg_temp.patch('public.laser_send_back(handovers, text, timestamptz)', 's.person_id', $q$j.job_no, h.from_person, coalesce(lab_office_admin(j.site_id), h.from_person)$q$, $q$j.job_no, coalesce(s.person_id, h.from_person), coalesce(lab_office_admin(j.site_id), h.from_person)$q$);
-- the ways of phones before 0157 that skipped every check: closed
select pg_temp.patch('public.station_guard(text, jsonb)', 'APPROVAL_NEEDED', $q$  elsif p_kind = 'polish.issue' and r = 'polish' then raise exception 'ROLE_LOCKED (issue to polish: admin, shift incharge or the laser)';$q$, $q$  elsif p_kind = 'polish.issue' and r = 'laser' then raise exception 'APPROVAL_NEEDED (a Shift Incharge or an Admin releases it to polish: close the app, open it again and send the lot from its laser job)';
  elsif p_kind = 'polish.issue' and r = 'polish' then raise exception 'ROLE_LOCKED (issue to polish: admin or shift incharge)';$q$);
select pg_temp.patch('public.laser_output(jsonb, timestamptz)', 'APPROVAL_NEEDED', $q$    if s->>'dest' = 'polish' then
$q$, $q$    if s->>'dest' = 'polish' then
      if not may_release(current_person_id(), j.site_id) then raise exception 'APPROVAL_NEEDED (a Shift Incharge or an Admin releases it to polish: close the app, open it again and send the lot from its laser job)'; end if;
$q$);
-- the ct of a lot that is split over two receivers: each sees its own
create or replace function public.laser_send_json(h handovers) returns jsonb language sql stable security definer set search_path = public as $$
  with lot as (select piece_id from polish_job_pieces where h.kind = 'polish' and job_id = h.id
               union select (e->>'id')::uuid from jsonb_array_elements(coalesce(h.pieces, '[]'::jsonb)) e where h.kind <> 'polish'),
       o as (select x.*, (x.role = 'cell_piece' and x.piece_type = 'chocolate') as rest from laser_job_outputs x where x.send_id = h.send_id and x.deleted_at is null),
       q as (select o.*, case when not rest then piece_id in (select piece_id from lot) else exists (select 1 from o y where not y.rest and y.weight is null and y.piece_id in (select piece_id from lot) and (o.lot is null or y.piece_type || 's' = o.lot)) end as mine from o)
  select jsonb_build_object('id', s.id, 'job_id', s.job_id, 'by', (select name from people where id = s.person_id), 'by_id', s.person_id, 'outside', j.issued_to_party is not null, 'processes', to_jsonb(j.processes),
    'weight', round(s.weight - coalesce((select sum(weight) from q where not mine and (not rest or q.lot is not null)), 0), 4), 'weight_in', s.weight_in, 'weight_out', s.weight,
    'side', s.side, 'approver', (select name from people where id = s.approver), 'approved_by', (select name from people where id = s.approved_by), 'approved_at', s.approved_at,
    'photos', coalesce((select jsonb_agg(ph.storage_path order by array_position(s.photo_ids, ph.id)) from photos ph where ph.id = any(s.photo_ids) and ph.deleted_at is null), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', q.id, 'piece_id', case when not rest then q.piece_id end, 'no', q.piece_no, 'type', q.piece_type, 'role', q.role, 'cell_no', q.cell_no, 'weight', q.weight, 'before', q.height_before,
        'after', q.height, 'lot', q.lot, 'rest', nullif(q.rest, false))) order by q.rest desc, q.cell_no nulls first, q.role desc, q.piece_no) from q where q.mine), '[]'::jsonb))
    from laser_sends s join laser_jobs j on j.id = s.job_id where s.id = h.send_id $$;
-- correcting a lot that was turned back: the ct of a lot is held against the whole lot, and only its blocks move the batch
select pg_temp.patch('public.laser_resend(jsonb, timestamptz)', '/* 0179 cycle */', $q$    if o.role = 'cell_piece' and nw is distinct from o.weight and not exists (select 1 from batch_cells where block_id = o.piece_id and held_at_cycle is not null) then   -- the batch goes on with the corrected ct
      update cycles c set output_weight = c.output_weight + nw - coalesce(o.weight, 0) from laser_job_inputs i join chocolates ch on ch.id = i.piece_id
       where i.id = o.input_id and i.piece_type = 'chocolate' and$q$, $q$    if (o.role = 'cell_piece' or o.piece_type = 'block' and exists (select 1 from laser_job_inputs where id = o.input_id and part_of is not null)) and coalesce(o.lot, 'blocks') = 'blocks'   /* 0179 cycle */
       and nw is distinct from o.weight and not exists (select 1 from batch_cells where block_id = o.piece_id and held_at_cycle is not null) then   -- the batch goes on with the corrected ct
      update cycles c set output_weight = c.output_weight + nw - coalesce(o.weight, 0) from laser_job_inputs i0 join laser_job_inputs i on i.id = coalesce(i0.part_of, i0.id) join chocolates ch on ch.id = i.piece_id
       where i0.id = o.input_id and i.piece_type = 'chocolate' and$q$);
select pg_temp.patch('public.laser_resend(jsonb, timestamptz)', '/* 0179 limit */', $q$  select i.piece_no into bad from laser_job_inputs i join laser_job_outputs x on x.input_id = i.id where x.send_id = s.id and i.issue_weight is not null group by i.id having sum(x.weight) > i.issue_weight limit 1;$q$,
$q$  if exists (select 1 from laser_job_outputs where send_id = s.id and lot is not null) or exists (select 1 from laser_job_outputs x join laser_job_inputs i on i.id = x.input_id where x.send_id = s.id and (i.full_weight is not null or i.part_of is not null)) then   /* 0179 limit */
    if (select sum(weight) from laser_job_outputs where send_id = s.id) > laser_lot_limit(j.id, array(select distinct input_id from laser_job_outputs where send_id = s.id)
         || array(select i.id from laser_job_inputs i where i.job_id = j.id and i.status = 'received' and i.received_at = (select received_at from laser_job_inputs where id = (select input_id from laser_job_outputs where send_id = s.id limit 1)))) then bad := 'The lot'; end if;
  else
  select i.piece_no into bad from laser_job_inputs i join laser_job_outputs x on x.input_id = i.id where x.send_id = s.id and i.issue_weight is not null group by i.id having sum(x.weight) > i.issue_weight limit 1; end if;$q$);
-- the lists of waiting handovers: gate, side asked, packets, target
select pg_temp.patch('public.my_handovers(uuid)', '''gate''', $q$        'what', case h.kind$q$, $q$        'gate', h.gate, 'packets', h.packets, 'job_id', h.job_id, 'target_um', case when h.kind = 'laser' then (select target_um from laser_jobs where id = h.id) end, 'slices_per', case when h.kind = 'laser' then (select slices_per from laser_jobs where id = h.id) end,
        'side', case when h.gate is not null then (select side from laser_sends where id = h.send_id) end, 'polish_to', case when h.gate is not null then (select polish_to from laser_sends where id = h.send_id) end,
        'what', case h.kind$q$);
select pg_temp.patch('public.my_handovers(uuid)', 'To polish: approve', $q$when 'laser_return' then 'Back from laser'$q$, $q$when 'laser_return' then case when h.gate = 'polish' then 'To polish: approve' else 'Back from laser' end$q$);
create or replace function public.handover_wait_text(h handovers) returns text language sql stable security definer set search_path = public as $$
  select case when h.gate = 'polish' then 'NOT_APPROVED (' || coalesce(h.ref_no, 'the lot') || ' waits for ' || coalesce((select name from people where id = h.to_person), 'an Admin or a Shift Incharge') || ' to release it to polish)'
    else 'NOT_CONFIRMED (' || coalesce((select name from people where id = h.to_person), 'the receiver') || ' has not confirmed receiving ' || coalesce(h.ref_no, 'it') || ' yet)' end $$;

-- ── 5. polish: a part that comes back is its own packet; a height in the wrong unit is refused; the draft is done
create or replace function public.polish_pack(p_send uuid, p_job uuid, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare j polish_jobs; root polish_jobs; ids uuid[]; par uuid; split boolean; hold text; bx uuid; res jsonb := '[]'; base text; fam int;
begin
  select * into j from polish_jobs where id = p_job; select * into root from polish_jobs where id = coalesce(j.part_of, j.id);
  split := j.part_of is not null or exists (select 1 from polish_jobs where part_of = j.id and deleted_at is null and status <> 'cancelled');
  update blocks set last_box_id = coalesce(box_id, last_box_id), box_id = null where box_id is not null and id in (select piece_id from polish_job_pieces where job_id = j.id and held);
  foreach hold in array array['blocks', 'seeds'] loop
    ids := array(select piece_id from polish_job_pieces where job_id = j.id and piece_id is not null and not held and piece_type || 's' = hold);
    continue when cardinality(ids) = 0;
    select z.b into par from (select coalesce((select s.id from blocks k join storage_boxes s on s.id = k.box_id and s.purpose = 'packet' where k.id = x.piece_id), x.from_box_id) b from polish_job_pieces x where x.job_id = j.id and x.piece_id = any(ids)) z where z.b is not null group by z.b order by count(*) desc, z.b limit 1;
    continue when par is null and not split;   -- it was in no packet and comes back whole: nothing to number
    if par is null then
      base := (select pkt_base from polish_jobs where id = root.id);
      if base is null then base := 'PKT-' || next_number('packet_no'); update polish_jobs set pkt_base = base where id = root.id; end if;
      fam := (select count(*) from polish_job_pieces x join polish_jobs y on y.id = x.job_id where root.id in (y.id, y.part_of) and y.status <> 'cancelled'); end if;
    bx := packet_for(j.site_id, ids, hold, par, base, split, md5(p_send || '-' || hold)::uuid, fam, p_at);
    res := res || jsonb_build_array(packet_brief(bx, ids));
  end loop;
  return res;
end $$;
select pg_temp.patch('public.polish_send(jsonb, timestamptz)', '/* 0179 unit */', $q$      perform polish_send_part(pp.cell_no,$q$, $q$      perform height_unit('piece ' || pp.cell_no || ' before polish', jnum(x, 'before'), pp.height_before); perform height_unit('piece ' || pp.cell_no || ' after polish', jnum(x, 'after'), coalesce(jnum(x, 'before'), pp.height_before));   /* 0179 unit */
      perform polish_send_part(pp.cell_no,$q$);
select pg_temp.patch('public.polish_send(jsonb, timestamptz)', 'polish_pack', $q$  perform handover_open_list(sid, j.site_id, 'polish_return', j.job_no, adm, p_at, j.id, polish_send_pieces(j.id));$q$,
$q$  r := r || jsonb_build_object('packets', polish_pack(sid, j.id, p_at));   -- after polish the ct replaces the old one (weigh_from_polish)
  update work_drafts set data = null, version = version + 1, updated_by = me, updated_at = now() where kind = 'polish' and ref_id = coalesce(root, j.id) and data is not null;
  perform handover_open_list(sid, j.site_id, 'polish_return', j.job_no, adm, p_at, j.id, polish_send_pieces(j.id));$q$);

-- ── 7. drafts: one per open job, for every phone. A save names the version it started from; a newer one is never overwritten
create or replace function public.draft_job(p_kind text, p_ref uuid) returns uuid language plpgsql stable security definer set search_path = public as $$
declare st uuid; ok boolean; r text := current_person_role()::text;
begin
  if current_person_id() is null then raise exception 'NOT_ALLOWED: sign in first'; end if;
  if p_kind = 'laser' then
    select site_id, status in ('issued', 'partly_received') into st, ok from laser_jobs where id = p_ref and deleted_at is null and site_id = any(array(select visible_site_ids()));
    if not (r = 'laser' or is_plain_admin() or (can('laser.receive') and exists (select 1 from laser_jobs where id = p_ref and issued_to_party is not null))) then raise exception 'NOT_ALLOWED: laser work'; end if;
  elsif p_kind = 'polish' then
    select site_id, status = 'issued' into st, ok from polish_jobs where id = p_ref and deleted_at is null and site_id = any(array(select visible_site_ids()));
    if not (r = 'polish' or is_plain_admin()) then raise exception 'NOT_ALLOWED: polish work'; end if;
  else raise exception 'UNKNOWN_DRAFT'; end if;
  if st is null then raise exception 'UNKNOWN_JOB'; end if;
  if not ok then raise exception 'JOB_CLOSED (this job is finished)'; end if;
  return st;
end $$;
create or replace function public.work_draft_get(p_kind text, p_ref uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d work_drafts;
begin
  perform draft_job(p_kind, p_ref); select * into d from work_drafts where kind = p_kind and ref_id = p_ref;
  return jsonb_build_object('version', coalesce(d.version, 0), 'data', case when current_person_role()::text = 'polish' then d.data else d.data - 'dia' end, 'by', (select name from people where id = d.updated_by), 'mine', d.updated_by = current_person_id(), 'at', d.updated_at);
end $$;
create or replace function public.work_draft_save(p_kind text, p_ref uuid, p_base int, p_data jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare st uuid := draft_job(p_kind, p_ref); d work_drafts; nd jsonb := p_data; me uuid := current_person_id();
begin
  if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text) > 200000 then raise exception 'BAD_DRAFT'; end if;
  insert into work_drafts(site_id, kind, ref_id, version, data, updated_by) values (st, p_kind, p_ref, 0, null, me) on conflict (kind, ref_id) do nothing;
  select * into d from work_drafts where kind = p_kind and ref_id = p_ref for update;
  if current_person_role()::text <> 'polish' and p_kind = 'polish' then   -- the Die No. is the polish operator's own (0159): others neither see nor clear it
    nd := (nd - 'dia') || case when d.data ? 'dia' then jsonb_build_object('dia', d.data->'dia') else '{}'::jsonb end; end if;
  if d.version <> coalesce(p_base, 0) and d.data is distinct from nd then return work_draft_get(p_kind, p_ref) || jsonb_build_object('ok', false); end if;
  if d.data is distinct from nd then update work_drafts set data = nd, version = d.version + 1, updated_by = me, updated_at = now() where id = d.id returning * into d; end if;
  return jsonb_build_object('ok', true, 'version', d.version, 'at', d.updated_at);
end $$;

-- ── 8. every issue and receipt, page by page (newest first; the next page starts after the last row shown)
create or replace function public.issue_history(p_filter text default 'all', p_before timestamptz default null, p_before_id text default null, p_limit int default 30, p_q text default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := current_person_id(); rl text := current_person_role()::text; full_ boolean := can('reports.view') or can('admin.manage'); lz boolean; pl boolean; n int := least(greatest(coalesce(p_limit, 30), 1), 100);
        sites uuid[] := array(select visible_site_ids()); cur timestamptz := coalesce(p_before, 'infinity'); cid text := coalesce(p_before_id, '~'); q text := nullif(trim(coalesce(p_q, '')), ''); like_q text; hits uuid[] := '{}'; sl jsonb; x jsonb; rows_ jsonb; more boolean;
begin
  if me is null then raise exception 'NOT_ALLOWED: sign in first'; end if;
  if p_filter not in ('all', 'laser', 'polish', 'transfer', 'owner', 'old') then raise exception 'UNKNOWN_FILTER'; end if;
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
     where p_filter <> 'old' and h.deleted_at is null and h.site_id = any(sites) and (h.sent_at, h.id::text) < (cur, cid)
       and case p_filter when 'all' then true when 'laser' then h.kind in ('laser', 'laser_return', 'vault') when 'polish' then h.kind in ('polish', 'polish_return') or h.gate = 'polish' else h.kind = p_filter end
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
     where (b.at, b.id) < (cur, cid) and not exists (select 1 from handovers h where h.id = b.id::uuid)
       and (q is null or b.ref_no ilike like_q or b.ids && hits or exists (select 1 from laser_job_inputs i where i.job_id = b.id::uuid and i.piece_no ilike like_q))
     order by b.at desc, b.id desc limit n + 1),
  old as (select 'k' || (d->>'id') || '-' || k id, ((d->>'created_at')::timestamp at time zone 'Asia/Kolkata') at, k, d from (
      select 'transfer' k, data d from import_raw where entity = 'dept_transfer' union all select 'process', data from import_raw where entity = 'laser_issue'
      union all select 'process', data from import_raw where entity = 'k:issue_trans' and data->>'process_id' = '6') z
     where p_filter in ('all', 'old') and full_ and d->>'deleted_at' is null and d->>'created_at' ~ '^\d{4}-\d{2}-\d{2}' and (q is null or d->>'transaction_no' ilike like_q or d->>'batch_no_value' ilike like_q or coalesce(d->>'chocolate_details', d->>'seed_details', '') ilike like_q)),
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
-- one row of it, with what the packets were then and how they were split
create or replace function public.history_row(p_id uuid, p_kind text, p_at timestamptz) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare h handovers; s laser_sends; lj laser_jobs; pj polish_jobs; ids uuid[]; r jsonb; ct numeric; lines jsonb; packs jsonb;
begin
  select * into h from handovers where id = p_id; if h.id is null then h.id := p_id; h.kind := p_kind; end if;
  ids := handover_ids(h); select * into s from laser_sends where id = h.send_id;
  r := jsonb_build_object('id', p_id, 'kind', p_kind, 'gate', h.gate, 'at', p_at, 'ref_no', h.ref_no, 'from', (select name from people where id = h.from_person), 'to', (select name from people where id = h.to_person), 'status', h.status, 'done_by', (select name from people where id = h.done_by), 'done_at', h.done_at, 'reason', h.reason, 'job_id', h.job_id);
  if p_kind = 'laser' then select * into lj from laser_jobs where id = p_id; ct := lj.input_weight;
    r := r || jsonb_build_object('ref_no', lj.job_no, 'from', coalesce(r->>'from', (select name from people where id = lj.issued_by)), 'to', coalesce(r->>'to', (select name from people where id = lj.issued_to_person), (select name from parties where id = lj.issued_to_party)), 'outside', lj.issued_to_party is not null, 'what', coalesce(array_to_string(lj.processes, ' + '), lj.operation), 'target_um', coalesce(lj.target_um, lj.sr_target_um), 'job_status', lj.status, 'back_at', lj.received_at);
  elsif p_kind = 'polish' then select * into pj from polish_jobs where id = p_id; ct := coalesce(pj.weight_in, (select weight_in from polish_sends where job_id = p_id order by at desc limit 1), case when pj.status = 'issued' then (pieces_ct(ids)).ct end);
    r := r || jsonb_build_object('ref_no', pj.job_no, 'from', coalesce(r->>'from', (select name from people where id = pj.issued_by)), 'to', coalesce(r->>'to', (select name from people where id = pj.issued_to)), 'what', polish_sides_text(p_id), 'job_status', pj.status, 'back_at', pj.received_at, 'laser_by', (select name from people where id = s.person_id));
  elsif p_kind = 'transfer' then select sum(weight) into ct from dept_transfer_lines where transfer_id = p_id;
    r := r || (select jsonb_build_object('ref_no', t.transfer_no, 'from', coalesce(r->>'from', (select name from people where id = t.created_by)), 'to', concat_ws(' · ', l.name, coalesce(r->>'to', (select name from people where id = t.to_person))), 'from_place', f.name, 'what', 'Dept transfer')
      from dept_transfers t left join stock_locations l on l.id = t.to_location_id left join stock_locations f on f.id = t.from_location_id where t.id = p_id);
  elsif p_kind = 'owner' then
    r := r || (select jsonb_build_object('ref_no', o.issue_no, 'from', coalesce(r->>'from', (select name from people where id = o.issued_by)), 'to', concat_ws(' · ', (select name from parties where id = o.party_id), 'received by ' || o.received_by), 'what', 'Final issue', 'status', case when o.status = 'cancelled' then 'cancelled' else r->>'status' end, 'ct', o.total_weight) from owner_issues o where o.id = p_id);
    ct := (r->>'ct')::numeric;
  elsif p_kind = 'polish_return' then select weight into ct from polish_sends where id = h.send_id; ct := coalesce(ct, h.received_weight);
    r := r || jsonb_build_object('what', 'Back from polish', 'ct_in', (select weight_in from polish_sends where id = h.send_id), 'held', (select nullif(count(*), 0) from polish_job_pieces where job_id = h.job_id and held));
  else r := r || jsonb_build_object('what', case when h.gate = 'polish' then 'Laser to polish' when p_kind = 'vault' then 'To Lab Office Vault' else 'Back from laser' end);
    ct := case when h.send_id is not null then (laser_send_json(h)->>'weight')::numeric else (select sum((e->>'weight')::numeric) from jsonb_array_elements(coalesce(h.pieces, '[]')) e) end; end if;
  packs := h.packets;
  if packs is null then   -- saved before 0179: the packet they are in now, when it was there already
    select jsonb_agg(jsonb_build_object('id', g.id, 'no', g.box_no, 'pcs', g.n, 'now', true)) into packs from (select b.id, b.box_no, count(*) n from unnest(ids) u(id) join storage_boxes b on b.purpose = 'packet' and b.created_at <= p_at and b.id = coalesce((select box_id from blocks where id = u.id), (select box_id from seeds where id = u.id)) group by b.id, b.box_no) g; end if;
  select jsonb_agg(p.v || jsonb_strip_nulls(jsonb_build_object('line', packet_lineage((p.v->>'id')::uuid)))) into packs from jsonb_array_elements(coalesce(packs, '[]')) p(v);
  select jsonb_agg(jsonb_build_object('no', z.no, 'type', z.t, 'weight', z.w)) into lines from (
    select i.piece_no no, i.piece_type t, coalesce(i.full_weight, i.issue_weight) w from laser_job_inputs i where p_kind = 'laser' and i.job_id = p_id and i.part_of is null
    union all select piece_no, piece_type, null from polish_job_pieces where p_kind = 'polish' and job_id = p_id union all select piece_no, piece_type, weight from dept_transfer_lines where p_kind = 'transfer' and transfer_id = p_id
    union all select piece_no, piece_type, weight from owner_issue_pieces where p_kind = 'owner' and issue_id = p_id
    union all select e->>'no', e->>'type', (e->>'weight')::numeric from jsonb_array_elements(coalesce(h.pieces, '[]')) e where p_kind in ('laser_return', 'polish_return', 'vault') limit 200) z;
  return jsonb_strip_nulls(r || jsonb_build_object('pcs', cardinality(ids), 'ct', round(ct, 2), 'packets', packs, 'lines', coalesce(lines, '[]'::jsonb)));
end $$;
-- one packet for its card: ct, average height, where it came out of
create or replace function public.packet_card(p_ids uuid[] default null, p_job uuid default null) returns jsonb language sql stable security definer set search_path = public as $$
  -- `p_job`: the packets a laser or polish job took its pieces from, with only the pieces that are (or were) on it
  with x as (select id, null::uuid[] ids from unnest(p_ids[1:100]) id where p_job is null
    union all select z.b, array_agg(z.p) from (
      select i.from_box_id b, i.piece_id p from laser_job_inputs i where i.job_id = p_job and i.status <> 'cancelled' and (i.status = 'pending' or not exists (select 1 from laser_job_inputs k where k.job_id = p_job and k.status = 'pending'))
      union all select i.from_box_id, i.piece_id from polish_job_pieces i where i.job_id = p_job) z where z.b is not null group by z.b)
  select coalesce(jsonb_agg(packet_brief(b.id, x.ids) || jsonb_strip_nulls(jsonb_build_object('line', packet_lineage(b.id))) order by b.box_no), '[]'::jsonb)
    from x join storage_boxes b on b.id = x.id where b.purpose = 'packet' and b.site_id = any(array(select visible_site_ids())) $$;

-- ── 9. rights: the phone calls the drafts, the history, the card (and what it called before); the rest runs inside a save. Nothing without a login
do $$ declare f record; begin
  for f in select p.oid::regprocedure fn, p.proname nm from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('pkt_letter', 'note_packet', 'packet_brief', 'packet_for', 'packet_lineage', 'handover_ids', 'handover_packs', 'pieces_back_to_packet', 'laser_target', 'height_unit',
      'laser_back_to_batch', 'laser_receive_pkt_block', 'piece_cell', 'laser_lot_limit', 'laser_lot', 'laser_pack', 'weigh_from_laser', 'may_release', 'gate_approver', 'laser_send_go', 'weigh_lot_out', 'laser_release', 'laser_send_json', 'polish_pack', 'draft_job', 'history_row', 'handover_for_me', 'handover_wait_text',
      'work_draft_get', 'work_draft_save', 'issue_history', 'packet_card') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.fn);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function %s from anonymous', f.fn); end if;
    if f.nm in ('work_draft_get', 'work_draft_save', 'issue_history', 'packet_card') then execute format('grant execute on function %s to authenticated', f.fn); end if;
  end loop;
end $$;
