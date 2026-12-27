-- 0181 (owner 27-12-2026, PR #154): 1. a deleted cycle is not a finished cycle (P1033). 2. every save says which new numbers it made, for the
-- green tick. 3. "Already done at laser (backlog)": an Admin closes a chocolate of before 21-12-2026 that the laser finished long ago, with a
-- record of its own and no laser job. Only adds; safe to run again.

-- one text replaced in a live definition; stops when the text is not there exactly once (so a newer live version is never overwritten)
create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0181: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── 1. soft-deleted cycles (P1033: cycle 1 deleted, still counted, so the continuation picker offered a batch that was growing)
select pg_temp.patch('public.floor_batch_json(uuid)', '/* 0181 done */', $q$(select count(*) from cycles where batch_id = b.id and status = 'completed'),$q$,
  $q$(select count(*) from cycles where batch_id = b.id and status = 'completed' and deleted_at is null /* 0181 done */),$q$);
select pg_temp.patch('public.floor_batch_json(uuid)', '/* 0181 last */', $q$from cycles lc where lc.batch_id = b.id and lc.status = 'completed' order by lc.cycle_no desc limit 1))$q$,
  $q$from cycles lc where lc.batch_id = b.id and lc.status = 'completed' and lc.deleted_at is null /* 0181 last */ order by lc.cycle_no desc limit 1))$q$);
select pg_temp.patch('public.batch_route(uuid)', '/* 0181 route */', $q$from cycles c where c.batch_id = p_batch and c.status = 'completed' order by c.cycle_no desc limit 1) lc on true$q$,
  $q$from cycles c where c.batch_id = p_batch and c.status = 'completed' and c.deleted_at is null /* 0181 route */ order by c.cycle_no desc limit 1) lc on true$q$);

-- ── 2. new numbers. While a save runs (app.created is set by sync_push) every row that gets a number is noted; the save's result carries the
-- list as "created". A new numbered table only needs its trigger here (CLAUDE.md, "Green tick").
create or replace function public.note_created() returns trigger language plpgsql security definer set search_path = public as $$
declare cur text := current_setting('app.created', true); l jsonb; n text; o text;
begin
  if coalesce(cur, '') = '' then return null; end if;   -- not inside a save
  n := to_jsonb(new)->>tg_argv[0];
  if tg_op = 'UPDATE' then o := to_jsonb(old)->>tg_argv[0]; end if;
  if coalesce(n, '') = '' or coalesce(o, '') <> '' then return null; end if;   -- only a number given for the first time
  l := cur::jsonb;
  if jsonb_array_length(l) >= 300 then return null; end if;
  perform set_config('app.created', (l || jsonb_build_object('t', tg_table_name, 'col', tg_argv[0], 'no', n, 'id', to_jsonb(new)->>'id', 'purpose', to_jsonb(new)->>'purpose'))::text, true);
  return null;
end $$;
do $$ declare x text[]; begin
  foreach x slice 1 in array array[['batches', 'batch_no'], ['chocolates', 'chocolate_no'], ['blocks', 'block_no'], ['seeds', 'seed_no'], ['storage_boxes', 'box_no'],
      ['laser_jobs', 'job_no'], ['laser_jobs', 'challan_no'], ['polish_jobs', 'job_no'], ['owner_issues', 'issue_no'], ['dept_transfers', 'transfer_no'], ['repair_jobs', 'repair_no'],
      ['repair_jobs', 'challan_no'], ['cylinder_refills', 'refill_no'], ['machine_maintenance', 'mt_no']] loop
    execute format('drop trigger if exists %I on public.%I', 'note_created_' || x[2], x[1]);
    execute format('create trigger %I after insert or update of %I on public.%I for each row execute function public.note_created(%L)', 'note_created_' || x[2], x[2], x[1], x[2]);
  end loop;
end $$;
select pg_temp.patch('public.sync_push(jsonb)', '/* 0181 begin */', $q$        res := sync_apply(it->>'kind', it->'payload', at);$q$,
  $q$        perform set_config('app.created', '[]', true); /* 0181 begin */
        res := sync_apply(it->>'kind', it->'payload', at);
        if jsonb_typeof(res) = 'object' and coalesce(current_setting('app.created', true), '[]') <> '[]' then res := res || jsonb_build_object('created', current_setting('app.created', true)::jsonb); end if;
        perform set_config('app.created', '', true);$q$);

