-- 0177 (owner 25-12-2026): 1. "To put in box": a new chocolate, a new packet or a held piece waits until an Admin has pasted its label, put it in its
-- box and confirmed it with their PIN. 2. Seeds on /boxes like blocks: held seeds too go in a packet, BOX-3 or BOX-4, and a packet can be made of seeds.
-- What waits is worked out from the lots themselves: nothing here is part of a laser issue, so an issue never waits for a box, and an issued lot leaves
-- the list by itself. Only adds; safe to run again.

-- one text replaced in a live definition; stops when the text is not there exactly once (so a newer live version is never overwritten)
create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0177: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── 1. who confirmed which lot in which box, and since when lots are asked for. Read and written only through the functions below
create table if not exists public.box_placements (
  id uuid primary key default gen_random_uuid(),
  lot_kind text not null check (lot_kind in ('chocolate', 'packet', 'pieces', 'held')),
  lot_id uuid not null,   -- chocolate, packet (storage_boxes), the cycle of a separate-pieces Result, or the held piece (batch_cells)
  box_id uuid not null references public.storage_boxes(id),
  site_id uuid not null references public.sites(id),
  confirmed_by uuid not null references public.people(id),
  confirmed_at timestamptz not null default now(),
  held_at timestamptz,   -- a held piece: the hold this confirms
  device_id uuid);
