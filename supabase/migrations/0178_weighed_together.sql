-- 0178 (owner 26-12-2026, PR #151 "Fix the numbers").
-- 1. Pieces weighed together keep that weight. The laser and polish weigh a separated lot in one go, so no piece has a ct of its own and every packet, label, box and
--    polish card added up nothing: 0.00 ct (PKT-35, PJ/0028). The total is now kept WITH its pieces (weighed_lots); it is never written on a piece as if it was weighed alone.
-- 2. A height keeps its µm (2.503 mm was saved as 2.50).
-- 3. Issue to polish locks the pieces that are at polish or at the laser, not their whole batch: the other half can go too.
-- 4. "To put in box" lists what is in the lab: a packet whose pieces are at polish or at the laser is off the list by itself.
-- Only adds: no row is deleted, no weight of a piece is changed. Safe to run again. Run it before the app of PR #151 (the app of before keeps working on it).
set local lock_timeout = '10s';   -- a busy table: stop with nothing changed, run again later

-- one text replaced in a live definition; stops when the text is not there exactly once (so a newer live version is never overwritten)
create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0178: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── 1. heights to the µm. Same values, one digit more; nothing (view, index, trigger) hangs on these columns
do $$ declare c record; begin
  for c in select table_name t, column_name k from information_schema.columns where table_schema = 'public' and numeric_scale = 2
            and (table_name, column_name) in (('blocks', 'height'), ('seeds', 'height'), ('chocolates', 'height'), ('laser_job_outputs', 'height'), ('laser_job_inputs', 'issue_height')) loop
    execute format('alter table public.%I alter column %I type numeric(9,3)', c.t, c.k);
  end loop;
end $$;

-- ── 2. pieces weighed together
create table if not exists public.weighed_lots (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.sites(id),
  source text not null check (source in ('laser', 'polish', 'cycle')),
  ref_id uuid not null,   -- laser_job_inputs, polish_sends, cycles
  at timestamptz not null,
  ct numeric not null check (ct > 0),
  pcs int not null check (pcs > 0),
  created_at timestamptz not null default now(),
  unique (source, ref_id));
create table if not exists public.weighed_lot_pieces (
  lot_id uuid not null references public.weighed_lots(id),
  piece_id uuid not null,
  part numeric not null,   -- its share of the total, for a packet with only some of the lot. A guess: a screen says "about"
  is_current boolean not null default true,   -- false: weighed again since, alone or with others, or grown
  primary key (lot_id, piece_id));
create unique index if not exists weighed_lot_pieces_current on public.weighed_lot_pieces(piece_id) where is_current;
do $$ declare t text; begin   -- read and written only through the functions below
  foreach t in array array['weighed_lots', 'weighed_lot_pieces'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on table public.%I from anonymous', t); end if;
  end loop;
end $$;

-- the weight of any pieces: ct (null = nothing known), about = a lot of which only some pieces are here, missing = pieces of unknown weight
create or replace function public.pieces_ct(p_ids uuid[], out ct numeric, out about boolean, out missing int) language sql stable security definer set search_path = public as $$
  with p as (select w.id, l.lot_id, l.part, coalesce(nullif(k.weight, 0), nullif(s.weight, 0)) own
               from (select distinct x id from unnest(p_ids) x where x is not null) w
               left join blocks k on k.id = w.id left join seeds s on s.id = w.id left join weighed_lot_pieces l on l.piece_id = w.id and l.is_current),
  g as (select case when count(*) = max(w.pcs) then max(w.ct) else sum(p.part) end ct, count(*) < max(w.pcs) about from p join weighed_lots w on w.id = p.lot_id group by p.lot_id)
  select round((select sum(x.ct) from (select g.ct from g union all select own from p where lot_id is null) x), 4), coalesce((select bool_or(g.about) from g), false),
         (select count(*)::int from p where lot_id is null and own is null) $$;

-- a lot was weighed: this is the newest weight of its pieces. Shares by what each weighed before, else by size, else by height, else equal
create or replace function public.weigh_lot(p_source text, p_ref uuid, p_site uuid, p_at timestamptz, p_ct numeric, p_ids uuid[]) returns void language plpgsql security definer set search_path = public as $$
declare lid uuid; ids uuid[] := array(select distinct x from unnest(p_ids) x where x is not null); sh numeric[];
begin
  if coalesce(p_ct, 0) <= 0 or cardinality(ids) = 0 or exists (select 1 from weighed_lots where source = p_source and ref_id = p_ref) then return; end if;
  select case when bool_and(coalesce(q.w, 0) > 0) then array_agg(q.w order by q.o) when bool_and(coalesce(q.v, 0) > 0) then array_agg(q.v order by q.o) when bool_and(coalesce(q.h, 0) > 0) then array_agg(q.h order by q.o) else array_agg(1::numeric order by q.o) end into sh
    from (select u.o, coalesce(l.part, k.weight, s.weight) w, coalesce(k.height, s.height) h, coalesce(k.height * k.length * k.width, s.height * s.length * s.width) v
            from unnest(ids) with ordinality u(id, o) left join blocks k on k.id = u.id left join seeds s on s.id = u.id left join weighed_lot_pieces l on l.piece_id = u.id and l.is_current) q;
  update weighed_lot_pieces set is_current = false where is_current and piece_id = any(ids);
  insert into weighed_lots(site_id, source, ref_id, at, ct, pcs) values (p_site, p_source, p_ref, p_at, p_ct, cardinality(ids)) returning id into lid;
  insert into weighed_lot_pieces(lot_id, piece_id, part) select lid, u.id, p_ct * u.s / (select sum(x) from unnest(sh) x) from unnest(ids, sh) u(id, s);
end $$;
-- the total was corrected (sent again, result edit)
create or replace function public.weigh_lot_fix(p_source text, p_ref uuid, p_ct numeric) returns void language plpgsql security definer set search_path = public as $$
declare w weighed_lots;
begin
  select * into w from weighed_lots where source = p_source and ref_id = p_ref for update;
  if w.id is null or w.ct = p_ct then return; end if;
  if coalesce(p_ct, 0) <= 0 then update weighed_lot_pieces set is_current = false where lot_id = w.id; return; end if;
  update weighed_lot_pieces set part = part * p_ct / w.ct where lot_id = w.id; update weighed_lots set ct = p_ct where id = w.id;
end $$;
-- separate pieces of a cycle, weighed together at its end: the total less the pieces that got a ct of their own
create or replace function public.weigh_cycle(p_cycle uuid) returns void language sql security definer set search_path = public as $$
  select weigh_lot('cycle', c.id, c.site_id, coalesce(c.end_at, now()), c.output_weight - x.own, x.ids)
    from cycles c cross join lateral (select coalesce(sum(coalesce(k.weight, s.weight)), 0) own, array_agg(coalesce(bc.block_id, bc.seed_id)) filter (where coalesce(k.weight, s.weight, 0) = 0) ids
      from batch_cells bc left join blocks k on k.id = bc.block_id left join seeds s on s.id = bc.seed_id where bc.batch_id = c.batch_id and bc.held_at_cycle is null and bc.deleted_at is null) x
   where c.id = p_cycle and c.output_type = 'pieces' and c.output_weight > 0 $$;

-- where the totals come from. Laser: the row "all pieces together" of a separated chocolate, for the pieces that have no ct of their own
create or replace function public.weigh_from_laser() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then perform weigh_lot_fix('laser', new.input_id, new.weight); return null; end if;
  perform weigh_lot('laser', new.input_id, (select site_id from laser_jobs where id = new.job_id), coalesce(new.created_at, now()), new.weight,
    array(select o.piece_id from laser_job_outputs o where o.input_id = new.input_id and o.role = 'cell_piece' and o.piece_type <> 'chocolate' and coalesce(o.weight, 0) = 0 and o.deleted_at is null));
  return null;
end $$;
drop trigger if exists weigh_from_laser on public.laser_job_outputs; drop trigger if exists weigh_from_laser_fix on public.laser_job_outputs;
create trigger weigh_from_laser after insert on public.laser_job_outputs for each row when (new.role = 'cell_piece' and new.piece_type = 'chocolate' and new.weight > 0) execute function public.weigh_from_laser();
create trigger weigh_from_laser_fix after update of weight on public.laser_job_outputs for each row when (new.role = 'cell_piece' and new.piece_type = 'chocolate' and new.weight is distinct from old.weight) execute function public.weigh_from_laser();
-- polish: always one total for what came back
create or replace function public.weigh_from_polish() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then perform weigh_lot_fix('polish', new.id, new.weight); return null; end if;
  perform weigh_lot('polish', new.id, new.site_id, new.at, new.weight, array(select piece_id from polish_job_pieces where job_id = new.job_id));
  return null;
end $$;
drop trigger if exists weigh_from_polish on public.polish_sends; drop trigger if exists weigh_from_polish_fix on public.polish_sends;
create trigger weigh_from_polish after insert on public.polish_sends for each row execute function public.weigh_from_polish();
create trigger weigh_from_polish_fix after update of weight on public.polish_sends for each row when (new.weight is distinct from old.weight) execute function public.weigh_from_polish();
-- a piece weighed on its own after that: its own ct counts
create or replace function public.weigh_alone() returns trigger language plpgsql security definer set search_path = public as $$
begin update weighed_lot_pieces set is_current = false where piece_id = new.id and is_current; return null; end $$;
drop trigger if exists weigh_alone on public.blocks; drop trigger if exists weigh_alone on public.seeds;
create trigger weigh_alone after update of weight on public.blocks for each row when (new.weight > 0 and new.weight is distinct from old.weight) execute function public.weigh_alone();
create trigger weigh_alone after update of weight on public.seeds for each row when (new.weight > 0 and new.weight is distinct from old.weight) execute function public.weigh_alone();
-- a cycle ended: its pieces grew, no weight from before it holds
create or replace function public.weigh_grown() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    update weighed_lot_pieces set is_current = false where is_current and piece_id in (select coalesce(block_id, seed_id) from batch_cells where batch_id = new.batch_id and held_at_cycle is null);
  end if;
  if new.output_weight is distinct from old.output_weight then
    perform weigh_lot_fix('cycle', new.id, case when new.output_type = 'pieces' then new.output_weight - coalesce(old.output_weight, 0) + (select ct from weighed_lots where source = 'cycle' and ref_id = new.id) end); end if;
  return null;
end $$;
drop trigger if exists weigh_grown on public.cycles;
create trigger weigh_grown after update of status, output_weight on public.cycles for each row execute function public.weigh_grown();
select pg_temp.patch('public.cycle_pieces_to_blocks(uuid, timestamptz)', 'weigh_cycle', $q$  end loop;
  return res;$q$, $q$  end loop;
  perform weigh_cycle(p_cycle);   -- 0178
  return res;$q$);

-- ── 3. who reads it
-- 3a. one piece in a sum (stock by place, at polish): its share, so a whole lot adds up to its total
create or replace function public.piece_ct(p_type text, p_id uuid) returns numeric language sql stable security definer set search_path = public as $$
  select case when p_type = 'chocolate' then (select coalesce(current_weight, weight) from chocolates where id = p_id)
    else coalesce((select part from weighed_lot_pieces where piece_id = p_id and is_current), case p_type when 'seed' then (select weight from seeds where id = p_id) when 'block' then (select weight from blocks where id = p_id) end) end $$;
select pg_temp.patch('public.stock_zones(integer)', '/* 0178 */', $q$'block', b.id, b.block_no, b.weight, b.height, null from blocks b$q$, $q$'block', b.id, b.block_no, piece_ct('block', b.id) /* 0178 */, b.height, null from blocks b$q$);
select pg_temp.patch('public.stock_zones(integer)', '/* 0178b */', $q$'block', b.id, b.block_no, b.weight, b.height, (select box_no$q$, $q$'block', b.id, b.block_no, piece_ct('block', b.id) /* 0178b */, b.height, (select box_no$q$);
-- 3b. boxes and packets: the phone adds up the pieces it shows (a packet, a part of it, a search), so each piece says which lot it was weighed with
create or replace function public.piece_lot(p_id uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', w.id, 'ct', w.ct, 'pcs', w.pcs, 'part', round(l.part, 4)) from weighed_lot_pieces l join weighed_lots w on w.id = l.lot_id where l.piece_id = p_id and l.is_current $$;
select pg_temp.patch('public.box_board()', 'piece_lot(k.id)', $q$'code', k.short_code, 'weight', k.weight,$q$, $q$'code', k.short_code, 'weight', k.weight, 'lot', piece_lot(k.id),$q$);
select pg_temp.patch('public.box_board()', 'piece_lot(s.id)', $q$'code', s.short_code, 'weight', s.weight,$q$, $q$'code', s.short_code, 'weight', s.weight, 'lot', piece_lot(s.id), 'status', s.status,$q$);
-- 3c. ct that goes to polish: also for a part of a batch or finished pieces; never the ct from before a polish that weighed nothing (polish.receive of old phones)
create or replace function public.polish_ct_known(p_job uuid) returns numeric language sql stable security definer set search_path = public as $$
  select case when x.missing = 0 and not exists (select 1 from polish_job_pieces a join weighed_lot_pieces l on l.piece_id = a.piece_id and l.is_current join weighed_lots w on w.id = l.lot_id
      join polish_job_pieces o on o.piece_id = a.piece_id and o.job_id <> a.job_id join polish_jobs y on y.id = o.job_id and y.status = 'received' and y.deleted_at is null and y.received_at > w.at
     where a.job_id = p_job and w.source <> 'polish' and not exists (select 1 from polish_sends s where s.job_id = y.id and s.deleted_at is null)) then nullif(x.ct, 0) end
    from pieces_ct(array(select piece_id from polish_job_pieces where job_id = p_job)) x $$;
select pg_temp.patch('public.polish_weight_in(uuid)', 'polish_ct_known', $q$  return coalesce(nullif(w, 0), case when n > 0$q$, $q$  return coalesce(nullif(w, 0), case when j.status = 'issued' then polish_ct_known(j.id) end, case when n > 0$q$);
select pg_temp.patch('public.polish_split(uuid, integer[], uuid, timestamptz)', '0178', $q$  share := case when own = n then ct$q$, $q$  share := case when own = n and not exists (select 1 from polish_job_pieces x join weighed_lot_pieces l on l.piece_id = x.piece_id and l.is_current where x.job_id = j.id) /* 0178 */ then ct$q$);
-- 3d. the ct of a separated batch. "Separate" can already have written the ct after the laser on the cycle; that job's loss then came off a second time (P1059, PJ/0028:
--     150.52 - 29.63 = 120.89). Told apart by the ct itself: nothing gains weight at the laser, so a cycle that weighs no more than what came back holds the ct after it.
--     A cycle that still has the ct from before the laser (P1080, P1144, P1158) keeps losing it once. The rule of batch_weight_now(), and its two copies in the floor lists
select pg_temp.patch('public.batch_weight_now(uuid)', '/* 0178 loss */', $q$and j.issued_at >= lc.end_at and j.deleted_at is null), 0)$q$, $q$and j.issued_at >= lc.end_at and j.deleted_at is null
    and not exists (select 1 from laser_job_inputs li where li.job_id = j.id and li.mode = 'separate' and li.piece_id = lc.output_chocolate_id
      and lc.output_weight <= (select sum(o.weight) from laser_job_outputs o where o.input_id = li.id and o.role = 'cell_piece' and o.deleted_at is null)) /* 0178 loss */), 0)$q$);
select pg_temp.patch('public.floor_batch_json(uuid)', '/* 0178 loss */', $q$and lj.issued_at >= lc.end_at and lj.deleted_at is null), 0)$q$, $q$and lj.issued_at >= lc.end_at and lj.deleted_at is null
    and not exists (select 1 from laser_job_inputs li where li.job_id = lj.id and li.mode = 'separate' and li.piece_id = lc.output_chocolate_id
      and lc.output_weight <= (select sum(o.weight) from laser_job_outputs o where o.input_id = li.id and o.role = 'cell_piece' and o.deleted_at is null)) /* 0178 loss */), 0)$q$);
