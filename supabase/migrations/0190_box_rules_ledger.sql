-- 0190: rigid vault box rules, an append-only IN / OUT box ledger, Physical Check sign-offs.
-- The box rules apply to new IN, CONFIRM, MOVE and Make a batch actions only: nothing that already lies in a box is moved or deleted,
-- it is only flagged ("misfit") on the screen. Additive and re-runnable.
create or replace function pg_temp.patch(p_fn text, p_mark text, p_old text, p_new text) returns void language plpgsql as $f$
declare src text := pg_get_functiondef(p_fn::regprocedure);
begin
  if src like '%' || p_mark || '%' then return; end if;
  if (length(src) - length(replace(src, p_old, ''))) / length(p_old) <> 1 then raise exception '0190: text not found exactly once in % (%)', p_fn, p_mark; end if;
  execute replace(src, p_old, p_new);
end $f$;

-- ── 1. what a block / seed is, for the box rules ────────────────────────────
-- reject · ok · held (held, not marked) · needs_laser (grown, not lasered since) · rough (lasered, not faced or polished) ·
-- ready (faced or polished since it grew) · new (never grown: purchased / old stock)
create or replace function public.box_piece_state(p_id uuid) returns text language plpgsql stable security definer set search_path to 'public' as $$
declare bc batch_cells; grown_at timestamptz; grown boolean; cho uuid;
begin
  select * into bc from batch_cells where (block_id = p_id or seed_id = p_id) and deleted_at is null order by created_at desc, held_at_cycle desc nulls last limit 1;
  if bc.held_at_cycle is not null then
    if bc.hold_decision = 'REJECT' then return 'reject'; end if;
    if bc.hold_decision = 'OK' then return 'ok'; end if;
    if bc.released_at is null then return 'held'; end if;
  end if;
  select chocolate_id, grow_count > 0 or chocolate_id is not null into cho, grown from blocks where id = p_id;
  if not found then select grow_count > 0 into grown from seeds where id = p_id; end if;
  select max(c.end_at) into grown_at from batch_cells x join cycles c on c.batch_id = x.batch_id and c.status = 'completed' and c.deleted_at is null
     and c.cycle_no >= coalesce(x.added_at_cycle, 0) and (x.held_at_cycle is null or c.cycle_no < x.held_at_cycle)
   where (x.block_id = p_id or x.seed_id = p_id) and x.deleted_at is null;
  grown_at := greatest(grown_at, (select y.end_at from chocolates h join cycles y on y.id = h.origin_cycle_id where h.id = cho));
  grown := coalesce(grown, false) or grown_at is not null;
  grown_at := coalesce(grown_at, '-infinity');
  if exists (select 1 from polish_job_pieces pp join polish_jobs j on j.id = pp.job_id
              where pp.piece_id = p_id and not pp.held and j.status = 'received' and j.deleted_at is null and coalesce(j.received_at, j.issued_at) >= grown_at) then return 'ready'; end if;
  if exists (select 1 from laser_job_inputs i join laser_jobs j on j.id = i.job_id and j.deleted_at is null and 'Same Ht Facing' = any(coalesce(j.processes, '{}'))
              where i.status = 'received' and i.received_at >= grown_at and (i.piece_id in (p_id, cho) or exists (select 1 from laser_job_outputs o where o.input_id = i.id and o.piece_id = p_id)))
     or exists (select 1 from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id where o.piece_id = p_id and i.received_at >= grown_at and o.height < o.height_before)
     or (bc.batch_id is not null and grown_at > '-infinity' and batch_is_faced(bc.batch_id)) then return 'ready'; end if;
  if exists (select 1 from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id where o.piece_id = p_id and coalesce(i.received_at, o.created_at) >= grown_at)
     or exists (select 1 from laser_job_inputs i where i.piece_id = p_id and i.status = 'received' and i.received_at >= grown_at)
     or exists (select 1 from backlog_laser b join batch_cells x on x.deleted_at is null and (x.block_id = p_id or x.seed_id = p_id) join cycles c on c.id = b.cycle_id and c.batch_id = x.batch_id where c.end_at >= grown_at) then return 'rough'; end if;
  return case when grown then 'needs_laser' else 'new' end;
