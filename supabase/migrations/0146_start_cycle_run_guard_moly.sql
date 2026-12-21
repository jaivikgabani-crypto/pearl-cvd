-- Start Cycle fixes (owner 21-12-2026)
-- 1. Run counter = max(run no. used this month on that machine) instead of a count of cycles. Deleted / cancelled batches never count
--    (deleted P1073 PE19 DEC01-26 pushed PE19 to DEC03-26), runs carried in from another machine ("PE14/NOV01-26" on PE17) never count,
--    and batches made but not started yet do count. floor_snapshot 'runs_this_month' and next_run_seq() use the same rule:
--    suggestRunNo() / next_run_seq give max + 1.
-- 2. Duplicate guard: a new batch (batch.load) or a cycle 1 (cycle.start) cannot take a machine + run name that another live batch has
--    (two PE17 OCT01-26). Cycle 2+ of the same batch is never checked: the batch keeps its own run name for life.
-- 3. cycle.start takes moly_ids / moly_stacking_text / holder_size (Moly details confirmed at Start cycle): saved on the batch so the
--    batch record and the start label show the molies loaded. Holder Ø changes only when every cell still fits the new holder circle.
-- 4. cycle.start payload signed_by (the PIN signer on a shared phone) = cycles.started_by.
-- 5. floor_batch_json molies carry the moly id (Start cycle pre-fills the moly picker with the batch's own molies).
-- No historical batch is changed.

-- ── 1. run counter
create or replace function public.run_seq_of(p_run text, p_code text, p_at timestamptz default now()) returns int
language sql stable set search_path = public as $$
  -- the run no. of a run name for machine p_code in p_at's month (IST), else null; a run named after another machine is not this one's
  select case
    when nullif(trim(coalesce(p_run, '')), '') is null then null
    when position('/' in p_run) > 0 and upper(trim(split_part(p_run, '/', 1))) <> upper(coalesce(p_code, '')) then null
    else (regexp_match(upper(trim(regexp_replace(p_run, '^.*/', ''))),
            '^' || upper(to_char(p_at at time zone 'Asia/Kolkata', 'MON')) || '\s*-?\s*(\d{1,2})\s*[-/ ]\s*(20)?'
            || to_char(p_at at time zone 'Asia/Kolkata', 'YY') || '$'))[1]::int end
$$;

create or replace function public.run_seq_max(p_machine uuid, p_at timestamptz default now()) returns int
language sql stable security definer set search_path = public as $$
  with mc as (select code from machines where id = p_machine)
  select coalesce(max(s), 0) from (
    -- batches named on this machine, waiting or started (not deleted / cancelled)
    select run_seq_of(b.ident_run, (select code from mc), p_at) s from batches b
     where b.ident_machine_id = p_machine and b.deleted_at is null and coalesce(b.status, '') <> 'cancelled'
    union all
    -- cycles run here of this machine's own batches (a batch from another machine continuing here keeps its own name)
    select run_seq_of(c.run_no, (select code from mc), p_at) from cycles c join batches b on b.id = c.batch_id
     where c.machine_id = p_machine and c.deleted_at is null and b.deleted_at is null and coalesce(b.status, '') <> 'cancelled'
       and (b.ident_machine_id is null or b.ident_machine_id = p_machine)
  ) x
$$;
revoke all on function public.run_seq_max(uuid, timestamptz) from public, anon;
grant execute on function public.run_seq_max(uuid, timestamptz) to authenticated;

create or replace function public.next_run_seq(p_machine uuid, p_at timestamptz default now()) returns text
language sql stable security definer set search_path = public as $$
  select upper(to_char(p_at at time zone 'Asia/Kolkata', 'MON')) || lpad((run_seq_max(p_machine, p_at) + 1)::text, 2, '0') || '-'
         || to_char(p_at at time zone 'Asia/Kolkata', 'YY')
$$;

do $$
declare d text := pg_get_functiondef('public.floor_snapshot()'::regprocedure); a int; z int; n text;
begin
  if position('''runs_this_month'', run_seq_max(m.id)' in d) > 0 then return; end if;   -- already done
  a := position('''runs_this_month'', (select count(*) from cycles c where c.machine_id = m.id' in d);
  z := position('''last_reading''' in d);
  if a = 0 or z <= a then raise exception 'floor_snapshot runs_this_month: pattern not found'; end if;
  n := substr(d, 1, a - 1) || '''runs_this_month'', run_seq_max(m.id),' || E'\n        ' || substr(d, z);
  execute n;
end $$;

-- ── 2. duplicate machine + run guard
create or replace function public.run_name_taken(p_run text, p_machine uuid, p_site uuid, p_batch uuid) returns batches
language sql stable security definer set search_path = public as $$
  -- another live batch with the same machine + run name (spaces / dashes ignored), else null
  select b.* from run_ident(p_run, p_machine, p_site) ri, batches b
   where b.id <> coalesce(p_batch, '00000000-0000-0000-0000-000000000000'::uuid) and b.deleted_at is null and coalesce(b.status, '') <> 'cancelled'
     and b.site_id = p_site and b.ident_run is not null
     and regexp_replace(upper(regexp_replace(b.ident_run, '^.*/', '')), '[^A-Z0-9]', '', 'g') = regexp_replace(ri.run, '[^A-Z0-9]', '', 'g')
     and (select r2.machine_id from run_ident(b.ident_run, b.ident_machine_id, b.site_id) r2) = ri.machine_id
   order by b.created_at limit 1
$$;
revoke all on function public.run_name_taken(text, uuid, uuid, uuid) from public, anon;

create or replace function public.floor_batch_load(p jsonb, p_at timestamp with time zone)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare r jsonb; bid uuid;
        mid uuid := coalesce(nullif(p->>'machine_id', '')::uuid, nullif(p->>'ident_machine_id', '')::uuid);
        run text := upper(trim(coalesce(p->>'ident_run', ''))); dup batches; v_site uuid;
begin
  -- 0146: a new batch cannot take another live batch's machine + run name (a retry of the same batch is not new)
  if run <> '' and mid is not null and not exists (select 1 from batches where id = nullif(p->>'batch_id', '')::uuid) then
    select site_id into v_site from machines where id = mid;
    dup := run_name_taken(run, mid, v_site, nullif(p->>'batch_id', '')::uuid);
    if dup.id is not null then
      raise exception 'RUN_NAME_TAKEN (% % is already batch %: open it to continue)', (select code from machines where id = dup.ident_machine_id), dup.ident_run, coalesce(dup.batch_no, dup.id::text);
    end if;
  end if;
  r := floor_batch_load_main(p, p_at); bid := (r->>'batch_id')::uuid;
  perform floor_add_photos(p->'photos', (select site_id from batches where id = bid), 'batch', bid, 'plotting');
  if run <> '' and mid is not null then
    update batches b set ident_machine_id = mid, ident_run = run
     where b.id = bid and b.ident_run is null and exists (select 1 from machines m where m.id = mid and m.site_id = b.site_id and m.deleted_at is null);
  end if;
  return r;
end $function$;

-- ── 2 + 3. cycle.start: run guard on cycle 1, molies / stacking / holder Ø confirmed at the start
create or replace function public.floor_cycle_start(p jsonb, p_at timestamp with time zone)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare bid uuid; cid text := coalesce(p->>'cycle_id', ''); ph jsonb; r jsonb; c cycles; b batches; dup batches; mc text;
        fresh boolean; mids uuid[]; moid uuid; i int; hs int; ok boolean; signer people;
begin
  bid := coalesce(nullif(p->>'batch_id', '')::uuid, (select batch_id from machine_state where machine_id = nullif(p->>'machine_id', '')::uuid));
  fresh := not exists (select 1 from cycles where id = nullif(cid, '')::uuid);   -- a retry of a saved start changes nothing
  select * into b from batches where id = bid;
  if fresh and b.id is not null then
    -- 0146: cycle 1 cannot take another live batch's machine + run name; cycle 2+ of the same batch is never checked
    if not exists (select 1 from cycles x where x.batch_id = b.id and x.deleted_at is null) and nullif(trim(coalesce(p->>'run_no', '')), '') is not null then
      dup := run_name_taken(p->>'run_no', nullif(p->>'machine_id', '')::uuid, b.site_id, b.id);
      if dup.id is not null then
        select code into mc from machines where id = dup.ident_machine_id;
        raise exception 'RUN_NAME_TAKEN (% % is already batch %: open it to continue)', mc, dup.ident_run, coalesce(dup.batch_no, dup.id::text);
      end if;
    end if;
    -- 0146: molies confirmed at Start cycle (bottom → top, the last one is the top moly)
    if p ? 'moly_ids' and jsonb_typeof(p->'moly_ids') = 'array' then
      mids := array(select (value #>> '{}')::uuid from jsonb_array_elements(p->'moly_ids') with ordinality e(value, k) order by k);
      if mids is distinct from array(select moly_id from batch_molies where batch_id = b.id order by position) then
        foreach moid in array mids loop
          if not exists (select 1 from molies where id = moid and site_id = b.site_id and deleted_at is null
                           and (status = 'available' or exists (select 1 from batch_molies where batch_id = b.id and moly_id = moid))) then
            raise exception 'MOLY_NOT_AVAILABLE (%)', coalesce((select moly_no from molies where id = moid), moid::text);
          end if;
        end loop;
        update molies set status = 'available'
         where id in (select moly_id from batch_molies where batch_id = b.id) and id <> all(mids) and status = 'in_use'
           and not exists (select 1 from batch_molies x join batches y on y.id = x.batch_id
                            where x.moly_id = molies.id and x.batch_id <> b.id and y.deleted_at is null and y.status in ('loaded', 'growing'));
        delete from batch_molies where batch_id = b.id;
        i := 0;
        foreach moid in array mids loop
          i := i + 1; insert into batch_molies(batch_id, moly_id, position) values (b.id, moid, i);
        end loop;
        update molies set status = 'in_use' where id = any(mids);
        update batches set no_of_moly = coalesce(array_length(mids, 1), 0) where id = b.id;
      end if;
    end if;
    if nullif(trim(coalesce(p->>'moly_stacking_text', '')), '') is not null then
      update batches set moly_stacking_text = trim(p->>'moly_stacking_text') where id = b.id;
    end if;
    -- holder Ø = the top moly's Ø: kept only if every cell of the batch still sits inside the new holder circle (same rule as batch.load)
    hs := nullif(p->>'holder_size', '')::numeric::int;
    if hs is not null and hs <> b.holder_size and b.seed_size >= 1 and hs > b.seed_size and hs <= 200 then
      select bool_and(bc.row between 1 and hs / b.seed_size and bc.col between 1 and hs / b.seed_size
                      and sqrt(power((bc.col - 0.5) * b.seed_size - hs / 2.0, 2) + power((bc.row - 0.5) * b.seed_size - hs / 2.0, 2)) <= hs / 2.0)
        into ok from batch_cells bc where bc.batch_id = b.id;
      if coalesce(ok, false) then update batches set holder_size = hs where id = b.id; end if;
    end if;
  end if;
  if jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) = 0 then
    if bid is not null and not exists (select 1 from cycles where batch_id = bid) then
      -- the batch's plotting photo, as the photo of its first cycle (same file, its own row; id fixed per cycle so a retry adds nothing)
      select coalesce(jsonb_agg(jsonb_build_object('id', md5(cid || ph2.id::text)::uuid, 'path', ph2.storage_path, 'kind', 'plotting', 'taken_at', ph2.taken_at)), '[]'::jsonb) into ph
        from photos ph2 where ph2.entity_type = 'batch' and ph2.entity_id = bid and ph2.kind = 'plotting' and ph2.deleted_at is null;
      if jsonb_array_length(ph) > 0 then p := p || jsonb_build_object('photos', ph); end if;
    end if;
  end if;
  r := floor_cycle_start_main(p, p_at);
  select * into c from cycles where id = nullif(cid, '')::uuid;
  -- 0146: the operator who signed with their PIN on a shared phone is the starter (never the read-only owner)
  if fresh and c.id is not null then
    select * into signer from people pe where pe.id = nullif(p->>'signed_by', '')::uuid and pe.active and pe.deleted_at is null
       and coalesce(pe.is_owner, false) = false and pe.role <> 'owner';
    if signer.id is not null then update cycles set started_by = signer.id, started_by_name = signer.name where id = c.id; end if;
  end if;
  if c.id is not null and c.batch_id is not null
     and not exists (select 1 from cycles x where x.batch_id = c.batch_id and x.deleted_at is null and x.id <> c.id and x.cycle_no < c.cycle_no) then
    select * into b from batches where id = c.batch_id;
    if b.ident_run is null and nullif(trim(c.run_no), '') is not null then
      update batches set (ident_machine_id, ident_run) = (select ri.machine_id, ri.run from run_ident(c.run_no, c.machine_id, b.site_id) ri) where id = b.id;
    elsif b.ident_run is not null and nullif(trim(c.run_no), '') is null then
      update cycles set run_no = case when b.ident_machine_id = c.machine_id then b.ident_run
                                      else (select code from machines where id = b.ident_machine_id) || '/' || b.ident_run end where id = c.id;
    end if;
  end if;
  return r;
end $function$;

-- ── 5. batch molies carry their id
do $$
declare d text := pg_get_functiondef('public.floor_batch_json(uuid)'::regprocedure); n text;
begin
  if position('jsonb_build_object(''id'', mo.id, ''position'', bm.position' in d) > 0 then return; end if;
  n := replace(d, 'jsonb_build_object(''position'', bm.position, ''moly_no'', mo.moly_no', 'jsonb_build_object(''id'', mo.id, ''position'', bm.position, ''moly_no'', mo.moly_no');
  if n = d then raise exception 'floor_batch_json molies: pattern not found'; end if;
  execute n;
end $$;