select pg_temp.patch('public.floor_snapshot()', '/* 0178 loss */', $q$and lj.issued_at >= lc.end_at and lj.deleted_at is null), 0)$q$, $q$and lj.issued_at >= lc.end_at and lj.deleted_at is null
    and not exists (select 1 from laser_job_inputs li where li.job_id = lj.id and li.mode = 'separate' and li.piece_id = lc.output_chocolate_id
      and lc.output_weight <= (select sum(o.weight) from laser_job_outputs o where o.input_id = li.id and o.role = 'cell_piece' and o.deleted_at is null)) /* 0178 loss */), 0)$q$);

-- ── 4. "To put in box": only what is in the lab now, with the weight of its lot
create or replace function public.piece_at_work(p_id uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from polish_job_pieces pp join polish_jobs j on j.id = pp.job_id where pp.piece_id = p_id and j.status = 'issued' and j.deleted_at is null)
      or exists (select 1 from laser_job_inputs i join laser_jobs j on j.id = i.job_id where i.piece_id = p_id and i.status = 'pending' and j.status in ('issued', 'partly_received') and j.deleted_at is null) $$;
select pg_temp.patch('public.box_waiting_rows()', 'piece_at_work(k.id)', $q$where k.box_id = sb.id and k.deleted_at is null and k.status in ('available', 'in_batch', 'finished')$q$, $q$where k.box_id = sb.id and k.deleted_at is null and k.status in ('available', 'in_batch', 'finished') and not piece_at_work(k.id)$q$);
select pg_temp.patch('public.box_waiting_rows()', 'piece_at_work(s.id)', $q$where s.box_id = sb.id and s.deleted_at is null and s.status in ('available', 'in_batch')$q$, $q$where s.box_id = sb.id and s.deleted_at is null and s.status in ('available', 'in_batch') and not piece_at_work(s.id)$q$);
select pg_temp.patch('public.box_waiting_rows()', 'pieces_ct(array_agg(y.id))', $q$sum(y.w) w,$q$, $q$(pieces_ct(array_agg(y.id))).ct w,$q$);
select pg_temp.patch('public.box_waiting_rows()', 'pieces_ct(array_agg(k.id))', $q$sum(k.weight) w,$q$, $q$(pieces_ct(array_agg(k.id))).ct w,$q$);
select pg_temp.patch('public.box_waiting()', 'about', $q$'ident', batch_ident(w.batch_id))$q$, $q$'ident', batch_ident(w.batch_id), 'about', w.kind in ('packet', 'pieces') and (pieces_ct(w.blocks || w.seeds)).about)$q$);