create unique index if not exists box_placements_lot on public.box_placements(lot_kind, lot_id) where lot_kind <> 'held';   -- a piece can be held, freed and held again
create index if not exists box_placements_held on public.box_placements(lot_id, held_at desc) where lot_kind = 'held';
-- the list starts empty: only what is made or held from the moment this ran for the first time (one row, never moved by a second run)
create table if not exists public.box_placement_start (one boolean primary key default true check (one), started_at timestamptz not null default now());
insert into public.box_placement_start(one) values (true) on conflict do nothing;
do $$ declare t text; begin
  foreach t in array array['box_placements', 'box_placement_start'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on table public.%I from anonymous', t); end if;
  end loop;
end $$;

-- ── 2. what waits for its box now
create or replace function public.box_waiting_rows()
 returns table(key text, kind text, id uuid, no text, site_id uuid, batch_id uuid, batch_no text, cycle_id uuid, machine text, run text, pcs int, ct numeric, hold text,
               at timestamptz, box_id uuid, packet_id uuid, to_box text, cells uuid[], blocks uuid[], seeds uuid[])
 language sql stable security definer set search_path to 'public' as $function$
  with t0 as (select started_at t from box_placement_start), vis as (select visible_site_ids() s),
  -- held pieces, with the time they were held; confirmed = after that time
  held as (
    select bc.id cell, bc.batch_id, b.site_id, bc.block_id, bc.seed_id, bc.hold_decision d, coalesce(k.box_id, s.box_id) box, coalesce(k.weight, s.weight) w, e.at
      from batch_cells bc join batches b on b.id = bc.batch_id left join blocks k on k.id = bc.block_id left join seeds s on s.id = bc.seed_id
      -- when it was held; Continue batch writes no event of its own, its record has the time
      cross join lateral (select greatest((select max(e.at) from piece_events e where e.piece_id = coalesce(bc.seed_id, bc.block_id) and e.batch_id = bc.batch_id and e.event_type = 'held'),
        (select max(k2.at) from batch_continuations k2 where k2.batch_id = bc.batch_id and k2.after_cycle = bc.held_at_cycle - 1 and jsonb_array_length(coalesce(k2.hold, '[]'::jsonb)) > 0 and not exists (
           select 1 from piece_events e where e.piece_id = coalesce(bc.seed_id, bc.block_id) and e.batch_id = bc.batch_id and e.event_type = 'held'))) at) e
     where bc.held_at_cycle is not null and bc.released_at is null and bc.deleted_at is null and b.deleted_at is null and b.site_id in (select s from vis)
       and coalesce(k.status, s.status) in ('available', 'in_batch', 'finished') and coalesce(k.deleted_at, s.deleted_at) is null
       and e.at >= (select t from t0) and not exists (select 1 from box_placements p where p.lot_kind = 'held' and p.lot_id = bc.id and p.held_at >= e.at)),
  -- packets made since, with what is in them and in the lab; away again, on the way to a receiver or empty = nothing to put anywhere
  pk as (
    select sb.*, x.n, x.w, x.blocks, x.seeds, x.dec, x.nh, x.bat from storage_boxes sb
     cross join lateral (
       select count(*)::int n, sum(y.w) w, array_agg(y.id) filter (where y.ty = 'block') blocks, array_agg(y.id) filter (where y.ty = 'seed') seeds, count(*) filter (where y.held)::int nh,
              array_agg(distinct coalesce(y.d, '?')) filter (where y.held) dec, mode() within group (order by y.bat) bat
         from (select z.id, z.ty, z.w, bc.batch_id bat, coalesce(bc.held_at_cycle is not null and bc.released_at is null, false) held, bc.hold_decision d
                 from (select k.id, 'block' ty, k.weight w from blocks k where k.box_id = sb.id and k.deleted_at is null and k.status in ('available', 'in_batch', 'finished')
                       union all select s.id, 'seed', s.weight from seeds s where s.box_id = sb.id and s.deleted_at is null and s.status in ('available', 'in_batch')) z
                 left join lateral (select * from batch_cells c where (c.block_id = z.id or c.seed_id = z.id) and c.deleted_at is null order by c.created_at desc limit 1) bc on true) y) x
     where sb.purpose = 'packet' and sb.active and sb.created_at >= (select t from t0) and sb.site_id in (select s from vis) and x.n > 0
       and not exists (select 1 from box_placements p where p.lot_kind = 'packet' and p.lot_id = sb.id)
       and not exists (select 1 from handovers h where h.status in ('pending_receipt', 'rejected') and h.kind in ('laser_return', 'polish_return')
                        and h.pieces @> jsonb_build_array(jsonb_build_object('id', coalesce(x.blocks[1], x.seeds[1]))))),
  lots as (
    select 'chocolate:' || ch.id "key", 'chocolate' kind, ch.id, ch.chocolate_no no, ch.site_id, coalesce(ch.batch_id, c.batch_id) batch_id, c.id cycle_id, ch.total_pieces pcs, coalesce(nullif(ch.current_weight, 0), ch.weight) ct, null::text hold,
           ch.created_at at, ch.box_id, null::uuid packet_id, coalesce((select box_no from storage_boxes where id = ch.box_id), 'BOX-1') to_box, null::uuid[] cells, null::uuid[] blocks, null::uuid[] seeds
      from chocolates ch join cycles c on c.output_chocolate_id = ch.id and c.deleted_at is null and c.status = 'completed'
     where ch.created_at >= (select t from t0) and ch.deleted_at is null and ch.status = 'available' and ch.site_id in (select s from vis) and chocolate_laser_pending(ch.id)
       and not exists (select 1 from box_placements p where p.lot_kind = 'chocolate' and p.lot_id = ch.id)
    union all
    select 'packet:' || pk.id, 'packet', pk.id, pk.box_no, pk.site_id, pk.bat, null, pk.n, pk.w, case when '?' = any(pk.dec) then '?' when pk.nh = pk.n and cardinality(pk.dec) = 1 then pk.dec[1] end,
           pk.created_at, pk.in_box_id, pk.id, coalesce((select box_no from storage_boxes where id = pk.in_box_id),
             case when pk.nh = 0 then 'BOX-1' when '?' = any(pk.dec) then null when pk.nh = pk.n and pk.dec = '{REJECT}' then 'BOX-3' when pk.nh = pk.n and pk.dec = '{OK}' then 'BOX-4' end), null, pk.blocks, pk.seeds
      from pk
    union all
    -- a Result of separate pieces that has no packet yet: over when the batch grows again or the lot went to the laser or polish
    select 'pieces:' || c.id, 'pieces', c.id, b.batch_no, c.site_id, c.batch_id, c.id, x.n, x.w, null, c.end_at, null, null, 'BOX-1', null, x.ids, null
      from cycles c join batches b on b.id = c.batch_id and b.deleted_at is null
      cross join lateral (select count(*)::int n, sum(k.weight) w, array_agg(k.id order by bc.cell_no) ids from batch_cells bc join blocks k on k.id = bc.block_id
                           where bc.batch_id = c.batch_id and bc.held_at_cycle is null and bc.deleted_at is null and k.deleted_at is null and k.box_id is null and k.status in ('available', 'in_batch', 'finished')) x
     where c.status = 'completed' and c.output_type = 'pieces' and c.deleted_at is null and c.end_entered_at >= (select t from t0) and c.site_id in (select s from vis) and x.n > 0
       and not exists (select 1 from cycles n where n.batch_id = c.batch_id and n.deleted_at is null and n.status <> 'cancelled' and n.cycle_no > c.cycle_no)
       and not cycle_lasered(c.id) and not exists (select 1 from polish_jobs j where j.batch_id = c.batch_id and j.deleted_at is null and j.status <> 'cancelled' and j.issued_at >= c.end_at)
       and not exists (select 1 from box_placements p where p.lot_kind = 'pieces' and p.lot_id = c.id)
    union all
    -- held pieces that are in no waiting packet: one line per batch, choice and place
    select 'held:' || h.batch_id || ':' || coalesce(h.d, '?') || ':' || coalesce(h.box::text, '-'), 'held', h.batch_id, (select batch_no from batches where id = h.batch_id), h.site_id, h.batch_id, null, count(*)::int, sum(h.w), coalesce(h.d, '?'),
           max(h.at), case when sb.purpose = 'packet' then sb.in_box_id else sb.id end, case when sb.purpose = 'packet' then sb.id end,
           coalesce(case when sb.purpose = 'packet' then (select box_no from storage_boxes where id = sb.in_box_id) else sb.box_no end, case h.d when 'REJECT' then 'BOX-3' when 'OK' then 'BOX-4' end),
           array_agg(h.cell order by h.cell), array_agg(h.block_id) filter (where h.block_id is not null), array_agg(h.seed_id) filter (where h.seed_id is not null)
      from held h left join storage_boxes sb on sb.id = h.box
     where not exists (select 1 from pk where pk.id = h.box)
     group by h.batch_id, h.site_id, h.d, h.box, sb.id, sb.purpose, sb.in_box_id, sb.box_no)
  select l."key", l.kind, l.id, l.no, l.site_id, l.batch_id, b.batch_no, l.cycle_id, lc.code, coalesce(b.ident_run, lc.run_no), l.pcs, l.ct, l.hold, l.at, l.box_id, l.packet_id, l.to_box, l.cells, l.blocks, l.seeds
    from lots l left join batches b on b.id = l.batch_id
    left join lateral (select m.code, c.run_no from cycles c join machines m on m.id = c.machine_id where c.batch_id = l.batch_id and c.deleted_at is null and c.status <> 'cancelled' order by c.id = l.cycle_id desc nulls last, c.cycle_no desc limit 1) lc on true
$function$;

/* the list for the phone: the lots, and the boxes they can go in */
create or replace function public.box_waiting() returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if current_person_id() is null then raise exception 'NOT_ALLOWED: sign in first'; end if;
  return jsonb_build_object(
    'lots', coalesce((select jsonb_agg(to_jsonb(w) - 'site_id' || jsonb_build_object('packet_no', (select box_no from storage_boxes where id = w.packet_id), 'ident', batch_ident(w.batch_id)) order by w.at desc, w."key") from box_waiting_rows() w), '[]'::jsonb),
    'boxes', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'box_no', b.box_no, 'name', b.name, 'purpose', b.purpose) order by length(b.box_no), b.box_no) from storage_boxes b
                        where b.active and b.purpose <> 'packet' and b.site_id = any(array(select visible_site_ids()))), '[]'::jsonb));
