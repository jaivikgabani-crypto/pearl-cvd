-- 0175 (owner 25-12-2026, full audit): purchase prices for Owner / Admin only · seeds in box.put / box.take and no whole chocolate in BOX-3 / BOX-4 · no cycle
-- without a real moly Ø · what a batch weighs now knows the polish loss · heights after polish on the Batch page · Seed Remove target height · an Admin
-- corrects an open laser / polish job in place · what a scan of a lot at the laser / polish shows · the seed's own height (cycle 1).
-- Additive: new columns, new functions, live functions replaced. Nothing is dropped and no saved row changes.

-- one text replaced in a live definition; stops when the text is not there exactly once (so a newer live version is never overwritten)
create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0175: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ── 1. purchase prices: any signed-in phone could read them through the data API. All other columns stay readable
do $$ begin
  revoke select on public.purchases from public, anon, authenticated;
  execute (select format('grant select (%s) on public.purchases to authenticated', string_agg(quote_ident(column_name), ', ' order by ordinal_position))
             from information_schema.columns where table_schema = 'public' and table_name = 'purchases' and column_name not in ('price_ct', 'total_value'));
  if exists (select 1 from pg_roles where rolname = 'anonymous') then revoke select on public.purchases from anonymous; end if;
end $$;
create or replace function public.purchase_prices() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce((select role = 'admin' or is_owner from people where id = current_person_id()), false) then raise exception 'NOT_ALLOWED: purchase prices (admin and owner only)'; end if;
  return coalesce((select jsonb_object_agg(id, jsonb_build_object('price_ct', price_ct, 'total_value', total_value)) from purchases
                    where deleted_at is null and site_id = any(array(select visible_site_ids())) and (price_ct is not null or total_value is not null)), '{}'::jsonb);
end $$;
revoke all on function public.purchase_prices() from public, anon; grant execute on function public.purchase_prices() to authenticated;

-- the owner only looks (0149); this one is called directly, not through sync_apply
select pg_temp.patch('public.create_purchase(jsonb)', 'OWNER_READ_ONLY', $q$declare r jsonb := create_purchase_main(p); rows jsonb$q$, $q$declare r jsonb; rows jsonb$q$);
select pg_temp.patch('public.create_purchase(jsonb)', 'OWNER_READ_ONLY', $q$begin
  if p->>'kind' = 'block' and r ?$q$, $q$begin
  if coalesce((select is_owner from people where id = current_person_id()), false) then raise exception 'OWNER_READ_ONLY (the owner screen only looks; an admin or the floor does this)'; end if;   -- 0175
  r := create_purchase_main(p);
  if p->>'kind' = 'block' and r ?$q$);

-- ── 2. boxes. BOX-3 (rejection) and BOX-4 (OK) hold separated blocks and seeds, never a whole chocolate
create or replace function public.box_pieces_only(p_box storage_boxes) returns boolean language sql immutable set search_path = public as $$
  select p_box.purpose <> 'packet' and p_box.box_no ~* '^BOX-0*[34]$' $$;
revoke all on function public.box_pieces_only(storage_boxes) from public, anon;
grant execute on function public.box_pieces_only(storage_boxes) to authenticated;   -- read by the trigger below as the caller

create or replace function public.seed_leave_box() returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if new.box_id is null then return new; end if;
  if new.status <> 'available' or new.deleted_at is not null then
    new.last_box_id := new.box_id; new.box_id := null;
  elsif new.box_id is distinct from old.box_id and not exists (select 1 from storage_boxes b where b.id = new.box_id and (b.purpose = 'packet' or box_pieces_only(b)) and b.active and b.site_id = new.site_id) then
    raise exception 'SEEDS_GO_IN_A_PACKET';
  end if;
  return new;
end $$;