-- ── 3. backlog laser reconcile
-- a sliced backlog lot can be weighed together like any other (0178)
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'weighed_lots_source_check' and pg_get_constraintdef(oid) like '%backlog%') then
    alter table public.weighed_lots drop constraint weighed_lots_source_check;
    alter table public.weighed_lots add constraint weighed_lots_source_check check (source in ('laser', 'polish', 'cycle', 'laser_seeds', 'backlog'));
  end if;
end $$;
create table if not exists public.backlog_laser (
  id uuid primary key,   -- the phone's id: a second send of the same save does nothing
  chocolate_id uuid not null unique references public.chocolates(id),
  batch_id uuid not null references public.batches(id),
  cycle_id uuid not null references public.cycles(id),
  site_id uuid not null references public.sites(id),
  outcome text not null check (outcome in ('separated', 'seed_removed', 'sliced')),
  destination text not null check (destination in ('batch', 'stock', 'final')),   -- where the pieces still with the chocolate went
  seeds_count int, total_ct numeric, height numeric, note text,
  made jsonb not null default '[]',   -- what was freed or made: [{type, id, no}]
  left_alone jsonb not null default '[]',   -- pieces that had already moved on: not touched
  by_person uuid not null references public.people(id),
  at timestamptz not null);
create index if not exists backlog_laser_cycle on public.backlog_laser(cycle_id);
alter table public.backlog_laser enable row level security;
revoke all on table public.backlog_laser from public, anon, authenticated;
do $$ begin if exists (select 1 from pg_roles where rolname = 'anonymous') then revoke all on table public.backlog_laser from anonymous; end if; end $$;

create or replace function public.backlog_cutoff() returns timestamptz language sql immutable as $$ select timestamptz '2026-12-21 00:00:00+05:30' $$;

-- why this chocolate cannot be reconciled; null = it can
create or replace function public.backlog_why(p_id uuid) returns text language plpgsql stable security definer set search_path = public as $$
declare ch chocolates; c cycles; b uuid;
begin
  select * into ch from chocolates where id = p_id and deleted_at is null and site_id in (select visible_site_ids());
  if ch.id is null then return 'UNKNOWN_CHOCOLATE (it is not there any more)'; end if;
  if exists (select 1 from backlog_laser where chocolate_id = ch.id) then return 'ALREADY_RECONCILED (this chocolate is already recorded as done at laser)'; end if;
  if ch.created_at >= backlog_cutoff() then return 'TOO_NEW_FOR_BACKLOG (only chocolates made before 21-12-2026: send it to the laser)'; end if;
  if ch.status = 'at_laser' or exists (select 1 from laser_job_inputs where piece_id = ch.id and status in ('pending', 'received')) then return 'ON_A_LASER_JOB (it has a real laser job: receive it from the laser there)'; end if;
  if ch.status = 'in_machine' then return 'CHOCOLATE_IN_MACHINE (it is growing now)'; end if;
  if ch.status <> 'available' then return 'CHOCOLATE_NOT_IN_STOCK (it is ' || replace(ch.status, '_', ' ') || ')'; end if;
  select * into c from cycles where output_chocolate_id = ch.id and deleted_at is null and status = 'completed' order by cycle_no desc limit 1;
  if c.id is null then return 'NO_FINISHED_CYCLE (no finished cycle made this chocolate)'; end if;
  b := coalesce(ch.batch_id, c.batch_id);
  if exists (select 1 from cycles where batch_id = b and status = 'running' and deleted_at is null) then return 'BATCH_IS_GROWING (its batch is in a machine now)'; end if;
  if exists (select 1 from cycles where batch_id = b and status = 'completed' and deleted_at is null and cycle_no > c.cycle_no) then return 'GROWN_AGAIN (the batch grew again after this chocolate)'; end if;
  if exists (select 1 from polish_jobs where batch_id = b and status = 'issued' and deleted_at is null) then return 'ALREADY_AT_POLISH (its batch is at polish)'; end if;
  if not exists (select 1 from batch_cells where batch_id = b and deleted_at is null and held_at_cycle is null) then return 'NO_PIECES_RECORDED (the batch has no pieces on record)'; end if;
  return null;