end $$;

-- the rule table (the app's copy: src/lib/boxRole.ts, mayHold)
create or replace function public.box_role_takes(p_role text, p_state text) returns boolean language sql immutable as $$
  select case p_role
    when 'hold_laser' then p_state in ('needs_laser', 'rough', 'new')
    when 'laser' then p_state in ('needs_laser', 'rough', 'new')
    when 'ok' then p_state in ('ok', 'rough', 'ready', 'new')
    when 'reject' then p_state = 'reject'
    when 'loading' then p_state in ('ready', 'new')
    else true end $$;

create or replace function public.box_state_words(p_state text) returns text language sql immutable as $$
  select case p_state when 'reject' then 'a rejected piece' when 'ok' then 'an OK held piece' when 'held' then 'held and not marked OK or REJECT yet'
    when 'needs_laser' then 'not lasered yet' when 'rough' then 'lasered but not faced or polished' when 'ready' then 'faced or polished stock' else 'new stock' end $$;

-- why this lot may not go into this vault box (null = it may). p_role null = not a vault box.
create or replace function public.box_rule_why(p_role text, p_type text, p_id uuid) returns text language plpgsql stable security definer set search_path to 'public' as $$
declare st text; rec record;
begin
  if p_role is null then return null; end if;
  if p_type = 'chocolate' then
    if p_role not in ('hold_laser', 'laser') then return 'a whole chocolate goes only in Hold for Laser or the Laser Box'; end if;
    if not chocolate_laser_pending(p_id) then return 'its laser work is already done, or it is at the laser'; end if;
    return null;
  end if;
  if p_type = 'packet' then
    for rec in select id from blocks where box_id = p_id and deleted_at is null union all select id from seeds where box_id = p_id and deleted_at is null loop
      st := box_piece_state(rec.id);
      if not box_role_takes(p_role, st) then return box_state_words(st); end if;
    end loop;
    return null;
  end if;
  st := box_piece_state(p_id);
  return case when box_role_takes(p_role, st) then null else box_state_words(st) end;
end $$;

-- ── 2. the ledger: written by triggers, so no save can move stock without a line ──
create table if not exists public.box_ledger (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  signed_by uuid,
  action text not null,
  from_box_id uuid, to_box_id uuid,       -- where the lot itself lies (a packet or a box)
  from_vault_id uuid, to_vault_id uuid,   -- the box it is in, also through its packet
  lot_kind text not null, lot_id uuid not null, code text,
  pcs int not null default 1, ct numeric,
  reason text,
  sync_kind text,
  txid bigint not null default txid_current());
create index if not exists box_ledger_from on public.box_ledger (from_box_id, at);
create index if not exists box_ledger_to on public.box_ledger (to_box_id, at);
create index if not exists box_ledger_fromv on public.box_ledger (from_vault_id, at);
create index if not exists box_ledger_tov on public.box_ledger (to_vault_id, at);
create index if not exists box_ledger_tx on public.box_ledger (txid);
alter table public.box_ledger enable row level security;

create or replace function public.box_ledger_keep() returns trigger language plpgsql as $$
begin raise exception 'BOX_LEDGER_IS_APPEND_ONLY'; end $$;
drop trigger if exists box_ledger_keep on public.box_ledger;
create trigger box_ledger_keep before update or delete on public.box_ledger for each row execute function public.box_ledger_keep();

create or replace function public.box_vault_of(p_box uuid) returns uuid language sql stable security definer set search_path to 'public' as $$
  select case when b.purpose = 'packet' then b.in_box_id else b.id end from storage_boxes b where b.id = p_box $$;

create or replace function public.box_ledger_add(p_from uuid, p_to uuid, p_fromv uuid, p_tov uuid, p_kind text, p_id uuid, p_code text, p_pcs int, p_ct numeric)
returns void language plpgsql security definer set search_path to 'public' as $$
declare k text := nullif(current_setting('app.box_kind', true), ''); act text;
begin
  act := case
    when k = 'box.confirm' then 'CONFIRM'
    when p_to is null and k like 'box.%' then 'TAKE_OUT'
    when p_to is null and k = 'laser.issue' then 'ISSUE_LASER'
    when p_to is null and k = 'polish.issue' then 'ISSUE_POLISH'
    when p_to is null and k in ('batch.load', 'batch.pieces', 'batch.continue', 'cycle.start') then 'LOAD_BATCH'
    when p_to is null and k = 'owner.issue' then 'FINAL_ISSUE'
    when p_from is null and (k like 'laser.%' or k like 'polish.%' or k like 'handover.%') then 'RETURN_VAULT'
    when p_from is null then 'IN' when p_to is null then 'OUT' else 'MOVE' end;
  insert into box_ledger(signed_by, action, from_box_id, to_box_id, from_vault_id, to_vault_id, lot_kind, lot_id, code, pcs, ct, reason, sync_kind)
  values (coalesce(nullif(current_setting('app.box_by', true), '')::uuid, current_person_id()), act, p_from, p_to, p_fromv, p_tov, p_kind, p_id, p_code, p_pcs, p_ct,
          nullif(current_setting('app.box_reason', true), ''), k);
end $$;

-- a chocolate, block or seed moved: in, out, between boxes, or deleted while in one
create or replace function public.box_ledger_lot() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare a uuid; b uuid; r jsonb := to_jsonb(new); o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end; kind text; code text; ct numeric;
begin
  a := case when o->>'deleted_at' is null then (o->>'box_id')::uuid end;
  b := case when r->>'deleted_at' is null then (r->>'box_id')::uuid end;
  if a is not distinct from b then return null; end if;
  kind := case tg_table_name when 'chocolates' then 'chocolate' when 'blocks' then 'block' else 'seed' end;
  code := coalesce(r->>'chocolate_no', r->>'block_no', r->>'seed_no');
  ct := coalesce((r->>'current_weight')::numeric, (r->>'weight')::numeric, (o->>'current_weight')::numeric, (o->>'weight')::numeric);
  perform box_ledger_add(a, b, box_vault_of(a), box_vault_of(b), kind, (r->>'id')::uuid, code, coalesce((r->>'total_pieces')::int, 1), ct);
  return null;
end $$;

-- a packet was put into a box, moved or taken out of it (with the pieces in it)
create or replace function public.box_ledger_packet() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare a uuid := case when tg_op = 'UPDATE' then old.in_box_id end; ids uuid[];
begin
  if new.purpose <> 'packet' or a is not distinct from new.in_box_id then return null; end if;
  ids := array(select id from blocks where box_id = new.id and deleted_at is null union all select id from seeds where box_id = new.id and deleted_at is null);
  perform box_ledger_add(a, new.in_box_id, a, new.in_box_id, 'packet', new.id, new.box_no, cardinality(ids),
                         case when cardinality(ids) > 0 then (pieces_ct(ids)).ct end);
  return null;
end $$;

-- an Admin confirmed a lot in the box it already lies in: no column changes, the line is still written
create or replace function public.box_ledger_confirm() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare kd text := new.lot_kind; lid uuid := new.lot_id; code text; n int := 1; w numeric; ids uuid[]; here uuid;
begin
  if new.box_id is null or kd = 'pieces' then return null; end if;
  if kd = 'held' then
    select coalesce(seed_id, block_id), case when seed_id is not null then 'seed' else 'block' end into lid, kd from batch_cells where id = new.lot_id;
    if lid is null then return null; end if;
  end if;
  if exists (select 1 from box_ledger where txid = txid_current() and id > coalesce(nullif(current_setting('app.box_mark', true), '')::bigint, 0) and lot_id = lid and to_vault_id = new.box_id) then return null; end if;
  if kd = 'packet' then
    select box_no into code from storage_boxes where id = lid;
    ids := array(select id from blocks where box_id = lid and deleted_at is null union all select id from seeds where box_id = lid and deleted_at is null);
    n := cardinality(ids); if n > 0 then w := (pieces_ct(ids)).ct; end if; here := lid;
  elsif kd = 'chocolate' then select chocolate_no, total_pieces, coalesce(current_weight, weight), box_id into code, n, w, here from chocolates where id = lid;
  elsif kd = 'block' then select block_no, weight, box_id into code, w, here from blocks where id = lid;
  else select seed_no, weight, box_id into code, w, here from seeds where id = lid; end if;
  -- a held piece still in a batch may have no box of its own: it lies where its lot was confirmed
  insert into box_ledger(signed_by, action, from_box_id, to_box_id, from_vault_id, to_vault_id, lot_kind, lot_id, code, pcs, ct, sync_kind)
  values (new.confirmed_by, 'CONFIRM', coalesce(here, new.box_id), coalesce(here, new.box_id), new.box_id, new.box_id, kd, lid, code, coalesce(n, 1), w,
          nullif(current_setting('app.box_kind', true), ''));
  return null;
end $$;

drop trigger if exists zz_box_ledger_ins on public.chocolates;
create trigger zz_box_ledger_ins after insert on public.chocolates for each row when (new.box_id is not null) execute function public.box_ledger_lot();
drop trigger if exists zz_box_ledger_upd on public.chocolates;
create trigger zz_box_ledger_upd after update on public.chocolates for each row when (old.box_id is distinct from new.box_id or old.deleted_at is distinct from new.deleted_at) execute function public.box_ledger_lot();
drop trigger if exists zz_box_ledger_ins on public.blocks;
create trigger zz_box_ledger_ins after insert on public.blocks for each row when (new.box_id is not null) execute function public.box_ledger_lot();
drop trigger if exists zz_box_ledger_upd on public.blocks;
create trigger zz_box_ledger_upd after update on public.blocks for each row when (old.box_id is distinct from new.box_id or old.deleted_at is distinct from new.deleted_at) execute function public.box_ledger_lot();
drop trigger if exists zz_box_ledger_ins on public.seeds;
create trigger zz_box_ledger_ins after insert on public.seeds for each row when (new.box_id is not null) execute function public.box_ledger_lot();
drop trigger if exists zz_box_ledger_upd on public.seeds;
create trigger zz_box_ledger_upd after update on public.seeds for each row when (old.box_id is distinct from new.box_id or old.deleted_at is distinct from new.deleted_at) execute function public.box_ledger_lot();
drop trigger if exists zz_box_ledger_packet on public.storage_boxes;
create trigger zz_box_ledger_packet after insert or update on public.storage_boxes for each row execute function public.box_ledger_packet();
drop trigger if exists zz_box_ledger_confirm on public.box_placements;
create trigger zz_box_ledger_confirm after insert or update on public.box_placements for each row execute function public.box_ledger_confirm();

-- ── 3. around every save: who and why for the ledger, then the rules on what just moved ──
create or replace function public.box_context(p_kind text, p jsonb) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform set_config('app.box_kind', p_kind, true);
  perform set_config('app.box_by', coalesce(final_approver(p - 'final_approved_by'), current_person_id())::text, true);
  perform set_config('app.box_reason', coalesce(nullif(trim(p->>'reason'), ''), ''), true);
  perform set_config('app.box_mark', coalesce((select max(id) from box_ledger), 0)::text, true);
end $$;

create or replace function public.box_after(p_kind text, p jsonb) returns void language plpgsql security definer set search_path to 'public' as $$
declare mark bigint := coalesce(nullif(current_setting('app.box_mark', true), '')::bigint, 0); me bigint := txid_current(); x record; why text; one uuid;
  by_user boolean := p_kind in ('box.put', 'box.edit', 'box.place', 'box.confirm', 'box.create'); adm uuid := final_approver(p - 'final_approved_by');
begin
  -- Make a batch takes a block straight out of its box (it stayed there until the cycle started)
  if p_kind in ('batch.load', 'batch.pieces', 'batch.continue') then
    update blocks k set last_box_id = k.box_id, box_id = null
      from batch_cells c where c.block_id = k.id and c.deleted_at is null and c.held_at_cycle is null and k.box_id is not null and k.status = 'in_batch'
       and c.batch_id = nullif(p->>'batch_id', '')::uuid;
  end if;
  -- a new packet made from pieces of one vault box stays in that box
  if p_kind = 'box.create' then
    select (array_agg(distinct from_vault_id))[1] into one from box_ledger
     where txid = me and id > mark and lot_kind in ('block', 'seed') having count(distinct coalesce(from_vault_id::text, '-')) = 1;
    if one is not null then update storage_boxes set in_box_id = one where id = nullif(current_setting('app.box_new', true), '')::uuid and purpose = 'packet' and in_box_id is null;
    end if;
  end if;

  if by_user then
    for x in select l.*, v.box_role, coalesce(v.name, v.box_no) box_name from box_ledger l join storage_boxes v on v.id = l.to_vault_id
              where l.txid = me and l.id > mark and v.box_role is not null and (l.to_vault_id is distinct from l.from_vault_id or l.action = 'CONFIRM') loop
      why := box_rule_why(x.box_role, x.lot_kind, x.lot_id);
      if why is not null then raise exception 'BOX_RULE (% cannot go in the %: %)', x.code, x.box_name, why; end if;
    end loop;
  end if;

  -- out of a box and into no box: only an Admin, with a reason
  if p_kind like 'box.%' then
    for x in select l.code from box_ledger l where l.txid = me and l.id > mark and l.to_box_id is null and (p_kind = 'box.take' or l.from_vault_id is not null) limit 1 loop
      if adm is null then raise exception 'ADMIN_ONLY (an Admin takes % out of its box with their own PIN)', x.code; end if;
      if nullif(trim(p->>'reason'), '') is null then raise exception 'REASON_REQUIRED (say why % leaves its box)', x.code; end if;
    end loop;
  end if;

  -- Make a batch: nothing from the laser boxes; the Rejection Box only as a named trial run
  if p_kind in ('batch.load', 'batch.pieces', 'batch.continue') then
    for x in select l.code, v.box_role, coalesce(v.name, v.box_no) box_name from box_ledger l join storage_boxes v on v.id = l.from_vault_id
              where l.txid = me and l.id > mark and l.action = 'LOAD_BATCH' and v.box_role in ('hold_laser', 'laser', 'reject') loop
      if x.box_role <> 'reject' then raise exception 'BOX_RULE (% is in the %: it goes to the laser before it goes into a batch)', x.code, x.box_name; end if;
      if not coalesce((p->>'trial_from_reject')::boolean, false) then raise exception 'BOX_RULE (% is in the %: load it only as a confirmed trial run)', x.code, x.box_name; end if;
      update batches set is_trial = true, from_reject = true where id = nullif(p->>'batch_id', '')::uuid;
    end loop;
  end if;

  -- a save of the floor put pieces back into a packet whose box no longer takes them: the packet waits in no box, never silently in the wrong one
  if not by_user and p_kind not like 'box.%' then
    for x in select distinct s.id, s.in_box_id, v.box_role, coalesce(v.name, v.box_no) box_name from box_ledger l
               join storage_boxes s on s.id = l.to_box_id and s.purpose = 'packet' join storage_boxes v on v.id = s.in_box_id and v.box_role is not null
              where l.txid = me and l.id > mark and l.lot_kind in ('block', 'seed') and l.from_box_id is null and box_rule_why(v.box_role, l.lot_kind, l.lot_id) is not null loop
      perform set_config('app.box_reason', 'No longer belongs in the ' || x.box_name || ': put the packet in the right box', true);
      update storage_boxes set in_box_id = null where id = x.id;
    end loop;
  end if;
  perform set_config('app.box_kind', '', true); perform set_config('app.box_by', '', true); perform set_config('app.box_reason', '', true); perform set_config('app.box_new', '', true);
end $$;

alter table public.batches add column if not exists from_reject boolean not null default false;

select pg_temp.patch('public.sync_push(jsonb)', '/* 0190 begin */', $q$        res := sync_apply(it->>'kind', it->'payload', at);$q$,
$q$        perform box_context(it->>'kind', it->'payload'); /* 0190 begin */
        res := sync_apply(it->>'kind', it->'payload', at);
        if it->>'kind' = 'box.create' then perform set_config('app.box_new', coalesce(res->>'box_id', ''), true); end if;
        perform box_after(it->>'kind', it->'payload');$q$);

-- ── 4. Physical Check sign-off ──
create table if not exists public.box_checks (
  id uuid primary key default gen_random_uuid(),
  box_id uuid not null references public.storage_boxes(id),
  checked_at timestamptz not null default now(),
  checked_by uuid not null,
  matched_count int not null check (matched_count >= 0),
  missing_count int not null check (missing_count >= 0),
  unexpected_count int not null check (unexpected_count >= 0),
  note text,
  device_id uuid);
create index if not exists box_checks_box on public.box_checks (box_id, checked_at desc);
alter table public.box_checks enable row level security;

create or replace function public.box_check(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare who uuid := final_approver(p - 'final_approved_by'); b storage_boxes; cid uuid := coalesce(nullif(p->>'check_id', '')::uuid, gen_random_uuid());
begin
  if who is null then raise exception 'ADMIN_ONLY (an Admin signs a Physical Check with their own PIN)'; end if;
  select * into b from storage_boxes where id = (p->>'box_id')::uuid and active and site_id in (select visible_site_ids());
  if b.id is null then raise exception 'UNKNOWN_BOX'; end if;
  insert into box_checks(id, box_id, checked_at, checked_by, matched_count, missing_count, unexpected_count, note, device_id)
  values (cid, b.id, least(coalesce(p_at, now()), now()), who, (p->>'matched')::int, (p->>'missing')::int, (p->>'unexpected')::int, nullif(trim(p->>'note'), ''), (current_device()).id)
  on conflict (id) do nothing;
  return jsonb_build_object('box_id', b.id, 'box_no', b.box_no, 'check_id', cid);
end $$;

select pg_temp.patch('public.sync_required_permission(text)', 'box.check', $q$when 'box.confirm' then '*'$q$, $q$when 'box.check' then '*' when 'box.confirm' then '*'$q$);
select pg_temp.patch('public.sync_apply(text,jsonb,timestamptz)', 'box_check(p, p_at)', $q$  if p_kind = 'box.place' then return box_place(p, p_at); end if;$q$,
$q$  if p_kind = 'box.check' then return box_check(p, p_at); end if;   -- 0190
  if p_kind = 'box.place' then return box_place(p, p_at); end if;$q$);

-- ── 5. a whole chocolate is auto-filled only into a laser box, whatever a box's switch says ──
select pg_temp.patch('public.chocolate_auto_box()', '/* 0190 */', $q$and active and auto_fill$q$, $q$and active and auto_fill and coalesce(box_role, 'hold_laser') in ('hold_laser', 'laser') /* 0190 */$q$);

-- ── 6. the board says each piece's state, what is misplaced, and each box's last check ──
select pg_temp.patch('public.box_board()', 'last_check', $q$'in_box_no', (select x.box_no from storage_boxes x where x.id = b.in_box_id),$q$,
$q$'in_box_no', (select x.box_no from storage_boxes x where x.id = b.in_box_id),
    'last_check', (select jsonb_build_object('at', k.checked_at, 'by', pe.name, 'matched', k.matched_count, 'missing', k.missing_count, 'unexpected', k.unexpected_count)
      from box_checks k left join people pe on pe.id = k.checked_by where k.box_id = b.id order by k.checked_at desc limit 1),$q$);
select pg_temp.patch('public.box_board()', 'box_rule_why(b.box_role', $q$'misfit', box_misfit(b, c.id))$q$,
$q$'misfit', coalesce(box_rule_why(b.box_role, 'chocolate', c.id), box_misfit(b, c.id)))$q$);
select pg_temp.patch('public.box_board()', '/* 0190 block */', $q$'hold', hold_tag(k.id), 'cell', bc.cell_no,$q$,
$q$'hold', hold_tag(k.id), 'cell', bc.cell_no, /* 0190 block */ 'state', box_piece_state(k.id),
        'misfit', case when not box_role_takes(coalesce(b.box_role, (select v.box_role from storage_boxes v where v.id = b.in_box_id)), box_piece_state(k.id)) then box_state_words(box_piece_state(k.id)) end,$q$);