revoke all on function public.seed_leave_box() from public, anon, authenticated;   -- a trigger only
create or replace function public.box_put(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare b storage_boxes; ids uuid[]; kids uuid[]; sids uuid[]; bad text; n int; m int := 0; s int := 0; loose boolean;
begin
  select * into b from storage_boxes where id = (p->>'box_id')::uuid;
  if b.id is null then raise exception 'UNKNOWN_BOX'; end if;
  ids := array(select (x)::uuid from jsonb_array_elements_text(coalesce(p->'chocolate_ids', '[]'::jsonb)) x);
  kids := array(select (x)::uuid from jsonb_array_elements_text(coalesce(p->'block_ids', '[]'::jsonb)) x);
  sids := array(select (x)::uuid from jsonb_array_elements_text(coalesce(p->'seed_ids', '[]'::jsonb)) x);   -- 0175
  loose := b.purpose = 'packet' or box_pieces_only(b);
  if b.purpose = 'packet' and cardinality(ids) > 0 then raise exception 'ONLY_BLOCKS_GO_IN_A_PACKET %', b.box_no; end if;
  if box_pieces_only(b) and cardinality(ids) > 0 then raise exception 'NO_WHOLE_CHOCOLATE (% is for separated blocks and seeds only)', b.box_no; end if;
  if not loose and cardinality(kids) > 0 then raise exception 'BLOCKS_GO_IN_A_PACKET (not in %)', b.box_no; end if;
  if not loose and cardinality(sids) > 0 then raise exception 'SEEDS_GO_IN_A_PACKET (not in %)', b.box_no; end if;
  select string_agg(chocolate_no, ', ') into bad from chocolates where id = any(ids) and (status <> 'available' or site_id <> b.site_id);
  if bad is not null then raise exception 'NOT_IN_STOCK %', bad; end if;
  select string_agg(chocolate_no || ' (' || box_misfit(b, id) || ')', ', ') into bad from chocolates where id = any(ids) and box_misfit(b, id) is not null;
  if bad is not null then raise exception 'DOES_NOT_FIT_BOX % %', b.box_no, bad; end if;
  select string_agg(block_no || ' (' || replace(status, '_', ' ') || ')', ', ') into bad from blocks
   where id = any(kids) and (status not in ('available', 'in_batch', 'finished') or site_id <> b.site_id or deleted_at is not null);
  if bad is not null then raise exception 'NOT_IN_THE_LAB %', bad; end if;
  select string_agg(seed_no || ' (' || replace(status, '_', ' ') || ')', ', ') into bad from seeds
   where id = any(sids) and (status <> 'available' or site_id <> b.site_id or deleted_at is not null);
  if bad is not null then raise exception 'NOT_IN_THE_LAB %', bad; end if;
  update chocolates set box_id = b.id where id = any(ids) and box_id is distinct from b.id;
  get diagnostics n = row_count;
  update blocks set box_id = b.id where id = any(kids) and box_id is distinct from b.id;
  get diagnostics m = row_count;
  update seeds set box_id = b.id where id = any(sids) and box_id is distinct from b.id;
  get diagnostics s = row_count;
  if b.location_id is not null then
    update chocolates set location_id = b.location_id where id = any(ids) and location_id is distinct from b.location_id;
    update blocks set location_id = b.location_id where id = any(kids) and location_id is distinct from b.location_id;
    update seeds set location_id = b.location_id where id = any(sids) and location_id is distinct from b.location_id;
  end if;
  return jsonb_build_object('box_id', b.id, 'box_no', b.box_no, 'moved', n + m + s,
    'in_box', (select count(*) from chocolates where box_id = b.id) + (select count(*) from blocks where box_id = b.id) + (select count(*) from seeds where box_id = b.id and deleted_at is null));
end $$;
create or replace function public.box_take(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare n int; m int; s int;
begin
  update chocolates set box_id = null where box_id is not null
     and id = any(array(select (x)::uuid from jsonb_array_elements_text(coalesce(p->'chocolate_ids', '[]'::jsonb)) x));
  get diagnostics n = row_count;
  update blocks set last_box_id = box_id, box_id = null where box_id is not null
     and id = any(array(select (x)::uuid from jsonb_array_elements_text(coalesce(p->'block_ids', '[]'::jsonb)) x));
  get diagnostics m = row_count;
  update seeds set last_box_id = box_id, box_id = null where box_id is not null   -- 0175
     and id = any(array(select (x)::uuid from jsonb_array_elements_text(coalesce(p->'seed_ids', '[]'::jsonb)) x));
  get diagnostics s = row_count;
  return jsonb_build_object('taken', n + m + s);
end $$;

-- ── 3. Start cycle: the holder Ø is the top moly's Ø, always, and never 0 mm or unknown (PE04 ran on a batch with no Ø)
select pg_temp.patch('public.floor_cycle_start(jsonb, timestamptz)', 'MOLY_NO_DIAMETER', $q$fresh boolean; mids uuid[]; moid uuid; i int; hs int; signer people;$q$, $q$fresh boolean; mids uuid[]; moid uuid; i int; hs int; signer people; topd numeric;$q$);
select pg_temp.patch('public.floor_cycle_start(jsonb, timestamptz)', 'MOLY_NO_DIAMETER', $q$    hs := nullif(p->>'holder_size', '')::numeric::int;
    if hs is not null and hs is distinct from b.holder_size and hs > coalesce(b.seed_size, 0) and hs <= 200 then update batches set holder_size = hs where id = b.id; end if;$q$, $q$    -- 0175: taken from the moly itself, also when the phone sends none
    select mt.diameter into topd from batch_molies bm join molies mo on mo.id = bm.moly_id left join moly_types mt on mt.id = mo.moly_type_id where bm.batch_id = b.id and mo.deleted_at is null order by bm.position desc limit 1;
    if coalesce(topd, 0) <= 0 then raise exception 'MOLY_NO_DIAMETER (the top moly has no Ø in mm: pick another moly, or an admin sets its Ø first)'; end if;
    hs := round(coalesce(nullif(nullif(p->>'holder_size', '')::numeric, 0), topd))::int;
    if hs is distinct from round(topd)::int then raise exception 'HOLDER_IS_NOT_THE_MOLY (the form says Ø % mm, the top moly is Ø % mm: pick the moly again)', hs, round(topd); end if;
    if hs <= coalesce(b.seed_size, 0) or hs > 200 then raise exception 'MOLY_WRONG_SIZE (Ø % mm does not fit pieces of % mm)', hs, coalesce(b.seed_size, 0); end if;
    update batches set holder_size = hs where id = b.id and holder_size is distinct from hs;$q$);

-- a batch whose saved holder Ø is missing or smaller than its own pieces (P1157: none, P1153: 5 mm) takes the Ø sent with the layout; a right one is never changed here
select pg_temp.patch('public.batch_layout_set(uuid, jsonb, text, boolean)', '/* 0175 */', $q$  hs := coalesce(b.holder_size, round(jnum(p, 'holder_size'))::int);$q$,
  $q$  hs := coalesce(case when b.holder_size > sz and b.holder_size <= 200 then b.holder_size end, round(jnum(p, 'holder_size'))::int);   /* 0175 */$q$);

-- ── 4. what a batch weighs now: also less what polish took off since the last cycle (owner 25-12-2026: this replaces "the ct for the next cycle is not
--       touched by polish" of 0159). The same rule is written out in floor_batch_json and floor_snapshot (no function call per batch there)
create or replace function public.batch_weight_now(p_batch uuid) returns numeric language plpgsql stable security definer set search_path = public as $$
declare lc cycles; w numeric;
begin
  w := (batch_continuation(p_batch)).total_weight;
  if w is not null then return w; end if;
  select * into lc from cycles where batch_id = p_batch and status = 'completed' and deleted_at is null order by cycle_no desc limit 1;
  if lc.id is not null and lc.output_chocolate_id is not null and lc.output_type = 'chocolate' then
    w := (select coalesce(current_weight, weight) from chocolates where id = lc.output_chocolate_id);
  end if;
  if w is null and lc.id is not null and lc.output_weight is not null then
    w := lc.output_weight - coalesce((select sum(loss_weight) from laser_jobs j where j.batch_id = p_batch and j.status in ('received', 'partly_received')
                                         and j.issued_at >= lc.end_at and j.deleted_at is null), 0)
         - coalesce((select sum(ps.weight_in - ps.weight) from polish_sends ps join polish_jobs pj on pj.id = ps.job_id where pj.batch_id = p_batch and pj.status = 'received' and pj.issued_at >= lc.end_at and pj.deleted_at is null and ps.deleted_at is null), 0);
  end if;
  if lc.id is null then   -- 0160
    w := (select nullif(greatest(b.total_weight - coalesce((select sum(start_weight) from batch_cells where batch_id = b.id and held_at_cycle is not null), 0), 0), 0)
            from batches b where b.id = p_batch);
  end if;
  return coalesce(w, (select sum(start_weight) from batch_cells where batch_id = p_batch and held_at_cycle is null));
end $$;
select pg_temp.patch('public.floor_batch_json(uuid)', 'polish_sends', $q$and lj.issued_at >= lc.end_at and lj.deleted_at is null), 0) end$q$,
  $q$and lj.issued_at >= lc.end_at and lj.deleted_at is null), 0) - coalesce((select sum(ps.weight_in - ps.weight) from polish_sends ps join polish_jobs pj on pj.id = ps.job_id where pj.batch_id = b.id and pj.status = 'received' and pj.issued_at >= lc.end_at and pj.deleted_at is null and ps.deleted_at is null), 0) end$q$);