-- ── 5. issue to polish: the lock is on the piece
select pg_temp.patch('public.polish_issue(jsonb, timestamptz)', '/* 0178 */', $q$    if exists (select 1 from polish_jobs where batch_id = b.id and status = 'issued') then raise exception 'ALREADY_AT_POLISH'; end if;
    nowh := coalesce(batch_now_heights(b.id), '{}'::jsonb);
    pick := array(select jsonb_array_elements_text(coalesce(p->'cells', '[]'::jsonb))::int);$q$, $q$    pick := array(select jsonb_array_elements_text(coalesce(p->'cells', '[]'::jsonb))::int);   /* 0178 */
    -- only the picked pieces must be in the lab (none named = all of them, so a phone with an old list never sends a piece twice)
    pside := (select string_agg(c.cell_no::text, ', ' order by c.cell_no) from batch_cells c where c.batch_id = b.id and c.held_at_cycle is null and (cardinality(pick) = 0 or c.cell_no = any(pick))
                and exists (select 1 from polish_job_pieces pp join polish_jobs x on x.id = pp.job_id where pp.piece_id = coalesce(c.seed_id, c.block_id) and x.status = 'issued' and x.deleted_at is null));
    if pside is not null then raise exception 'ALREADY_AT_POLISH (piece % of % is at polish already)', pside, b.batch_no; end if;
    pside := (select string_agg(c.cell_no::text, ', ' order by c.cell_no) from batch_cells c where c.batch_id = b.id and c.held_at_cycle is null and (cardinality(pick) = 0 or c.cell_no = any(pick)) and piece_at_work(coalesce(c.seed_id, c.block_id)));
    if pside is not null then raise exception 'AT_LASER (piece % of % is still at the laser)', pside, b.batch_no; end if;
    nowh := coalesce(batch_now_heights(b.id), '{}'::jsonb);$q$);