select pg_temp.patch('public.box_board()', '/* 0190 seed */', $q$'hold', hold_tag(s.id),$q$,
$q$'hold', hold_tag(s.id), /* 0190 seed */ 'state', box_piece_state(s.id),
        'misfit', case when not box_role_takes(coalesce(b.box_role, (select v.box_role from storage_boxes v where v.id = b.in_box_id)), box_piece_state(s.id)) then box_state_words(box_piece_state(s.id)) end,$q$);

-- ── 7. reading ──
create or replace function public.box_ledger_list(p_box uuid, p_limit int default 500) returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(to_jsonb(r) order by r.id desc), '[]'::jsonb) from (
    select l.id, l.at, l.action, l.lot_kind, l.lot_id, l.code, l.pcs, l.ct, l.reason, p.name as by_name,
           l.from_box_id, l.to_box_id, f.box_no as from_no, coalesce(f.name, f.box_no) as from_name, t.box_no as to_no, coalesce(t.name, t.box_no) as to_name,
           case when (b.id in (l.to_box_id, l.to_vault_id)) and not (b.id in (l.from_box_id, l.from_vault_id) and l.from_box_id is not null) then 'IN'
                when (b.id in (l.from_box_id, l.from_vault_id)) and not coalesce(b.id in (l.to_box_id, l.to_vault_id), false) then 'OUT' else 'MOVE' end as way
      from storage_boxes b
      join box_ledger l on b.id in (l.from_box_id, l.to_box_id, l.from_vault_id, l.to_vault_id)
      left join people p on p.id = l.signed_by
      left join storage_boxes f on f.id = l.from_box_id left join storage_boxes t on t.id = l.to_box_id
     where b.id = p_box and b.site_id in (select visible_site_ids())
     order by l.id desc limit least(greatest(coalesce(p_limit, 500), 1), 5000)) r $$;