select pg_temp.patch('public.floor_snapshot()', 'polish_sends', $q$and lj.issued_at >= lc.end_at and lj.deleted_at is null), 0) end$q$,
  $q$and lj.issued_at >= lc.end_at and lj.deleted_at is null), 0) - coalesce((select sum(ps.weight_in - ps.weight) from polish_sends ps join polish_jobs pj on pj.id = ps.job_id where pj.batch_id = c.batch_id and pj.status = 'received' and pj.issued_at >= lc.end_at and pj.deleted_at is null and ps.deleted_at is null), 0) end$q$);

-- the ct that went IN to a polish job stays what it was: batch_weight_now is now less this job's own loss, so that is put back (else a finished pass showed a loss of 0)
select pg_temp.patch('public.polish_weight_in(uuid)', '/* 0175 */', $q$then w := batch_weight_now(j.batch_id);
    else$q$, $q$then w := batch_weight_now(j.batch_id);   /* 0175 */
      if (batch_continuation(j.batch_id)).id is null and j.status = 'received' and exists (select 1 from cycles c where c.id = (select x.id from cycles x where x.batch_id = j.batch_id and x.status = 'completed' and x.deleted_at is null order by x.cycle_no desc limit 1)
           and c.output_weight is not null and not (c.output_chocolate_id is not null and c.output_type = 'chocolate')) then
        w := w + coalesce((select sum(ps.weight_in - ps.weight) from polish_sends ps join polish_jobs pj on pj.id = ps.job_id where pj.batch_id = j.batch_id and pj.status = 'received' and pj.issued_at >= j.issued_at and pj.deleted_at is null and ps.deleted_at is null
          and pj.issued_at >= (select max(end_at) from cycles where batch_id = j.batch_id and status = 'completed' and deleted_at is null)), 0); end if;
    else$q$);