end $$;

-- the pieces of the chocolate, and whether each is still with it. A piece that is in a later batch, in stock by itself or used up has moved on and is never touched.
create or replace function public.backlog_cells(p_id uuid)
 returns table(cell_id uuid, cell_no int, piece_type text, piece_id uuid, no text, here boolean, state text, seed_no text)
 language sql stable security definer set search_path = public as $$
  select bc.id, bc.cell_no, case when bc.seed_id is null then 'block' else 'seed' end, coalesce(bc.seed_id, bc.block_id), coalesce(s.seed_no, k.block_no),
         case when exists (select 1 from batch_cells y join batches yb on yb.id = y.batch_id where y.batch_id <> bc.batch_id and y.deleted_at is null and yb.deleted_at is null
                             and y.created_at > bc.created_at and coalesce(y.seed_id, y.block_id) = coalesce(bc.seed_id, bc.block_id)) then false
              when bc.seed_id is null then k.status = 'in_batch' and k.deleted_at is null
              else s.status in ('in_batch', 'consumed') and s.deleted_at is null and not exists (select 1 from blocks z where z.seed_id = s.id and z.deleted_at is null) end,
         coalesce(s.status, k.status),
         case when bc.seed_id is null and k.seed_id is not null and not k.seed_separated and k.parent_block_id is null then (select m.seed_no from seeds m where m.id = k.seed_id) end
    from chocolates ch
    join lateral (select * from cycles x where x.output_chocolate_id = ch.id and x.deleted_at is null and x.status = 'completed' order by x.cycle_no desc limit 1) c on true
    join batch_cells bc on bc.batch_id = coalesce(ch.batch_id, c.batch_id) and bc.deleted_at is null and bc.held_at_cycle is null
    left join blocks k on k.id = bc.block_id left join seeds s on s.id = bc.seed_id
   where ch.id = p_id $$;

-- where the pieces still with it go: stay with a batch that can grow again, Final stock after a Final cycle, else free stock
create or replace function public.backlog_destination(p_id uuid) returns text language sql stable security definer set search_path = public as $$
  select case when c.is_final then 'final' when b.status = 'completed' then 'stock' else 'batch' end
    from chocolates ch
    join lateral (select * from cycles x where x.output_chocolate_id = ch.id and x.deleted_at is null and x.status = 'completed' order by x.cycle_no desc limit 1) c on true
    join batches b on b.id = coalesce(ch.batch_id, c.batch_id)
   where ch.id = p_id $$;

create or replace function public.backlog_row(p_id uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', ch.id, 'no', ch.chocolate_no, 'batch_no', b.batch_no, 'made_at', ch.created_at, 'ct', coalesce(nullif(ch.current_weight, 0), ch.weight),
           'machine', (select m.code from machines m where m.id = c.machine_id), 'run', coalesce(b.ident_run, c.run_no), 'pcs', ch.total_pieces)
    from chocolates ch
    left join lateral (select * from cycles x where x.output_chocolate_id = ch.id and x.deleted_at is null order by x.cycle_no desc limit 1) c on true
    left join batches b on b.id = coalesce(ch.batch_id, c.batch_id)
   where ch.id = p_id $$;