end $function$;

-- ── 3. box.confirm: many lots, one Admin PIN. A lot that went to the laser meanwhile is left out and named; the others are saved
create or replace function public.box_confirm(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare who uuid := final_approver(p - 'final_approved_by'); it jsonb; w record; bx storage_boxes; pk uuid; r jsonb; cs uuid[]; k text; n int; why text; nm text;
  done jsonb := '[]'; skipped jsonb := '[]'; already int := 0;
begin
  if who is null then raise exception 'ADMIN_ONLY (an Admin confirms the box with their own PIN)'; end if;
  if jsonb_typeof(p->'lots') is distinct from 'array' or jsonb_array_length(p->'lots') = 0 then raise exception 'NO_LOTS'; end if;
  if jsonb_array_length(p->'lots') > 200 then raise exception 'TOO_MANY_LOTS (200 at a time)'; end if;
  for it in select value from jsonb_array_elements(p->'lots') loop
    k := it->>'key'; why := null; pk := null;
    if exists (select 1 from box_placements x where x.lot_kind <> 'held' and x.lot_kind || ':' || x.lot_id = k and x.site_id in (select visible_site_ids())) then already := already + 1; continue; end if;
    select * into w from box_waiting_rows() z where z."key" = k;
    if not found then
      nm := case split_part(k, ':', 1) when 'chocolate' then (select chocolate_no from chocolates where id::text = split_part(k, ':', 2)) when 'packet' then (select box_no from storage_boxes where id::text = split_part(k, ':', 2))
                 when 'pieces' then (select b.batch_no from cycles c join batches b on b.id = c.batch_id where c.id::text = split_part(k, ':', 2)) else (select batch_no from batches where id::text = split_part(k, ':', 2)) end;
      skipped := skipped || jsonb_build_object('no', coalesce(nm, '?'), 'why', 'issued or moved meanwhile'); continue; end if;
    select * into bx from storage_boxes where id = nullif(it->>'box_id', '')::uuid and active and purpose <> 'packet' and site_id = w.site_id;
    if bx.id is null then raise exception 'UNKNOWN_BOX'; end if;
    if w.hold = '?' then why := 'mark OK or REJECT first';
    elsif w.kind = 'chocolate' then
      if box_pieces_only(bx) then raise exception 'NO_WHOLE_CHOCOLATE (% is for separated blocks and seeds only)', bx.box_no; end if;
      -- never waits for a laser issue that has this lot in its hands, and so never holds one up
      perform 1 from chocolates where id = w.id and status = 'available' for update skip locked;
      if not found then why := 'being issued now'; else why := box_misfit(bx, w.id); end if;
      if why is null and w.box_id is distinct from bx.id then perform box_put(jsonb_build_object('box_id', bx.id, 'chocolate_ids', jsonb_build_array(w.id)), p_at); end if;
    elsif w.kind = 'packet' then
      pk := w.id;
    elsif w.kind = 'pieces' then
      select count(*) into n from (select 1 from blocks where id = any(w.blocks) and box_id is null and status in ('available', 'in_batch', 'finished') for update skip locked) z;
      if n <> w.pcs then why := 'being issued now';
      else
        r := box_create(jsonb_build_object('purpose', 'packet', 'site_id', w.site_id, 'name', coalesce(batch_ident(w.batch_id), w.batch_no) || ' (' || n || ' pcs)', 'block_ids', to_jsonb(w.blocks)), p_at);
        pk := (r->>'box_id')::uuid;
        insert into box_placements(lot_kind, lot_id, box_id, site_id, confirmed_by, device_id) values ('packet', pk, bx.id, w.site_id, who, (current_device()).id);
      end if;
    else
      if w.box_id is null and w.packet_id is null then raise exception 'PACKET_FIRST (make the packet of the held pieces and print its label first)'; end if;
      cs := array(select c from unnest(w.cells) c where it->'cells' is null or it->'cells' ? c::text);   -- only the pieces that were on the screen
      if cardinality(cs) = 0 then why := 'issued or moved meanwhile';
      elsif w.packet_id is not null then pk := w.packet_id;
      elsif w.box_id is distinct from bx.id then
        perform box_put(jsonb_build_object('box_id', bx.id, 'block_ids', (select coalesce(jsonb_agg(block_id), '[]') from batch_cells where id = any(cs) and block_id is not null),
                                           'seed_ids', (select coalesce(jsonb_agg(seed_id), '[]') from batch_cells where id = any(cs) and seed_id is not null)), p_at);
      end if;
    end if;
    if why is not null then skipped := skipped || jsonb_build_object('no', w.no, 'why', why); continue; end if;
    if pk is not null and (select in_box_id from storage_boxes where id = pk) is distinct from bx.id then perform box_edit(jsonb_build_object('box_id', pk, 'in_box_id', bx.id), p_at); end if;
    if w.kind = 'held' then
      insert into box_placements(lot_kind, lot_id, box_id, site_id, confirmed_by, device_id, held_at) select 'held', c, bx.id, w.site_id, who, (current_device()).id, w.at from unnest(cs) c;
    else
      insert into box_placements(lot_kind, lot_id, box_id, site_id, confirmed_by, device_id) values (w.kind, w.id, bx.id, w.site_id, who, (current_device()).id) on conflict do nothing;
    end if;
    if w.kind = 'packet' then   -- the held pieces in it are in their box with it
      insert into box_placements(lot_kind, lot_id, box_id, site_id, confirmed_by, device_id, held_at)
      select 'held', bc.id, bx.id, w.site_id, who, (current_device()).id, greatest(now(), p_at, (select max(e.at) from piece_events e where e.piece_id = coalesce(bc.seed_id, bc.block_id) and e.event_type = 'held'))
        from batch_cells bc where bc.held_at_cycle is not null and bc.released_at is null and bc.deleted_at is null and (bc.block_id = any(w.blocks) or bc.seed_id = any(w.seeds));
    end if;
    done := done || jsonb_strip_nulls(jsonb_build_object('key', k, 'no', w.no, 'box_no', bx.box_no, 'packet_id', pk, 'packet_no', (select box_no from storage_boxes where id = pk)));
  end loop;
  if done = '[]' and already = 0 then
    raise exception 'NOTHING_TO_CONFIRM (%)', (select string_agg((x->>'no') || ': ' || (x->>'why'), ', ') from jsonb_array_elements(skipped) x); end if;
  return jsonb_build_object('confirmed', jsonb_array_length(done), 'already', already > 0 and done = '[]', 'lots', done, 'skipped', skipped);
end $function$;

CREATE OR REPLACE FUNCTION public.sync_required_permission(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'batch.continue' then 'floor.load_batch' when 'batch.pieces' then 'floor.start_cycle' when 'history.link' then 'floor.load_batch' when 'history.sheet' then 'admin.manage' when 'history.archive' then 'admin.manage' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle' when 'cycle.shutdown' then 'floor.end_cycle' when 'cycle.stage' then 'floor.start_cycle' when 'leak.test' then 'floor.start_cycle' when 'cycle.stop' then 'floor.end_cycle' when 'cycle.resume' then 'floor.end_cycle' when 'cycle.reopen' then 'floor.end_cycle' when 'cycle.laser_plan' then 'floor.end_cycle' when 'packet.split' then 'stock.boxes' when 'heat.round' then 'floor.end_cycle' when 'admin.override' then 'admin.manage'
    when 'reading.add' then 'floor.reading' when 'defect.report' then 'floor.reading' when 'plan.add' then 'floor.reading' when 'plan.close' then 'floor.reading' when 'handover.seen' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'maintenance.log' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
    when 'machine.photos' then 'floor.photos' when 'recipe.change' then 'admin.manage' when 'cycle.start_time' then 'floor.start_cycle'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.send' then 'laser.receive' when 'laser.resend' then 'laser.receive' when 'laser.output' then 'laser.receive' when 'laser.machines' then 'laser.receive' when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.send' then 'polish.work' when 'polish.resend' then 'polish.work' when 'polish.cancel' then 'polish.supervise' when 'polish.ghanti' then 'polish.work'
    when 'hold.release' then 'hold.manage' when 'hold.decide' then 'hold.manage'
    when 'batch.finish' then 'final.record'
    when 'stock.old_chocolate' then 'stock.purchase'
    when 'box.create' then 'stock.boxes' when 'box.put' then 'stock.boxes' when 'box.take' then 'stock.boxes' when 'box.edit' then 'stock.boxes'
    when 'cylinder.issue' then 'utility.entry' when 'cylinder.receive' then 'utility.entry'
    when 'final.details' then 'final.record' when 'owner.issue' then 'owner.issue' when 'owner.cancel' then 'owner.issue'
    -- '*' = no single right: the action checks the person itself (receiver / sender, station role, plain admin)
    when 'handover.confirm' then '*' when 'handover.reject' then '*' when 'handover.recall' then '*' when 'handover.override' then '*' when 'handover.resend' then '*'
    when 'laser.vault_return' then '*' when 'laser.vault_withdraw' then '*' when 'acid.boil' then '*'
    when 'defect.clear' then '*' when 'layout.correct' then '*'   -- 0153: shift incharge or plain admin, checked in the action
    when 'job.edit' then '*'   -- 0175: a plain admin, checked in the action
    when 'box.confirm' then '*'   -- 0177: a plain admin, checked in the action
    when 'admin.fix' then '*'   -- 0172: a plain admin, checked in the action
    when 'result.edit' then 'admin.manage' when 'final.approve' then '*' when 'final.keep' then '*' end $function$;
select pg_temp.patch('public.sync_apply(text, jsonb, timestamptz)', 'box.confirm', $q$  if p_kind = 'job.edit' then return job_edit(p, p_at); end if;$q$, $q$  if p_kind = 'box.confirm' then return box_confirm(p, p_at); end if;   -- 0177: a plain admin, checked in the action
  if p_kind = 'job.edit' then return job_edit(p, p_at); end if;$q$);

-- ── 4. seeds like blocks: a held seed is still "in a batch" but lies in the lab, so it may go in a packet, BOX-3 or BOX-4
create or replace function public.seed_on_hold(p_seed uuid) returns boolean language sql stable security definer set search_path to 'public' as $function$
  select exists (select 1 from batch_cells bc join batches b on b.id = bc.batch_id where bc.seed_id = p_seed and bc.held_at_cycle is not null and bc.released_at is null and bc.deleted_at is null and b.deleted_at is null) $function$;
select pg_temp.patch('public.box_put(jsonb, timestamptz)', 'seed_on_hold', $q$where id = any(sids) and (status <> 'available' or$q$, $q$where id = any(sids) and (not (status = 'available' or (status = 'in_batch' and seed_on_hold(id))) or$q$);
select pg_temp.patch('public.seed_leave_box()', 'seed_on_hold', $q$if new.status <> 'available' or new.deleted_at is not null then$q$,
  $q$if not (new.status = 'available' or (new.status = 'in_batch' and seed_on_hold(new.id))) or new.deleted_at is not null then$q$);
-- back in its batch and the machine starts: out of the packet, as the blocks
select pg_temp.patch('public.cycle_blocks_leave_box()', 'update seeds', $q$  return null;$q$, $q$  update seeds s set last_box_id = s.box_id, box_id = null   -- 0177
    from batch_cells bc where bc.batch_id = new.batch_id and bc.seed_id = s.id and bc.held_at_cycle is null and s.box_id is not null;
  return null;$q$);
-- a packet made with its seeds in one go
select pg_temp.patch('public.box_create(jsonb, timestamptz)', 'seed_ids', $q$  if jsonb_array_length(coalesce(p->'block_ids', '[]'::jsonb)) > 0 then perform box_put(jsonb_build_object('box_id', b.id, 'block_ids', p->'block_ids'), p_at); end if;$q$,
  $q$  if jsonb_array_length(coalesce(p->'block_ids', '[]'::jsonb)) + jsonb_array_length(coalesce(p->'seed_ids', '[]'::jsonb)) > 0 then
    perform box_put(jsonb_build_object('box_id', b.id, 'block_ids', coalesce(p->'block_ids', '[]'::jsonb), 'seed_ids', coalesce(p->'seed_ids', '[]'::jsonb)), p_at); end if;$q$);
-- a scanned or typed seed is found too ("seeds"); "blocks" is as before
create or replace function public.packet_find(p_codes text[]) returns jsonb language sql stable security definer set search_path to 'public' as $function$
  with q as (select distinct upper(trim(x)) c from unnest(p_codes) x where trim(x) <> ''),
  hit as (
    select q.c, k.id from q join blocks k on upper(k.block_no) = q.c or upper(k.short_code) = q.c or k.barcode = q.c
    union all
    select q.c, bc.block_id from q join chocolates ch on upper(ch.chocolate_no) = q.c or upper(ch.short_code) = q.c
      join batch_cells bc on bc.batch_id = ch.batch_id and bc.block_id is not null and bc.held_at_cycle is null
    union all
    select q.c, bc.block_id from q join batches bt on upper(bt.batch_no) = q.c
      join batch_cells bc on bc.batch_id = bt.id and bc.block_id is not null and bc.held_at_cycle is null),
  sd as (select q.c, s.id from q join seeds s on (upper(s.seed_no) = q.c or upper(s.short_code) = q.c or s.barcode = q.c) and s.deleted_at is null and s.site_id = any(array(select visible_site_ids())))
  select jsonb_build_object(
    'blocks', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'no', k.block_no, 'code', k.short_code, 'weight', k.weight, 'height', k.height,
        'status', k.status, 'in_lab', k.status in ('available', 'in_batch', 'finished'),
        'box_no', (select box_no from storage_boxes where id = k.box_id),
        'run', (select batch_ident(x.batch_id) from batch_cells x where x.block_id = k.id order by x.created_at desc limit 1)) order by k.block_no)
      from blocks k where k.id in (select id from hit) and k.deleted_at is null and k.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'seeds', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'no', s.seed_no, 'code', s.short_code, 'weight', s.weight, 'height', s.height, 'length', s.length, 'width', s.width,
        'status', s.status, 'in_lab', s.status = 'available' or (s.status = 'in_batch' and seed_on_hold(s.id)), 'hold', hold_tag(s.id),
        'box_no', (select box_no from storage_boxes where id = s.box_id), 'run', null) order by s.seed_no)
      from seeds s where s.id in (select id from sd)), '[]'::jsonb),
    'missing', coalesce((select jsonb_agg(q.c) from q where not exists (select 1 from hit where hit.c = q.c) and not exists (select 1 from sd where sd.c = q.c)), '[]'::jsonb))
$function$;

-- ── 5. rights: the phone calls only box_waiting and packet_find; the rest runs inside the save (seed_on_hold also in a trigger). Nothing without a login
do $$ declare f record; begin
  for f in select p.oid::regprocedure fn, p.proname nm from pg_proc p where p.pronamespace = 'public'::regnamespace
              and p.proname in ('box_waiting', 'packet_find', 'sync_required_permission', 'box_waiting_rows', 'box_confirm', 'seed_on_hold', 'box_put', 'box_create', 'seed_leave_box', 'cycle_blocks_leave_box') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.fn);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function %s from anonymous', f.fn); end if;
    if f.nm in ('box_waiting', 'packet_find', 'sync_required_permission', 'seed_on_hold') then execute format('grant execute on function %s to authenticated', f.fn); end if;
  end loop;
end $$;