-- what is in stock and lies in no box: a chocolate, or a block / seed that was taken out of one (packets are on the board itself)
create or replace function public.box_outside() returns jsonb language sql stable security definer set search_path to 'public' as $$
  with vis as (select array(select visible_site_ids()) s),
  x as (select c.id, 'chocolate' ty, c.chocolate_no no, c.updated_at at from chocolates c, vis where c.box_id is null and c.deleted_at is null and c.status = 'available' and c.site_id = any(vis.s)
    union all select k.id, 'block', k.block_no, k.updated_at from blocks k, vis where k.box_id is null and k.last_box_id is not null and k.deleted_at is null and k.status = 'available' and k.site_id = any(vis.s)
    union all select d.id, 'seed', d.seed_no, d.updated_at from seeds d, vis where d.box_id is null and d.last_box_id is not null and d.deleted_at is null and d.status = 'available' and d.site_id = any(vis.s))
  select jsonb_build_object('chocolates', (select count(*) from x where ty = 'chocolate'), 'pieces', (select count(*) from x where ty <> 'chocolate'),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', y.id, 'type', y.ty, 'no', y.no)) from (select * from x order by at desc limit 100) y), '[]'::jsonb)) $$;

revoke all on table public.box_ledger, public.box_checks from public;
do $$
declare r text; f text;
begin
  foreach r in array array['anon', 'authenticated', 'anonymous'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on table public.box_ledger, public.box_checks from %I', r);
      foreach f in array array['box_piece_state(uuid)', 'box_role_takes(text,text)', 'box_state_words(text)', 'box_rule_why(text,text,uuid)', 'box_ledger_keep()', 'box_vault_of(uuid)',
        'box_ledger_add(uuid,uuid,uuid,uuid,text,uuid,text,integer,numeric)', 'box_ledger_lot()', 'box_ledger_packet()', 'box_ledger_confirm()', 'box_context(text,jsonb)', 'box_after(text,jsonb)', 'box_check(jsonb,timestamptz)'] loop
        execute format('revoke all on function public.%s from public, %I', f, r);
      end loop;
    end if;
  end loop;
  revoke all on function public.box_ledger_list(uuid, int) from public;
  revoke all on function public.box_outside() from public;
  foreach r in array array['authenticated', 'anonymous'] loop
    if exists (select 1 from pg_roles where rolname = r) and has_function_privilege(r, 'public.box_board()', 'execute') then
      execute format('grant execute on function public.box_ledger_list(uuid, int) to %I', r);
      execute format('grant execute on function public.box_outside() to %I', r); end if;
  end loop;
end $$;