-- the Admin's list: what can still be reconciled, newest first
create or replace function public.backlog_laser_list(p_q text default null, p_limit int default 60) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q text := upper(regexp_replace(coalesce(p_q, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if not is_plain_admin() then raise exception 'ADMIN_ONLY'; end if;
  return (with all_rows as (
      select ch.id, ch.created_at from chocolates ch left join batches b on b.id = ch.batch_id
       where ch.deleted_at is null and ch.status = 'available' and ch.created_at < backlog_cutoff() and ch.site_id in (select visible_site_ids()) and chocolate_laser_pending(ch.id)
         and (q = '' or upper(regexp_replace(coalesce(ch.chocolate_no, ''), '[^A-Za-z0-9]', '', 'g')) like '%' || q || '%'
              or upper(regexp_replace(coalesce(b.batch_no, ''), '[^A-Za-z0-9]', '', 'g')) like '%' || q || '%'
              or upper(regexp_replace(coalesce(b.ident_run, ''), '[^A-Za-z0-9]', '', 'g')) like '%' || q || '%')),
    ok as (select id, created_at from all_rows where backlog_why(id) is null)
    select jsonb_build_object('total', (select count(*) from ok),
      'rows', coalesce((select jsonb_agg(backlog_row(t.id) order by t.created_at desc) from (select * from ok order by created_at desc limit least(greatest(p_limit, 1), 200)) t), '[]'::jsonb)));
end $$;

-- one chocolate, before the PIN: its pieces, where they will go, or why it cannot be done
create or replace function public.backlog_laser_info(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare why text;
begin
  if not is_plain_admin() then raise exception 'ADMIN_ONLY'; end if;
  why := backlog_why(p_id);
  if why is not null then return jsonb_build_object('why', why, 'row', case when why like 'UNKNOWN%' then null else backlog_row(p_id) end); end if;
  return jsonb_build_object('row', backlog_row(p_id), 'destination', backlog_destination(p_id),
    'cells', (select jsonb_agg(jsonb_build_object('cell_no', x.cell_no, 'type', x.piece_type, 'no', x.no, 'here', x.here, 'state', x.state, 'seed_no', x.seed_no) order by x.cell_no) from backlog_cells(p_id) x));
end $$;

-- the save: {id, chocolate_id, outcome, seeds?, total_ct?, height?, note?, destination, signed_by}
create or replace function public.backlog_laser_save(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare who uuid := final_approver(p - 'final_approved_by'); rid uuid := (p->>'id')::uuid; cid uuid := (p->>'chocolate_id')::uuid; what text := p->>'outcome';
  ch chocolates; c cycles; b batches; s seeds; k blocks; x record; why text; dest text; st text; n int := coalesce((p->>'seeds')::int, 0);
  tct numeric := jnum(p, 'total_ct'); h numeric := jnum(p, 'height'); made jsonb := '[]'; kept jsonb := '[]'; pid uuid; sn bigint; sno text; sid uuid; ids uuid[] := '{}'; white uuid; t2 uuid;
begin
  if who is null then raise exception 'ADMIN_ONLY (an Admin records backlog with their own PIN)'; end if;
  if exists (select 1 from backlog_laser where id = rid) then return jsonb_build_object('id', rid, 'already', true); end if;
  if what is null or what not in ('separated', 'seed_removed', 'sliced') then raise exception 'CHOOSE_WHAT_WAS_DONE'; end if;
  if what = 'sliced' and (n < 1 or n > 500) then raise exception 'SEED_COUNT_REQUIRED (how many seeds came out: 1 to 500)'; end if;
  if tct is not null and (tct <= 0 or tct > 5000) then raise exception 'CHECK_THE_WEIGHT (% ct)', tct; end if;
  if h is not null and (h <= 0 or h > 50) then raise exception 'CHECK_THE_HEIGHT (% mm)', h; end if;
  select * into ch from chocolates where id = cid for update;
  why := backlog_why(cid);
  if why is not null then raise exception '%', why; end if;
  select * into c from cycles where output_chocolate_id = ch.id and deleted_at is null and status = 'completed' order by cycle_no desc limit 1;
  select * into b from batches where id = coalesce(ch.batch_id, c.batch_id) for update;
  dest := backlog_destination(cid);
  -- the screen said where the pieces go: if that changed meanwhile, nothing is saved
  if p->>'destination' is distinct from dest then raise exception 'BACKLOG_CHANGED (where the pieces go has changed: open it again)'; end if;
  st := case dest when 'batch' then 'in_batch' when 'final' then 'finished' else 'available' end;

  for x in select * from backlog_cells(cid) order by cell_no loop
    if not x.here then kept := kept || jsonb_build_object('type', x.piece_type, 'id', x.piece_id, 'no', x.no, 'state', x.state); continue; end if;
    if what = 'sliced' then
      perform app_event('sliced'); perform set_config('app.event_note', 'Backlog: sliced into seeds at the laser, before the app', true);
      if x.piece_type = 'block' then update blocks set status = 'consumed', weight = null where id = x.piece_id; update weighed_lot_pieces set is_current = false where piece_id = x.piece_id and is_current;
      else update seeds set status = 'consumed' where id = x.piece_id; end if;
      update batch_cells set held_at_cycle = c.cycle_no + 1, hold_reason = 'Sliced into seeds', released_at = p_at, released_to = 'sliced' where id = x.cell_id;
      perform app_event(null); perform set_config('app.event_note', '', true);
      continue;
    end if;
    if x.piece_type = 'seed' then
      pid := seed_to_block(x.cell_id, null, null, p_at, st, 'backlog_laser', rid);
    else
      pid := x.piece_id;
      perform app_event('separated'); perform set_config('app.event_note', 'Backlog: separated at the laser from ' || ch.chocolate_no || ', before the app', true);
      update blocks set status = st, weight = null, height = coalesce((select final_height from cycle_cell_heights where cycle_id = c.id and cell_id = x.cell_id), height) where id = pid;
      update weighed_lot_pieces set is_current = false where piece_id = pid and is_current;
      perform app_event(null); perform set_config('app.event_note', '', true);
    end if;
    select * into k from blocks where id = pid;
    made := made || jsonb_build_object('type', 'block', 'id', pid, 'no', k.block_no);
    if what = 'seed_removed' and k.seed_id is not null and not k.seed_separated and k.parent_block_id is null then
      perform block_seed_remove(pid, p_at, rid);
      made := made || jsonb_build_object('type', 'seed', 'id', k.seed_id, 'no', (select seed_no from seeds where id = k.seed_id));
    end if;
  end loop;

  if what = 'sliced' then   -- new seeds, loose: nothing of a block is left to stay with the batch
    select id into white from colors where code = 'WHITE'; select id into t2 from stress_types where code = 'T2';
    for i in 1..n loop
      sn := next_number('barcode_seed'); sno := 'S' || sn;
      perform app_event('sliced'); perform set_config('app.event_note', 'Backlog: sliced from ' || ch.chocolate_no || ' · ' || coalesce(b.batch_no, 'batch'), true);
      insert into seeds(seed_no, barcode, site_id, size_band_id, color_id, stress_id, height, status, origin, from_batch_id)
      values (sno, '1' || lpad(sn::text, 9, '0'), ch.site_id, band_for_height(h), coalesce(ch.color_id, white), coalesce(ch.stress_id, t2), h, 'available', 'slice', b.id) returning id into sid;
      perform app_event(null); perform set_config('app.event_note', '', true);
      ids := ids || sid; made := made || jsonb_build_object('type', 'seed', 'id', sid, 'no', sno);
    end loop;
    if tct is not null then perform weigh_lot('backlog', rid, ch.site_id, p_at, tct, ids); end if;
  end if;

  perform set_config('app.importing', 'on', true);
  update chocolates set status = 'consumed', current_weight = 0, last_box_id = coalesce(box_id, last_box_id), box_id = null where id = ch.id;
  perform set_config('app.importing', 'off', true);
  insert into piece_events(piece_type, piece_id, piece_no, event_type, at, from_status, to_status, weight, batch_id, cycle_id, site_id, note, person_id, ref_table, ref_id)
  values ('chocolate', ch.id, ch.chocolate_no, case when what = 'sliced' then 'sliced' else 'separated' end, p_at, 'available', 'consumed', coalesce(nullif(ch.current_weight, 0), ch.weight), b.id, c.id, ch.site_id,
          'Backlog: already done at laser' || coalesce(' · ' || nullif(btrim(p->>'note'), ''), ''), who, 'backlog_laser', rid);
  insert into backlog_laser(id, chocolate_id, batch_id, cycle_id, site_id, outcome, destination, seeds_count, total_ct, height, note, made, left_alone, by_person, at)
  values (rid, ch.id, b.id, c.id, ch.site_id, what, case when what = 'sliced' then 'stock' else dest end, case when what = 'sliced' then n end, tct, h, nullif(btrim(p->>'note'), ''), made, kept, who, p_at);

  if what <> 'sliced' and dest = 'batch' then update cycles set output_type = 'pieces' where id = c.id; end if;   -- the next cycle starts from the pieces
  update batches set total_pieces = (select count(*) from batch_cells where batch_id = b.id and held_at_cycle is null and deleted_at is null) where id = b.id;
  if what = 'sliced' then
    update batches set status = 'completed', notes = concat_ws(' · ', nullif(notes, ''), 'Backlog: sliced into seeds') where id = b.id and status in ('loaded', 'growing')
      and not exists (select 1 from batch_cells where batch_id = b.id and deleted_at is null and held_at_cycle is null) and not exists (select 1 from machine_state where batch_id = b.id);
  end if;
  return jsonb_build_object('id', rid, 'chocolate_no', ch.chocolate_no, 'destination', case when what = 'sliced' then 'stock' else dest end, 'made', made, 'left_alone', jsonb_array_length(kept));
end $$;

-- a reconciled cycle counts as lasered, and the batch's route says so
select pg_temp.patch('public.cycle_lasered(uuid)', '/* 0181 backlog */', $q$select exists (select 1 from cycles c join laser_jobs j$q$,
  $q$select exists (select 1 from backlog_laser /* 0181 backlog */ where cycle_id = p_cycle) or exists (select 1 from cycles c join laser_jobs j$q$);
select pg_temp.patch('public.batch_route(uuid)', '/* 0181 step */', $q$        select jsonb_build_object('dept', 'polish', 'what', polish_sides_text(pj.id), 'job_no', pj.job_no,$q$,
  $q$        select jsonb_build_object('dept', 'laser', 'what', 'Backlog · already done at laser', 'job_no', null, 'out_at', r.at, 'back_at', r.at, 'mode', 'separate') /* 0181 step */
          from backlog_laser r where r.cycle_id = lc.id
        union all
        select jsonb_build_object('dept', 'polish', 'what', polish_sides_text(pj.id), 'job_no', pj.job_no,$q$);
select pg_temp.patch('public.batch_route(uuid)', '/* 0181 flag */', $q$    'after_cycle', lc.cycle_no,$q$, $q$    'after_cycle', lc.cycle_no,
    'backlog', exists (select 1 from backlog_laser r where r.cycle_id = lc.id), /* 0181 flag */$q$);

-- the new save: it checks the Admin's PIN itself
select pg_temp.patch('public.sync_required_permission(text)', 'backlog.laser', $q$when 'box.confirm' then '*'$q$, $q$when 'box.confirm' then '*' when 'backlog.laser' then '*'$q$);
select pg_temp.patch('public.sync_apply(text, jsonb, timestamptz)', 'backlog.laser', $q$  if p_kind = 'box.confirm' then return box_confirm(p, p_at); end if;$q$,
  $q$  if p_kind = 'backlog.laser' then return backlog_laser_save(p, p_at); end if;   -- 0181
  if p_kind = 'box.confirm' then return box_confirm(p, p_at); end if;$q$);

-- the queue says what was planned for the laser, so the Lab Office sees it on the line ("After cycle" on Today)
select pg_temp.patch('public.box_waiting()', '/* 0181 plan */', $q$'ident', batch_ident(w.batch_id),$q$,
  $q$'ident', batch_ident(w.batch_id), 'plan', (select to_jsonb(c.laser_plan) from cycles c where c.id = w.cycle_id), /* 0181 plan */$q$);

-- ── grants: everything closed, then only the two read functions for a signed-in phone
do $$ declare f record; begin
  for f in select p.oid::regprocedure fn, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
              and p.proname in ('note_created', 'backlog_cutoff', 'backlog_why', 'backlog_cells', 'backlog_destination', 'backlog_row', 'backlog_laser_list', 'backlog_laser_info', 'backlog_laser_save') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.fn);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke all on function %s from anonymous', f.fn); end if;
    if f.proname in ('backlog_laser_list', 'backlog_laser_info') then execute format('grant execute on function %s to authenticated', f.fn); end if;
  end loop;
end $$;