-- ── 5. Batch page: a piece's height is the newest one (polish, laser, facing), not only the last Result
select pg_temp.patch('public.batch_detail(uuid)', 'nowh', $q$declare b batches;$q$, $q$declare b batches; nowh jsonb := batch_now_heights(p_batch_id);$q$);
select pg_temp.patch('public.batch_detail(uuid)', 'nowh->>', $q$'height', coalesce((select h.final_height$q$, $q$'height', coalesce(case when bc.held_at_cycle is null then (nowh->>bc.cell_no::text)::numeric end, (select h.final_height$q$);
select pg_temp.patch('public.batch_detail(uuid)', 'weight_now', $q$'batch_id', b.id, 'batch_no', b.batch_no,$q$, $q$'batch_id', b.id, 'batch_no', b.batch_no, 'weight_now', batch_weight_now(b.id),$q$);

-- ── 6. Seed Remove: how high the seed must be afterwards, in µm (500 = 0.50 mm)
alter table public.cycles add column if not exists sr_target_um int;
alter table public.laser_jobs add column if not exists sr_target_um int;
create or replace function public.sr_um(p jsonb) returns int language plpgsql immutable set search_path = public as $$
declare v numeric := jnum(p, 'sr_target_um');
begin
  if v is null then return null; end if;
  if v not between 50 and 5000 then raise exception 'SR_TARGET (the seed height after Seed Remove is between 50 and 5000 µm)'; end if;
  return round(v)::int;
end $$;
revoke all on function public.sr_um(jsonb) from public, anon, authenticated;

-- the lot of this cycle went to the laser: its chocolate, or its separate pieces after it ended. A cancelled or recalled issue is no issue
create or replace function public.cycle_lasered(p_cycle uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from cycles c join laser_jobs j on j.deleted_at is null and j.status <> 'cancelled' join laser_job_inputs i on i.job_id = j.id and i.status <> 'cancelled'
     where c.id = p_cycle and (i.piece_id = c.output_chocolate_id or (c.output_type = 'pieces' and j.batch_id = c.batch_id and j.issued_at >= c.end_at))) $$;
revoke all on function public.cycle_lasered(uuid) from public, anon, authenticated;

create or replace function public.cycle_laser_plan(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare c cycles := sop_cycle(p); v_role text; v_by uuid; v_p text[]; v_um int;
begin
  if c.id is null or c.deleted_at is not null then raise exception 'CYCLE_NOT_FOUND'; end if;
  if c.site_id not in (select visible_site_ids()) then raise exception 'CYCLE_NOT_FOUND'; end if;
  v_by := coalesce((select pe.id from people pe where pe.id = nullif(p->>'signed_by', '')::uuid and pe.active), current_person_id());
  select case when is_owner then 'owner' else role::text end into v_role from people where id = v_by;
  if coalesce(v_role, '') not in ('operator', 'supervisor', 'admin') then raise exception 'LASER_PLAN_ROLE (an operator, shift incharge or admin sets the laser plan)'; end if;
  if cycle_lasered(c.id) then raise exception 'LASER_ALREADY_ISSUED (change the processes in Laser → Issue)'; end if;   -- 0175
  v_p := array(select distinct x from jsonb_array_elements_text(coalesce(p->'processes', '[]'::jsonb)) x
               where x in ('Separate', 'Side DLC', 'Same Ht Facing', 'Seed Remove') order by x);
  v_um := case when 'Seed Remove' = any(v_p) then case when p ? 'sr_target_um' then sr_um(p) else c.sr_target_um end end;
  update cycles set laser_plan = v_p, laser_remark = nullif(trim(p->>'remark'), ''), sr_target_um = v_um, laser_plan_at = p_at, laser_plan_by = v_by where id = c.id;
  return jsonb_strip_nulls(jsonb_build_object('cycle_id', c.id, 'processes', to_jsonb(v_p), 'sr_target_um', v_um));
end $$;

-- the packet label of a cycle's result (or of a batch's last one): the height it ENDED with, what the lot weighs now, its own number, the plan, the seed
create or replace function public.packet_slip(p_cycle uuid default null, p_batch uuid default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare c cycles; b batches; ch chocolates; one boolean; newest boolean;
begin
  if current_person_id() is null then raise exception 'NOT_ALLOWED: sign in first'; end if;
  if p_cycle is not null then select * into c from cycles where id = p_cycle and deleted_at is null;
  else select * into c from cycles where batch_id = p_batch and deleted_at is null and status = 'completed' order by cycle_no desc limit 1; end if;
  if c.id is null or c.site_id not in (select visible_site_ids()) then return null; end if;
  select * into b from batches where id = c.batch_id; select * into ch from chocolates where id = c.output_chocolate_id;
  one := ch.id is not null and coalesce(c.output_type, 'chocolate') = 'chocolate';
  newest := not exists (select 1 from cycles x where x.batch_id = c.batch_id and x.deleted_at is null and x.status = 'completed' and x.cycle_no > c.cycle_no);
  return jsonb_build_object('cycle_id', c.id, 'cycle', c.cycle_no, 'kind', case when one then 'chocolate' else 'packet' end, 'no', case when one then ch.chocolate_no else b.batch_no end,
    'machine', (select code from machines where id = c.machine_id), 'first_machine', (select code from machines where id = b.ident_machine_id), 'run', coalesce(b.ident_run, c.run_no, c.kodllin_job_no), 'trial', coalesce(b.is_trial, false),
    'sd', coalesce(c.shutdown_at, c.end_at), 'start', c.start_at, 'hours', c.run_hours, 'rate', c.avg_growth_rate,
    'height', coalesce(nullif(c.avg_growth, 0), (select round(avg(h.final_height), 3) from cycle_cell_heights h where h.cycle_id = c.id and h.final_height > 0)),
    'pcs', case when one then coalesce(ch.total_pieces, b.total_pieces) when newest then coalesce(nullif((select count(*) from batch_cells x where x.batch_id = b.id and x.deleted_at is null and x.held_at_cycle is null), 0), b.total_pieces) else b.total_pieces end,
    'ct', case when one then coalesce(nullif(ch.current_weight, 0), ch.weight, c.output_weight) when newest then coalesce(batch_weight_now(b.id), c.output_weight) else c.output_weight end,
    'plan', to_jsonb(coalesce(c.laser_plan, '{}')), 'remark', c.laser_remark, 'sr_target_um', c.sr_target_um, 'issued', cycle_lasered(c.id), 'seed', seed_start_batch(c.batch_id));
end $$;
revoke all on function public.packet_slip(uuid, uuid) from public, anon; grant execute on function public.packet_slip(uuid, uuid) to authenticated;

-- the issue carries it: typed on the form, else as planned on the packet label
select pg_temp.patch('public.laser_issue(jsonb, timestamptz)', 'sr_target_um', $q$  if cardinality(fin) > 0 then
    update laser_job_inputs set was_finished$q$, $q$  if not replay then   -- 0175
    update laser_jobs j set sr_target_um = case when p ? 'sr_target_um' then sr_um(p) else (select max(c.sr_target_um) from cycles c where c.output_chocolate_id in (select i.piece_id from laser_job_inputs i where i.job_id = j.id)) end
     where j.id = (p->>'job_id')::uuid and 'Seed Remove' = any(j.processes);
  end if;
  if cardinality(fin) > 0 then
    update laser_job_inputs set was_finished$q$);
select pg_temp.patch('public.laser_snapshot_core()', 'sr_target_um', $q$'outside', j.issued_to_party is not null, 'challan_no', j.challan_no,$q$, $q$'outside', j.issued_to_party is not null, 'challan_no', j.challan_no, 'notes', j.notes, 'sr_target_um', j.sr_target_um, 'by', (select name from people where id = j.issued_by),$q$);
-- the remark and the target stand on the card before it is accepted
select pg_temp.patch('public.my_handovers(uuid)', 'sr_target_um', $q$'mine', coalesce(handover_for_me(h, me), false), 'to_me', h.to_person = me,$q$, $q$'mine', coalesce(handover_for_me(h, me), false), 'to_me', h.to_person = me,
        'note', case h.kind when 'laser' then (select notes from laser_jobs where id = h.id) when 'polish' then (select notes from polish_jobs where id = h.id) end,
        'sr_target_um', case when h.kind = 'laser' then (select sr_target_um from laser_jobs where id = h.id) end,$q$);

-- ── 7. an Admin corrects an open laser / polish job in place: processes, target height, side, remark. No cancel, no second issue
create or replace function public.job_edit(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid := coalesce(nullif(p->>'override_id', '')::uuid, gen_random_uuid()); jid uuid := nullif(p->>'job_id', '')::uuid; s jsonb := coalesce(p->'set', '{}'::jsonb); why text := nullif(trim(coalesce(p->>'reason', '')), '');
  l laser_jobs; o polish_jobs; was jsonb; nw jsonb; pr text[]; um int; sd text;
begin
  if exists (select 1 from admin_overrides where id = v_id) then return jsonb_build_object('override_id', v_id, 'already', true); end if;
  if not is_plain_admin() or signer_of(p) is distinct from current_person_id() then raise exception 'ADMIN_ONLY (an Admin, not the owner, makes corrections, with their own PIN)'; end if;
  if why is null then raise exception 'REASON_REQUIRED (one line: why)'; end if;
  if p->>'dept' = 'laser' then
    select * into l from laser_jobs where id = jid and deleted_at is null and site_id = any(array(select visible_site_ids())) for update;
    if l.id is null then raise exception 'UNKNOWN_JOB'; end if;
    if l.status not in ('issued', 'partly_received') then raise exception 'JOB_CLOSED (% is %: only an open job can be corrected)', l.job_no, replace(l.status, '_', ' '); end if;
    pr := case when s ? 'processes' then array(select distinct x from jsonb_array_elements_text(s->'processes') x where x in ('Separate', 'Side DLC', 'Same Ht Facing', 'Seed Remove', 'Slice') order by x) else l.processes end;
    if s ? 'processes' and cardinality(pr) = 0 then raise exception 'PROCESS_REQUIRED (tick at least one process)'; end if;
    -- the same processes in another order are no change
    if (select array_agg(x order by x) from unnest(pr) x) is not distinct from (select array_agg(x order by x) from unnest(l.processes) x) then pr := l.processes; end if;
    um := case when 'Seed Remove' = any(pr) then case when s ? 'sr_target_um' then sr_um(s) else l.sr_target_um end end;
    was := jsonb_build_object('processes', to_jsonb(l.processes), 'sr_target_um', l.sr_target_um, 'notes', l.notes);
    nw := jsonb_build_object('processes', to_jsonb(pr), 'sr_target_um', um, 'notes', case when s ? 'notes' then nullif(trim(s->>'notes'), '') else l.notes end);
    if nw = was then raise exception 'FIX_NOTHING (nothing is changed yet)'; end if;
    update laser_jobs set processes = pr, sr_target_um = um, notes = nw->>'notes' where id = l.id;
  elsif p->>'dept' = 'polish' then
    select * into o from polish_jobs where id = jid and deleted_at is null and site_id = any(array(select visible_site_ids())) for update;
    if o.id is null then raise exception 'UNKNOWN_JOB'; end if;
    if o.status <> 'issued' then raise exception 'JOB_CLOSED (% is %: only an open job can be corrected)', o.job_no, replace(o.status, '_', ' '); end if;
    sd := coalesce(nullif(s->>'side', ''), o.side); if sd is not null and sd not in ('growth', 'seed', 'both') then raise exception 'POLISH_SIDE (growth, seed or both)'; end if;
    was := jsonb_build_object('side', o.side, 'notes', o.notes); nw := jsonb_build_object('side', sd, 'notes', case when s ? 'notes' then nullif(trim(s->>'notes'), '') else o.notes end);
    if nw = was then raise exception 'FIX_NOTHING (nothing is changed yet)'; end if;
    update polish_jobs set side = sd, sides = case when sd is null then sides when sd = 'both' then 2 else 1 end, notes = nw->>'notes' where id = o.id;
    if sd is distinct from o.side then update polish_job_pieces set side = sd, sides = case when sd = 'both' then 2 else 1 end where job_id = o.id; end if;
  else raise exception 'UNKNOWN_JOB'; end if;
  -- only what changed is logged; kept under the laser / polish entry kinds with the field "job_details"
  perform admin_log(v_id, case when l.id is not null then 'laser_entry' else 'polish_entry' end, coalesce(l.site_id, o.site_id), why, p_at,
    (select jsonb_object_agg(e.key, e.value) from jsonb_each(was) e where e.value is distinct from nw->e.key), (select jsonb_object_agg(e.key, e.value) from jsonb_each(nw) e where e.value is distinct from was->e.key),
    case when l.id is not null then 'laser' else 'polish' end, jid, coalesce(l.job_no, o.job_no), p_field => 'job_details');
  return jsonb_build_object('override_id', v_id, 'job_id', jid, 'job_no', coalesce(l.job_no, o.job_no));
end $$;
revoke all on function public.job_edit(jsonb, timestamptz) from public, anon, authenticated;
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
    when 'admin.fix' then '*'   -- 0172: a plain admin, checked in the action
    when 'result.edit' then 'admin.manage' when 'final.approve' then '*' when 'final.keep' then '*' end $function$;
select pg_temp.patch('public.sync_apply(text, jsonb, timestamptz)', 'job.edit', $q$  if p_kind = 'admin.fix' then return admin_fix(p, p_at); end if;$q$, $q$  if p_kind = 'admin.fix' then return admin_fix(p, p_at); end if;
  if p_kind = 'job.edit' then return job_edit(p, p_at); end if;   -- 0175: a plain admin, checked in the action$q$);

-- ── 8. the open laser / polish job that holds a chocolate, block, seed, packet or batch: what a scan shows
create or replace function public.open_job(p_type text, p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ids uuid[]; l laser_jobs; o polish_jobs; sites uuid[] := array(select visible_site_ids());
begin
  if current_person_id() is null then raise exception 'NOT_ALLOWED: sign in first'; end if;
  ids := case when p_type = 'packet' then array(select k.id from blocks k where k.deleted_at is null and (k.box_id = p_id or k.last_box_id = p_id)) else array[p_id] end;
  select j.* into l from laser_jobs j where j.status in ('issued', 'partly_received') and j.deleted_at is null and j.site_id = any(sites)
     and (j.batch_id = p_id or exists (select 1 from laser_job_inputs i where i.job_id = j.id and i.status = 'pending' and i.piece_id = any(ids))) order by j.issued_at desc limit 1;
  if l.id is not null then
    return jsonb_strip_nulls(jsonb_build_object('dept', 'laser', 'id', l.id, 'job_no', l.job_no, 'issued_at', l.issued_at, 'by', (select name from people where id = l.issued_by), 'processes', to_jsonb(l.processes),
      'sr_target_um', l.sr_target_um, 'notes', l.notes, 'outside', nullif(l.issued_to_party is not null, false), 'to', coalesce((select name from people where id = l.issued_to_person), (select name from parties where id = l.issued_to_party)),
      'machines', laser_job_machines_json(l.id), 'pcs', (select count(*) from laser_job_inputs i where i.job_id = l.id and i.status = 'pending'), 'ct', l.input_weight,
      'accepted', (select jsonb_build_object('by', (select name from people where id = h.done_by), 'at', h.done_at) from handovers h where h.id = l.id and h.status = 'accepted' and h.deleted_at is null)));
  end if;
  select j.* into o from polish_jobs j where j.status = 'issued' and j.deleted_at is null and j.site_id = any(sites)
     and (j.batch_id = p_id or exists (select 1 from polish_job_pieces pp where pp.job_id = j.id and pp.piece_id = any(ids))) order by j.issued_at desc limit 1;
  if o.id is null then return null; end if;
  return jsonb_strip_nulls(jsonb_build_object('dept', 'polish', 'id', o.id, 'job_no', o.job_no, 'issued_at', o.issued_at, 'by', (select name from people where id = o.issued_by), 'side', coalesce(o.side, case when o.sides = 2 then 'both' else 'growth' end),
    'notes', o.notes, 'to', (select name from people where id = o.issued_to), 'machines', (select jsonb_build_array(jsonb_build_object('code', g.code, 'name', g.name)) from polish_ghantis g where g.id = o.ghanti_id),
    'pcs', (select count(*) from polish_job_pieces pp where pp.job_id = o.id), 'ct', polish_weight_in(o.id),
    'accepted', (select jsonb_build_object('by', (select name from people where id = h.done_by), 'at', h.done_at) from handovers h where h.id = o.id and h.status = 'accepted' and h.deleted_at is null)));
end $$;
revoke all on function public.open_job(text, uuid) from public, anon; grant execute on function public.open_job(text, uuid) to authenticated;

-- ── 9. the seed's own height = average starting height of cycle 1, through the linked Kodllin batches and the paper sheets. The first cycle this app knows is
--       often not cycle 1 of the piece (blocks of 4-6 mm put back in): that one is never shown as the seed. Null = "C1 not linked"
create or replace function public.seed_start_batch(p_batch uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare todo uuid[] := array[p_batch]; seen uuid[] := array[p_batch]; more uuid[]; bid uuid; c cycles; h numeric; mm numeric[] := '{}'; paper boolean := false; hs numeric; blk boolean;
begin
  if p_batch is null then return null; end if;
  -- every batch its pieces came through: the links an operator made, and the chocolates its blocks were cut from
  while cardinality(todo) > 0 and cardinality(seen) < 200 loop
    more := array(select l.from_batch_id from batch_history_links l where l.batch_id = any(todo) and l.deleted_at is null
            union select ch.batch_id from batch_cells bc join blocks k on k.id = bc.block_id join chocolates ch on ch.id = k.chocolate_id
                   where bc.batch_id = any(todo) and bc.deleted_at is null and bc.added_at_cycle <= 1 and ch.batch_id is not null);
    todo := array(select x from unnest(more) x where x <> all(seen)); seen := seen || todo;
  end loop;
  foreach bid in array seen loop
    h := (select s.h_in from sheet_cycles s where s.batch_id = bid and s.cycle_no = 1 and s.deleted_at is null and s.h_in > 0 limit 1);   -- the paper sheet of cycle 1
    if h is not null then paper := true;
    elsif not exists (select 1 from batch_history_links l where l.batch_id = bid and l.deleted_at is null) then
      select * into c from cycles x where x.batch_id = bid and x.cycle_no = 1 and x.deleted_at is null and x.status <> 'cancelled' limit 1;
      if c.id is not null then
        select avg(coalesce(ch.start_height, bc.start_height)) filter (where bc.piece_type = 'seed' and coalesce(ch.start_height, bc.start_height) > 0), coalesce(bool_or(bc.piece_type = 'block'), false) into hs, blk
          from batch_cells bc left join cycle_cell_heights ch on ch.cycle_id = c.id and ch.cell_id = bc.id where bc.batch_id = bid and bc.deleted_at is null and bc.added_at_cycle <= 1;
        h := case when hs is not null and blk then hs when hs is not null then coalesce(nullif(c.avg_batch_height, 0), hs)
                  when c.avg_batch_height > 0 and c.avg_batch_height <= 1.5 then c.avg_batch_height end;   -- blocks only, but still as thin as a seed
        if h > 2 then h := null; end if;   -- 2-4.5 mm put in as "seeds" were grown before: no seed height
      end if;
    end if;
    if h > 0 then mm := mm || h; end if;
  end loop;
  if cardinality(mm) = 0 then return null; end if;
  h := (select avg(x) from unnest(mm) x);
  return jsonb_strip_nulls(jsonb_build_object('mm', round(h, 3), 'um', round(h * 1000)::int, 'batches', nullif(cardinality(mm), 1), 'sheet', nullif(paper, false)));
end $$;
revoke all on function public.seed_start_batch(uuid) from public, anon, authenticated;
-- by chocolate, block or batch id: {id: {mm, um}}; an id with no linked cycle 1 is not in the answer
create or replace function public.seed_starts(p_ids uuid[]) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ids uuid[] := p_ids[1:300]; sites uuid[] := array(select visible_site_ids());
begin
  if not (can('machines.view') or can('stock.view') or can('laser.receive') or can('polish.work') or can('reports.view')) then raise exception 'NOT_ALLOWED'; end if;
  return coalesce((with b as (
      select c.id, coalesce(c.batch_id, y.batch_id) bid from chocolates c left join cycles y on y.id = c.origin_cycle_id where c.id = any(ids) and c.site_id = any(sites)
      union all select h.id, h.batch_id from pe_block_home(array(select k.id from blocks k where k.id = any(ids) and k.site_id = any(sites))) h
      union all select x.id, x.id from batches x where x.id = any(ids) and x.site_id = any(sites)),
    s as materialized (select z.bid, seed_start_batch(z.bid) j from (select distinct bid from b where bid is not null) z)
    select jsonb_object_agg(b.id, s.j) from b join s on s.bid = b.bid where s.j is not null), '{}'::jsonb);
end $$;
revoke all on function public.seed_starts(uuid[]) from public, anon; grant execute on function public.seed_starts(uuid[]) to authenticated;

-- ── 10. helpers and boards nobody needs before signing in: not callable without a login any more
do $$ declare f record; begin
  for f in select p.oid::regprocedure fn from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('batch_weight_now', 'box_misfit', 'chocolate_is_final', 'chocolate_laser_pending', 'handover_wait_text', 'number_taken',
      'challan_lookup', 'cylinder_board', 'kodllin_transfer_history', 'machine_parts_list', 'maintenance_board', 'my_handovers', 'owner_insights', 'part_history', 'process_challan') loop
    execute format('grant execute on function %s to authenticated', f.fn);
    execute format('revoke execute on function %s from public, anon', f.fn);
    if exists (select 1 from pg_roles where rolname = 'anonymous') then execute format('revoke execute on function %s from anonymous', f.fn); end if;
  end loop;
end $$;