-- acid boiling: only the polished pieces wait for it, the other half may go to polish
select pg_temp.patch('public.station_guard(text, jsonb)', '/* 0178 */', $q$and batch_acid_pending((p->>'batch_id')::uuid) then$q$, $q$and batch_acid_pending((p->>'batch_id')::uuid)
     and not (p_kind = 'polish.issue' and jsonb_typeof(p->'cells') = 'array' and jsonb_array_length(p->'cells') > 0 and not exists (   /* 0178 */
       select 1 from batch_cells c join polish_job_pieces pp on pp.piece_id = coalesce(c.seed_id, c.block_id) join polish_jobs x on x.id = pp.job_id
        where c.batch_id = (p->>'batch_id')::uuid and c.held_at_cycle is null and p->'cells' @> to_jsonb(c.cell_no) and x.acid_status = 'pending' and x.deleted_at is null)) then$q$);

-- ── 6. rights: all of this runs inside the functions a phone may call already
do $$ declare f record; begin
  for f in select p.oid::regprocedure fn from pg_proc p where p.pronamespace = 'public'::regnamespace
              and p.proname in ('pieces_ct', 'weigh_lot', 'weigh_lot_fix', 'weigh_cycle', 'weigh_from_laser', 'weigh_from_polish', 'weigh_alone', 'weigh_grown', 'piece_lot', 'polish_ct_known', 'piece_at_work') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.fn);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function %s from anonymous', f.fn); end if;
  end loop;
end $$;

-- ── 7. what was weighed together before today (PKT-35, PJ/0028 and the like). In the order it happened, and only pieces that have no ct of their own.
--       Shares and totals go in the two new tables; of the old ones only an EMPTY "ct in" of a polish return is filled, from what the laser recorded.
do $$ declare e record; ids uuid[]; x record; n int := 0; m int := 0; r record; b record; begin
  for e in
    select 'laser' src, o.input_id ref, j.site_id site, o.created_at at, o.weight ct, null::uuid job from laser_job_outputs o join laser_jobs j on j.id = o.job_id
      where o.role = 'cell_piece' and o.piece_type = 'chocolate' and o.weight > 0 and o.deleted_at is null and j.deleted_at is null
    union all select 'polish', s.id, s.site_id, s.created_at, s.weight, s.job_id from polish_sends s where s.weight > 0 and s.deleted_at is null
    union all select 'cycle', c.id, c.site_id, c.end_entered_at, c.output_weight, null from cycles c where c.status = 'completed' and c.output_type = 'pieces' and c.output_weight > 0 and c.deleted_at is null and c.end_entered_at is not null
      and not exists (select 1 from laser_job_inputs i where i.piece_id = c.output_chocolate_id and i.mode = 'separate')
      and not exists (select 1 from cycles y where y.batch_id = c.batch_id and y.cycle_no > c.cycle_no and y.deleted_at is null and y.status = 'completed')
    order by 4 loop
    continue when exists (select 1 from weighed_lots w where w.source = e.src and w.ref_id = e.ref);
    if e.src = 'cycle' then
      continue when exists (select 1 from batch_cells bc join cycles c on c.id = e.ref and bc.batch_id = c.batch_id join laser_job_outputs o on o.piece_id = coalesce(bc.block_id, bc.seed_id) and o.created_at > e.at);   -- worked on at the laser since
      perform weigh_cycle(e.ref);
    elsif e.src = 'laser' then
      perform weigh_lot('laser', e.ref, e.site, e.at, e.ct, array(select o.piece_id from laser_job_outputs o where o.input_id = e.ref and o.role = 'cell_piece' and o.piece_type <> 'chocolate' and coalesce(o.weight, 0) = 0 and o.deleted_at is null));
    else
      ids := array(select piece_id from polish_job_pieces where job_id = e.job);
      select * into x from pieces_ct(ids);
      if x.missing = 0 and x.ct >= e.ct then update polish_sends set weight_in = x.ct where id = e.ref and weight_in is null; if found then m := m + 1; end if; end if;
      continue when exists (select 1 from blocks where id = any(ids) and weight > 0) or exists (select 1 from seeds where id = any(ids) and weight > 0);   -- they have a ct of their own: left as it is
      perform weigh_lot('polish', e.ref, e.site, e.at, e.ct, ids);
    end if;
    -- weighed alone since, or grown since: that lot is history for them
    update weighed_lot_pieces l set is_current = false from weighed_lots w where w.id = l.lot_id and w.source = e.src and w.ref_id = e.ref and l.is_current
      and (exists (select 1 from blocks k where k.id = l.piece_id and k.weight > 0) or exists (select 1 from seeds s where s.id = l.piece_id and s.weight > 0)
        or exists (select 1 from batch_cells bc join cycles c on c.batch_id = bc.batch_id and c.status = 'completed' and c.deleted_at is null where (bc.block_id = l.piece_id or bc.seed_id = l.piece_id)
                     and c.id is distinct from e.ref and coalesce(c.end_entered_at, c.end_at) > e.at and bc.added_at_cycle <= c.cycle_no and (bc.held_at_cycle is null or bc.held_at_cycle > c.cycle_no)));
    n := n + 1;
  end loop;
  raise notice '0178: % lots weighed together before today, % polish returns got their ct in', n, m;
  for b in select sb.box_no, count(*) n, coalesce(sum(k.weight), 0) was, (pieces_ct(array_agg(k.id))).* from storage_boxes sb join blocks k on k.box_id = sb.id and k.deleted_at is null where sb.purpose = 'packet' and sb.active
            group by sb.id, sb.box_no having bool_or(exists (select 1 from weighed_lot_pieces l where l.piece_id = k.id and l.is_current)) order by length(sb.box_no), sb.box_no loop
    raise notice '0178: % · % blocks · % ct → % ct', b.box_no, b.n, b.was, case when b.about then 'about ' else '' end || b.ct;
  end loop;
  for r in select job_no, polish_weight_in(id) w from polish_jobs where status = 'issued' and deleted_at is null order by issued_at loop raise notice '0178: at polish % · % ct in', r.job_no, coalesce(r.w::text, 'not known'); end loop;
end $$;
