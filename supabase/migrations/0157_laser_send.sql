-- 0157 (23-12-2026): the laser enters its own work and sends it out; the receiver confirms with a PIN. Owner's answers of 23-12-2026.
--  1. laser.send   : ONE save by the laser: the work (ct, height before and after), one group photo, and where it goes: Polish or the Lab Office
--                    Vault. An admin can do it for the laser with a reason (logged); lots of an outside party are still taken in by the lab.
--  2. laser.resend : a lot that was turned back is corrected (ct, heights, photo) and sent again, to either place.
--  3. returns      : always to the Lab Office admin, listing the pieces that really came out; the batch cannot grow again before they are accepted.
--                    A lot polish turns down goes back to the laser instead of to nobody.
--  4. unfaced      : never from the laser to polish (admin override with a reason only).
--  5. weights      : a separated chocolate needs ONE total, per piece is optional; a batch made of pieces weighed together carries their weight.
--  6. laser.issue  : no longer a right of the laser role (Admin and Shift Incharge issue). BOX-1 "Hold for laser" takes new chocolates by itself.
-- Old phones keep working: laser.receive_* and laser.output stay as they are until 0158. Safe to run twice.

-- ── 1. tables
alter table public.laser_job_outputs add column if not exists height_before numeric;
alter table public.laser_job_outputs add column if not exists send_id uuid;
alter table public.handovers add column if not exists send_id uuid;
create table if not exists public.laser_sends (
  id uuid primary key, job_id uuid not null references public.laser_jobs(id) on delete cascade, site_id uuid not null references public.sites(id),
  dest text not null check (dest in ('polish', 'lab')), at timestamptz not null, person_id uuid references public.people(id),
  weight_in numeric, weight numeric, photo_ids uuid[] not null check (cardinality(photo_ids) > 0), override_reason text);
select public.app_std_table('public.laser_sends');
create index if not exists laser_sends_job on public.laser_sends(job_id);
create index if not exists laser_job_outputs_send on public.laser_job_outputs(send_id) where send_id is not null;
drop trigger if exists trg_stamp on public.laser_sends;
create trigger trg_stamp before insert or update on public.laser_sends for each row execute function public.app_stamp();
drop trigger if exists trg_audit on public.laser_sends;
create trigger trg_audit after insert or update or delete on public.laser_sends for each row execute function public.app_audit();
alter table public.laser_sends enable row level security;   -- no policy: read and written only by the functions below
revoke all on public.laser_sends from public, anon, authenticated;
alter table public.admin_overrides drop constraint if exists admin_overrides_kind_check;
alter table public.admin_overrides add constraint admin_overrides_kind_check check (kind = any (array['start_at', 'shutdown_at', 'skip_step', 'backlog', 'polish_unfaced',
  'handover_receipt', 'result_edit', 'final_approval', 'laser_entry']));

-- ── 2. one text replaced in a live definition; stops if the text is not there
create or replace function public._m0157_patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if position(p_old in d) = 0 then raise exception '0157: % not patched (text not found: %)', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

-- the height before the laser, kept with every piece that comes out
select _m0157_patch('public.laser_receive_facing_core(jsonb, timestamptz)', 'height_before', $o$width, height, photo_id)
    values (jid, i.id, 'same_piece', i.piece_type, i.piece_id, i.piece_no, w, jnum(r,'length'), jnum(r,'width'), jnum(r,'height'),$o$, $n$width, height, height_before, photo_id)
    values (jid, i.id, 'same_piece', i.piece_type, i.piece_id, i.piece_no, w, jnum(r,'length'), jnum(r,'width'), jnum(r,'height'), jnum(r,'before'),$n$);
do $$
declare d text := pg_get_functiondef('public.laser_receive_pkt_block_core(jsonb, timestamptz)'::regprocedure); v text;
begin
  if position('height_before' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, 'width, height, photo_id)', ''))) / length('width, height, photo_id)') <> 4 then raise exception '0157: laser_receive_pkt_block_core not patched (4 inserts expected)'; end if;
  d := replace(d, 'width, height, photo_id)', 'width, height, height_before, photo_id)');
  foreach v in array array['m', 'o', 'x'] loop
    d := replace(d, format('jnum(%s,''height''), nullif(%s->>''photo_id''', v, v), format('jnum(%s,''height''), jnum(%s,''before''), nullif(%s->>''photo_id''', v, v, v)); end loop;
  execute d;
end $$;
-- does the mother seed still sit on each piece of the chocolate (the laser enters it when it comes off)
select _m0157_patch('public.laser_snapshot_core()', 'seed_on', $o$'width', bc.start_width) order by bc.cell_no)$o$,
  $n$'width', bc.start_width, 'seed_on', bc.seed_id is not null or coalesce(bk.seed_id is not null and not bk.seed_separated, false)) order by bc.cell_no)$n$);

CREATE OR REPLACE FUNCTION public.laser_receive_separate(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare jid uuid := (p->>'job_id')::uuid; i laser_job_inputs; ch chocolates; c cycles; bc batch_cells; r jsonb;
        tw numeric := jnum(p, 'total_weight'); newb jsonb := '[]'::jsonb; seedoff boolean := 'Seed Remove' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}')); allw boolean := true; sumw numeric := 0; n int := 0; nheld int := 0; pno text; pid uuid; site uuid;
        -- Separate + Slice ticked together at issue (owner 07-12-2026): each piece comes back as its block + the seed(s) sliced off, in this one step
        slc boolean := 'Slice' = any(coalesce((select processes from laser_jobs where id = (p->>'job_id')::uuid), '{}'));
        x jsonb; sn bigint; sno text; sid uuid; slw numeric; contw numeric := 0; anysl boolean := false; kids jsonb := '[]'::jsonb; white uuid; t2 uuid; held boolean;
        -- 0157, a laser.send only: ONE total for a separated chocolate is enough (per piece optional), and a seed taken off is entered too
        snd boolean := coalesce(current_setting('app.laser_send', true), '') <> ''; heldw numeric := 0; sd jsonb; sdid uuid;
begin
  i := laser_input(jid, (p->>'input_id')::uuid);
  if i.piece_type <> 'chocolate' then raise exception 'NOT_A_CHOCOLATE %', i.piece_no; end if;
  select * into ch from chocolates where id = i.piece_id for update;
  select * into c from cycles where id = ch.origin_cycle_id;
  if c.id is null then raise exception 'CHOCOLATE_HAS_NO_CYCLE %', ch.chocolate_no; end if;
  site := (select site_id from laser_jobs where id = jid);
  select id into white from colors where code = 'WHITE'; select id into t2 from stress_types where code = 'T2';
  for bc in select * from batch_cells where batch_id = ch.batch_id and held_at_cycle is null order by cell_no loop
    r := (select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) where (value->>'cell_no')::int = bc.cell_no limit 1);
    if r is null then raise exception 'HEIGHT_REQUIRED cell % (%)', bc.cell_no, coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id)); end if;
    held := coalesce((r->>'hold')::boolean, false);
    sd := case when snd and not held and jsonb_typeof(r->'seed') = 'object' then r->'seed' end;
    slw := case when held then 0 else coalesce((select sum(jnum(e.value, 'weight')) from jsonb_array_elements(coalesce(r->'slices', '[]'::jsonb)) e), 0) + coalesce(jnum(sd, 'weight'), 0) end;
    if slc and not held then
      if coalesce(jnum(r, 'weight'), 0) <= 0 then raise exception 'WEIGHT_REQUIRED piece % (block weight after slicing)', bc.cell_no; end if;
      if exists (select 1 from jsonb_array_elements(coalesce(r->'slices', '[]'::jsonb)) e where coalesce(jnum(e.value, 'weight'), 0) <= 0) then
        raise exception 'WEIGHT_REQUIRED piece % (every seed sliced off)', bc.cell_no; end if;
    elsif jsonb_array_length(coalesce(r->'slices', '[]'::jsonb)) > 0 and not held then raise exception 'SLICE_NOT_ISSUED (tick Slice at issue)';
    elsif not held and not snd and coalesce(jnum(r, 'weight'), 0) <= 0 then raise exception 'WEIGHT_REQUIRED piece % (weigh each piece)', bc.cell_no;
    end if;
    -- first separation (owner 05-12-2026): a piece that is still a seed becomes a new block (B + n); the cell now points to the block
    if bc.seed_id is not null then
      perform seed_to_block(bc.id, jnum(r, 'height'), jnum(r, 'weight'), p_at, 'in_batch', 'laser_job', jid);
      select * into bc from batch_cells where id = bc.id;
      newb := newb || jsonb_build_array(jsonb_build_object('cell_no', bc.cell_no, 'block_no', (select block_no from blocks where id = bc.block_id)));
    end if;
    pid := coalesce(bc.seed_id, bc.block_id);
    pno := coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id));
    if r is null then raise exception 'HEIGHT_REQUIRED cell % (%)', bc.cell_no, pno; end if;
    if coalesce((r->>'hold')::boolean, false) then
      update batch_cells set held_at_cycle = c.cycle_no + 1, hold_reason = coalesce(nullif(r->>'reason', ''), 'Held at laser') where id = bc.id;
      nheld := nheld + 1;
    elsif coalesce(jnum(r, 'height'), 0) <= 0 then raise exception 'HEIGHT_REQUIRED cell % (%)', bc.cell_no, pno;
    end if;
    -- a held piece need not be weighed; leaving it out must not add a second total output row on top of the per-piece rows
    if jnum(r, 'weight') is null then if not held then allw := false; end if; else sumw := sumw + jnum(r, 'weight') + slw; end if;
    if held then heldw := heldw + coalesce(jnum(r, 'weight'), 0); end if;
    if not held then contw := contw + coalesce(jnum(r, 'weight'), 0); end if;
    -- the block keeps its number with its size after the laser (weight / L / W when given), so it can be cut or sliced later
    if bc.block_id is not null and (not held or jnum(r, 'weight') is not null) and (jnum(r, 'weight') is not null or jnum(r, 'length') is not null or jnum(r, 'height') is not null) then
      update blocks set weight = jnum(r, 'weight'), length = coalesce(jnum(r, 'length'), length), width = coalesce(jnum(r, 'width'), width),
             height = coalesce(jnum(r, 'height'), height), size_band_id = coalesce(band_for_height(jnum(r, 'height')), size_band_id) where id = bc.block_id;
    end if;
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, height, height_before)
    values (jid, i.id, 'cell_piece', bc.piece_type, pid, pno, bc.cell_no, jnum(r, 'weight'), jnum(r, 'height'), jnum(r, 'before'));
    if sd is not null then   -- the mother seed came off this piece: its own ct and height (block_seed_remove below gives it back its number)
      select k.seed_id into sdid from blocks k where k.id = pid and k.seed_id is not null and not k.seed_separated;
      if sdid is null then raise exception 'NO_SEED_ATTACHED (piece %)', bc.cell_no; end if;
      anysl := true;
      perform set_config('app.importing', 'on', true);
      update seeds set weight = jnum(sd, 'weight'), height = jnum(sd, 'height'), length = coalesce(jnum(sd, 'length'), length), width = coalesce(jnum(sd, 'width'), width),
             size_band_id = coalesce(band_for_height(jnum(sd, 'height')), size_band_id) where id = sdid;
      perform set_config('app.importing', 'off', true);
      insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, length, width, height, height_before)
      values (jid, i.id, 'recovered_seed', 'seed', sdid, (select seed_no from seeds where id = sdid), bc.cell_no, jnum(sd, 'weight'), jnum(sd, 'length'), jnum(sd, 'width'), jnum(sd, 'height'), jnum(sd, 'before'));
    end if;
    -- every seed sliced off this piece → a NEW SEED S<n> that remembers its block and batch (same as a slice in a PKT job)
    if not held then
      for x in select value from jsonb_array_elements(coalesce(r->'slices', '[]'::jsonb)) loop
        sn := next_number('barcode_seed'); sno := 'S' || sn; anysl := true;
        perform app_event('sliced');
        perform set_config('app.event_note', 'Sliced from block ' || pno || coalesce(' · ' || (select batch_no from batches where id = ch.batch_id), '') || ' (separate + slice)', true);
        insert into seeds(seed_no, barcode, site_id, size_band_id, color_id, stress_id, weight, length, width, height, status, origin, from_block_id, from_batch_id)
        values (sno, '1' || lpad(sn::text, 9, '0'), site, coalesce(nullif(x->>'size_band_id', '')::uuid, band_for_height(jnum(x, 'height'))),
                coalesce(nullif(x->>'color_id', '')::uuid, white), coalesce(nullif(x->>'stress_id', '')::uuid, t2),
                jnum(x, 'weight'), jnum(x, 'length'), jnum(x, 'width'), jnum(x, 'height'), 'available', 'slice', pid, ch.batch_id)
        returning id into sid;
        perform set_config('app.event_note', '', true); perform app_event(null);
        insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, length, width, height, height_before)
        values (jid, i.id, 'child_plate', 'seed', sid, sno, bc.cell_no, jnum(x, 'weight'), jnum(x, 'length'), jnum(x, 'width'), jnum(x, 'height'), jnum(x, 'before'));
        kids := kids || jsonb_build_array(jsonb_build_object('cell_no', bc.cell_no, 'seed_no', sno, 'from', pno));
      end loop;
    end if;
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, weight, height, batch_id, cycle_id, site_id, note, person_id, ref_table, ref_id)
    values (bc.piece_type, pid, pno, case when coalesce((r->>'hold')::boolean, false) then 'held' else 'separated' end, p_at,
            case when slw > 0 then jnum(r, 'weight') + slw else jnum(r, 'weight') end, jnum(r, 'height'),
            ch.batch_id, c.id, site, case when coalesce((r->>'hold')::boolean, false) then 'Held at laser: ' || coalesce(nullif(r->>'reason', ''), '-')
                                     else 'Separated at laser from ' || ch.chocolate_no || ', keeps its number'
                                          || case when slw > 0 then ' · ' || slw || ' ct taken off as seed(s), block ' || jnum(r, 'weight') || ' ct' else '' end end,
            current_person_id(), 'laser_job', jid);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'NO_PIECES'; end if;
  -- every piece weighed: the total is their sum (owner 11-12-2026), not a separately typed figure
  if allw then tw := sumw; end if;
  if tw is null or tw <= 0 then raise exception 'TOTAL_WEIGHT_REQUIRED (weigh all pieces together)'; end if;
  if tw > coalesce(i.issue_weight, tw) then raise exception 'WEIGHT_CANNOT_GROW (% > % ct)', tw, i.issue_weight; end if;
  if not allw and tw < sumw then raise exception 'TOTAL_WEIGHT_TOO_SMALL (% ct, the pieces weighed one by one are already % ct)', tw, sumw; end if;
  if not allw then   -- weighed together: the total less the pieces weighed on their own, so nothing counts twice (0157)
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight)
    values (jid, i.id, 'cell_piece', 'chocolate', ch.id, ch.chocolate_no, tw - sumw);
  end if;
  update chocolates set status = 'consumed', current_weight = 0 where id = ch.id;
  insert into piece_events(piece_type, piece_id, piece_no, event_type, at, from_status, to_status, weight, batch_id, cycle_id, site_id, note, person_id, ref_table, ref_id)
  values ('chocolate', ch.id, ch.chocolate_no, 'separated', p_at, 'at_laser', 'consumed', tw, ch.batch_id, c.id, site, n || ' pieces, each keeps its number', current_person_id(), 'laser_job', jid);
  -- what goes on to the next cycle: the blocks only (sliced-off seeds leave the batch for seed stock)
  -- held pieces leave the batch, so they are not part of the next cycle's weight in (owner 11-12-2026)
  update cycles set output_type = 'pieces', output_weight = case when not allw then tw - heldw when anysl or nheld > 0 then contw else tw end where id = c.id;
  update batches set total_pieces = (select count(*) from batch_cells where batch_id = ch.batch_id and held_at_cycle is null) where id = ch.batch_id;
  if c.is_final then   -- after the final cycle the separated pieces are finished diamonds (owner 05-12-2026): ready for final details and issue to owner
    update seeds s set status = 'finished', height = coalesce(o.height, s.height), weight = o.weight
      from laser_job_outputs o where o.job_id = jid and o.input_id = i.id and o.role = 'cell_piece' and o.piece_type = 'seed' and o.piece_id = s.id
       and s.id in (select seed_id from batch_cells where batch_id = ch.batch_id and held_at_cycle is null);
    update blocks k set status = 'finished', height = coalesce(o.height, k.height), weight = o.weight
      from laser_job_outputs o where o.job_id = jid and o.input_id = i.id and o.role = 'cell_piece' and o.piece_type = 'block' and o.piece_id = k.id
       and k.id in (select block_id from batch_cells where batch_id = ch.batch_id and held_at_cycle is null);
  end if;
  update laser_job_inputs set status = 'received', received_at = p_at, mode = 'separate' where id = i.id;
  perform floor_add_photos(p->'photos', site, 'laser_job', jid, 'laser');
  perform laser_job_totals(jid, p_at);
  if seedoff then   -- Seed Remove at the laser: each seed gets back its own number and is available again
    perform block_seed_remove(bc2.block_id, p_at, jid) from batch_cells bc2 where bc2.batch_id = ch.batch_id and bc2.block_id is not null
      and bc2.cell_no in (select (value->>'cell_no')::int from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)));
  end if;
  return jsonb_build_object('job_id', jid, 'pieces', n - nheld, 'held', nheld, 'weight', tw, 'new_blocks', newb, 'new_seeds', kids,
                            'continuing_weight', case when anysl then contw end);
end $function$;

-- ── 3. sending
-- the Lab Office admin: never the owner (the same person laser.vault_return sends unused stock to)
create or replace function public.lab_office_admin(p_site uuid) returns uuid language sql stable security definer set search_path = public as $$
  select id from people where role = 'admin' and not coalesce(is_owner, false) and active and deleted_at is null and (home_site_id = p_site or home_site_id is null)
   order by home_site_id nulls last, name limit 1 $$;

-- the pieces of a send as a handover lists them; the line of a chocolate's pieces weighed together is not a piece
create or replace function public.laser_send_pieces(p_send uuid, p_only uuid[] default null, p_not uuid[] default null) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('type', o.piece_type, 'id', o.piece_id, 'no', o.piece_no, 'input_id', o.input_id, 'cell_no', o.cell_no,
           'weight', o.weight, 'height', o.height, 'before', o.height_before)) order by o.cell_no nulls first, o.role desc, o.piece_no)
    from laser_job_outputs o where o.send_id = p_send and o.deleted_at is null and not (o.role = 'cell_piece' and o.piece_type = 'chocolate')
     and (p_only is null or o.piece_id = any(p_only)) and (p_not is null or o.piece_id <> all(p_not)) $$;

-- ct and heights of one piece: after is always measured; before too when it was faced or cut, and the laser never adds height
create or replace function public.laser_send_part(d jsonb, p_name text, p_weight boolean, p_before boolean) returns void language plpgsql immutable set search_path = public as $$
begin
  if p_weight and coalesce(jnum(d, 'weight'), 0) <= 0 then raise exception 'WEIGHT_REQUIRED (%)', p_name; end if;
  if coalesce(jnum(d, 'height'), 0) <= 0 then raise exception 'HEIGHT_REQUIRED (%: height after the laser)', p_name; end if;
  if p_before and coalesce(jnum(d, 'before'), 0) <= 0 then raise exception 'HEIGHT_REQUIRED (%: height before facing)', p_name; end if;
  if jnum(d, 'height') > jnum(d, 'before') then raise exception 'HEIGHT_CANNOT_GROW (%: % mm after is more than % mm before)', p_name, jnum(d, 'height'), jnum(d, 'before'); end if;
end $$;

-- where a sent lot goes. p_only = just these pieces (a lot sent again); p_hand = the turned-back handover it was
create or replace function public.laser_send_go(p_send uuid, p_only uuid[], p_hand uuid, p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare s laser_sends; j laser_jobs; adm uuid; who uuid; bid uuid; pol uuid[]; cells int[]; pj uuid; pay jsonb; r jsonb := '{}'::jsonb; pcs jsonb; hid uuid;
        why text := nullif(trim(coalesce(p->>'override_reason', '')), ''); faced boolean;
begin
  select * into s from laser_sends where id = p_send; select * into j from laser_jobs where id = s.job_id;
  adm := lab_office_admin(j.site_id);
  if p->>'dest' = 'polish' then
    select id into who from people where id = nullif(p->>'to_person', '')::uuid and role = 'polish' and active and deleted_at is null and not coalesce(is_owner, false);
    if who is null then raise exception 'POLISH_PERSON_REQUIRED (choose who takes it to polish)'; end if;
    if exists (select 1 from laser_job_outputs where send_id = p_send and piece_type = 'chocolate' and role = 'same_piece') then
      raise exception 'SEPARATE_FIRST (a whole chocolate cannot be polished: send it to the Lab Office Vault)'; end if;
    select coalesce(max(ch.batch_id::text)::uuid, j.batch_id) into bid from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id and i.piece_type = 'chocolate'
      join chocolates ch on ch.id = i.piece_id where o.send_id = p_send;
    if bid is not null then   -- pieces of a batch keep their place in it; what is held or cut off goes to the vault
      select array_agg(o.piece_id), array_agg(bc.cell_no) into pol, cells from laser_job_outputs o join batch_cells bc on bc.block_id = o.piece_id and bc.batch_id = bid and bc.held_at_cycle is null
       where o.send_id = p_send and o.piece_type = 'block' and (p_only is null or o.piece_id = any(p_only));
    else
      select array_agg(o.piece_id) into pol from laser_job_outputs o where o.send_id = p_send and (p_only is null or o.piece_id = any(p_only));
    end if;
    if pol is null then raise exception 'NO_PIECES (nothing here can go to polish: send it to the Lab Office Vault)'; end if;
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
    pj := coalesce(nullif(p->>'polish_job_id', '')::uuid, gen_random_uuid());
    pay := jsonb_build_object('job_id', pj, 'from_laser_job', j.id, 'issued_to', who, 'side', coalesce(nullif(p->>'side', ''), 'growth'), 'notes', 'From laser ' || coalesce(j.job_no, ''))
      || case when bid is not null then jsonb_build_object('batch_id', bid, 'cells', to_jsonb(cells), 'piece_sides', coalesce(p->'piece_sides', '{}'::jsonb))
              else jsonb_build_object('pieces', (select jsonb_agg(jsonb_build_object('piece_type', o.piece_type, 'piece_id', o.piece_id)) from laser_job_outputs o where o.send_id = p_send and o.piece_id = any(pol))) end;
    perform station_guard('polish.issue', pay);
    r := polish_issue(pay, p_at);
    update handovers set send_id = p_send where id = pj;   -- opened by the trigger on polish_jobs: the polish person confirms with their PIN
    pcs := laser_send_pieces(p_send, p_only, pol); hid := md5(p_send || '-rest-' || pj)::uuid;
    r := jsonb_build_object('polish_job_id', pj, 'polish_job_no', r->>'job_no', 'to_polish', cardinality(pol), 'to_lab', coalesce(jsonb_array_length(pcs), 0));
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
    update handovers set status = case when adm = current_person_id() then 'accepted' else 'pending_receipt' end, sent_at = p_at, from_person = current_person_id(), to_person = adm,
           done_at = case when adm = current_person_id() then p_at end, done_by = case when adm = current_person_id() then adm end, reason = null, pieces = pcs where id = hid;
  else
    perform handover_open_list(hid, j.site_id, 'laser_return', j.job_no, adm, p_at, j.id, pcs);
    update handovers set send_id = p_send where id = hid;
  end if;
  return r;
end $$;

-- who may enter laser work: the laser; an admin for them with a reason (logged); for an outside party's lot the lab takes it in
create or replace function public.laser_send_who(j laser_jobs, p jsonb, p_at timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare why text := nullif(trim(coalesce(p->>'override_reason', '')), '');
begin
  if j.issued_to_party is not null or current_person_role()::text = 'laser' then return; end if;
  if not is_plain_admin() or why is null then raise exception 'LASER_ONLY (the laser enters its own work; an admin can do it for them with a reason)'; end if;
  insert into admin_overrides(id, site_id, kind, field, new_value, reason, at, person_id)
  values (gen_random_uuid(), j.site_id, 'laser_entry', 'laser.send', jsonb_build_object('job_id', j.id, 'job_no', j.job_no), why, p_at, current_person_id());
end $$;

/* laser.send { send_id, job_id, dest: polish|lab, to_person (polish), side, piece_sides, photos: [group photo], override_reason,
     work: [{ input_id, kind: 'whole', weight, before, height, length, width }                                         faced / side DLC / came back uncut
           |{ input_id, kind: 'cut', mode: slice|seed_removal, main: part, slices: [part + kind seed|block] | other: part }
           |{ input_id, kind: 'separate', layout_version, total_weight, rows: [{ cell_no, before, height, weight?, slices?, seed?, hold, reason }], packet }] } */
create or replace function public.laser_send(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare sid uuid := nullif(p->>'send_id', '')::uuid; j laser_jobs; i laser_job_inputs; w jsonb; x jsonb; me uuid := current_person_id(); r jsonb := '{}'::jsonb;
        ids uuid[] := '{}'; phs uuid[]; facing boolean; sliced boolean; seedoff boolean; loose int; every boolean; known numeric; nall int; wout numeric; wins numeric; nchoc int := 0; pay jsonb;
begin
  if sid is null then raise exception 'SEND_ID_REQUIRED'; end if;
  if exists (select 1 from laser_sends where id = sid) then return jsonb_build_object('send_id', sid, 'already', true); end if;
  select * into j from laser_jobs where id = (p->>'job_id')::uuid for update;
  if j.id is null or j.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_LASER_JOB'; end if;
  perform laser_send_who(j, p, p_at);
  if coalesce(p->>'dest', '') not in ('polish', 'lab') then raise exception 'WHERE_TO_REQUIRED (Polish or Lab Office Vault)'; end if;
  phs := array(select (e->>'id')::uuid from jsonb_array_elements(case when jsonb_typeof(p->'photos') = 'array' then p->'photos' else '[]'::jsonb end) e where nullif(e->>'path', '') is not null);
  if cardinality(phs) = 0 then raise exception 'GROUP_PHOTO_REQUIRED (one photo with every piece clearly in it)'; end if;
  if jsonb_array_length(coalesce(p->'work', '[]'::jsonb)) = 0 then raise exception 'NO_PIECES (enter at least one piece)'; end if;
  facing := 'Same Ht Facing' = any(coalesce(j.processes, '{}')); sliced := 'Slice' = any(coalesce(j.processes, '{}')); seedoff := 'Seed Remove' = any(coalesce(j.processes, '{}'));
  perform set_config('app.laser_send', sid::text, true);
  for w in select value from jsonb_array_elements(p->'work') loop
    i := laser_input(j.id, (w->>'input_id')::uuid); ids := ids || i.id;
    nchoc := nchoc + (i.piece_type = 'chocolate')::int;
    if nchoc > 1 or (nchoc = 1 and jsonb_array_length(p->'work') > 1) then raise exception 'ONE_CHOCOLATE_PER_SEND (send each chocolate on its own, with its own photo)'; end if;
    if w->>'kind' = 'whole' then
      perform laser_send_part(w, i.piece_no, true, facing);
      perform laser_receive_facing(jsonb_build_object('job_id', j.id, 'returned_by', me, 'rows', jsonb_build_array(w)), p_at);
    elsif w->>'kind' = 'cut' then
      perform laser_send_part(w->'main', 'block ' || i.piece_no, true, true);
      if w->>'mode' = 'seed_removal' then perform laser_send_part(w->'other', 'seed of ' || i.piece_no, true, true); end if;
      for x in select value from jsonb_array_elements(coalesce(w->'slices', '[]'::jsonb)) loop perform laser_send_part(x, 'a slice of ' || i.piece_no, true, true); end loop;
      perform laser_receive_pkt_block(w || jsonb_build_object('job_id', j.id, 'returned_by', me), p_at);
    elsif w->>'kind' = 'separate' then
      if i.piece_type <> 'chocolate' then raise exception 'NOT_A_CHOCOLATE %', i.piece_no; end if;
      perform layout_guard('laser.receive_separate', w);
      every := not exists (select 1 from jsonb_array_elements(coalesce(w->'rows', '[]'::jsonb)) e where not coalesce((e->>'hold')::boolean, false) and coalesce(jnum(e, 'weight'), 0) <= 0);
      for x in select value from jsonb_array_elements(coalesce(w->'rows', '[]'::jsonb)) loop
        if coalesce((x->>'hold')::boolean, false) then
          -- a held piece leaves the batch: without its own ct the rest of the batch would weigh too much
          if coalesce(jnum(x, 'weight'), 0) <= 0 then raise exception 'WEIGHT_REQUIRED (held piece %: weigh it on its own)', x->>'cell_no'; end if;
          continue;
        end if;
        perform laser_send_part(x, 'piece ' || (x->>'cell_no'), sliced or seedoff, facing);
        for pay in select value from jsonb_array_elements(coalesce(x->'slices', '[]'::jsonb)) loop perform laser_send_part(pay, 'a slice of piece ' || (x->>'cell_no'), true, true); end loop;
        if seedoff then
          if jsonb_typeof(x->'seed') = 'object' then perform laser_send_part(x->'seed', 'seed of piece ' || (x->>'cell_no'), true, true);
          elsif exists (select 1 from batch_cells bc join chocolates ch on ch.batch_id = bc.batch_id left join blocks k on k.id = bc.block_id
                         where ch.id = i.piece_id and bc.cell_no = (x->>'cell_no')::int and (bc.seed_id is not null or (k.seed_id is not null and not k.seed_separated))) then
            raise exception 'SEED_REQUIRED (piece %: enter the seed that came off)', x->>'cell_no'; end if;
        end if;
      end loop;
      if not every and coalesce(jnum(w, 'total_weight'), 0) <= 0 then raise exception 'TOTAL_WEIGHT_REQUIRED (weigh all pieces together)'; end if;
      pay := w || jsonb_build_object('job_id', j.id, 'returned_by', me);
      r := laser_receive_separate(pay, p_at);
      if p->>'dest' = 'lab' then r := r || laser_separate_packet(pay, p_at); end if;
      perform laser_mark_return(pay, array[i.id]);
    else raise exception 'UNKNOWN_LASER_WORK %', w->>'kind'; end if;
  end loop;
  perform set_config('app.laser_send', '', true);
  update laser_job_outputs set send_id = sid where job_id = j.id and input_id = any(ids) and send_id is null;
  select sum(weight) into wout from laser_job_outputs where send_id = sid;
  -- ct in: as issued; pieces issued with no ct of their own take an equal share of the rest of the job (laser_job_totals)
  select coalesce(sum(issue_weight), 0), count(*) filter (where issue_weight is null) into known, nall from laser_job_inputs where job_id = j.id;
  select sum(issue_weight), count(*) filter (where issue_weight is null) into wins, loose from laser_job_inputs where id = any(ids);
  if loose > 0 then wins := case when coalesce(j.input_weight, 0) > known then coalesce(wins, 0) + round((j.input_weight - known) * loose / nall, 4) end; end if;
  perform floor_add_photos(p->'photos', j.site_id, 'laser_job', j.id, 'laser');
  insert into laser_sends(id, job_id, site_id, dest, at, person_id, weight_in, weight, photo_ids, override_reason)
  values (sid, j.id, j.site_id, p->>'dest', p_at, me, wins, wout, phs, nullif(trim(coalesce(p->>'override_reason', '')), ''));
  return r || laser_send_go(sid, null, null, p, p_at) || jsonb_build_object('send_id', sid, 'job_id', j.id, 'weight', wout, 'weight_in', wins);
end $$;

-- laser.resend { id: the turned-back handover, dest, to_person, side, photos?, fixes: [{ output_id, weight?, height?, before? }], override_reason }
create or replace function public.laser_resend(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare h handovers := handover_get(p); s laser_sends; j laser_jobs; f jsonb; o laser_job_outputs; nw numeric; nh numeric; nb numeric; phs uuid[]; tot numeric; bad text;
begin
  if h.send_id is null or h.kind <> 'laser_return' then raise exception 'ONLY_A_REJECTED_RETURN_CAN_BE_RESENT'; end if;
  if h.status = 'pending_receipt' or (h.status = 'cancelled' and h.reason = 'Corrected and sent to polish') then return jsonb_build_object('id', h.id, 'already', true); end if;
  if h.status <> 'rejected' then raise exception 'HANDOVER_IS_% (nothing to send again)', upper(h.status); end if;
  select * into s from laser_sends where id = h.send_id for update; select * into j from laser_jobs where id = s.job_id for update;
  perform laser_send_who(j, p, p_at);
  if coalesce(p->>'dest', '') not in ('polish', 'lab') then raise exception 'WHERE_TO_REQUIRED (Polish or Lab Office Vault)'; end if;
  for f in select value from jsonb_array_elements(coalesce(p->'fixes', '[]'::jsonb)) loop
    select * into o from laser_job_outputs where id = (f->>'output_id')::uuid and send_id = s.id for update;
    if o.id is null then raise exception 'UNKNOWN_OUTPUT'; end if;
    if not (o.role = 'cell_piece' and o.piece_type = 'chocolate') and not coalesce(h.pieces, '[]'::jsonb) @> jsonb_build_array(jsonb_build_object('id', o.piece_id)) then
      raise exception 'NOT_IN_THIS_LOT (%)', o.piece_no; end if;
    nw := coalesce(jnum(f, 'weight'), o.weight); nh := coalesce(jnum(f, 'height'), o.height); nb := coalesce(jnum(f, 'before'), o.height_before);
    if nw <= 0 or nh <= 0 or nb <= 0 then raise exception 'WEIGHT_REQUIRED (%)', o.piece_no; end if;
    if nh > nb then raise exception 'HEIGHT_CANNOT_GROW (%: % mm after is more than % mm before)', o.piece_no, nh, nb; end if;
    update laser_job_outputs set weight = nw, height = nh, height_before = nb where id = o.id;
    if o.role = 'cell_piece' and nw is distinct from o.weight and not exists (select 1 from batch_cells where block_id = o.piece_id and held_at_cycle is not null) then   -- the batch goes on with the corrected ct
      update cycles c set output_weight = c.output_weight + nw - coalesce(o.weight, 0) from laser_job_inputs i join chocolates ch on ch.id = i.piece_id
       where i.id = o.input_id and i.piece_type = 'chocolate' and c.id = ch.origin_cycle_id and c.output_type = 'pieces' and o.weight is not null;
    end if;
    if o.role = 'cell_piece' and o.piece_type = 'chocolate' then continue; end if;
    perform app_event('corrected'); perform set_config('app.event_note', 'Corrected after it was turned back: ' || coalesce(h.reason, ''), true);
    if o.piece_type = 'block' then update blocks set weight = nw, height = coalesce(nh, height), size_band_id = coalesce(band_for_height(nh), size_band_id) where id = o.piece_id;
    elsif o.piece_type = 'seed' then update seeds set weight = nw, height = coalesce(nh, height), size_band_id = coalesce(band_for_height(nh), size_band_id) where id = o.piece_id;
    else update chocolates set current_weight = nw, height = coalesce(nh, height) where id = o.piece_id; end if;
    perform app_event(null); perform set_config('app.event_note', '', true);
  end loop;
  select i.piece_no into bad from laser_job_inputs i join laser_job_outputs x on x.input_id = i.id where x.send_id = s.id and i.issue_weight is not null group by i.id having sum(x.weight) > i.issue_weight limit 1;
  if bad is not null then raise exception 'WEIGHT_CANNOT_GROW (% weighs more than was issued)', bad; end if;
  phs := array(select (e->>'id')::uuid from jsonb_array_elements(case when jsonb_typeof(p->'photos') = 'array' then p->'photos' else '[]'::jsonb end) e where nullif(e->>'path', '') is not null);
  perform floor_add_photos(p->'photos', j.site_id, 'laser_job', j.id, 'laser');
  select sum(weight) into tot from laser_job_outputs where send_id = s.id;
  update laser_sends set weight = tot, photo_ids = phs || photo_ids where id = s.id;   -- the newest photo first
  perform laser_job_totals(j.id, coalesce(j.received_at, p_at));
  return laser_send_go(s.id, array(select (e->>'id')::uuid from jsonb_array_elements(coalesce(h.pieces, '[]'::jsonb)) e), h.id, p, p_at) || jsonb_build_object('id', h.id, 'send_id', s.id, 'weight', tot);
end $$;

-- polish turned the lot down (or the laser took it back): it is at the laser again, to correct and send; its pieces stay held until then
create or replace function public.laser_send_back(h handovers, p_why text, p_at timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare s laser_sends; pcs jsonb;
begin
  if h.kind <> 'polish' or h.send_id is null then return; end if;
  select * into s from laser_sends where id = h.send_id;
  pcs := laser_send_pieces(s.id, array(select piece_id from polish_job_pieces where job_id = h.id));
  if pcs is null then return; end if;
  insert into handovers(id, site_id, kind, ref_no, from_person, to_person, sent_at, status, done_at, done_by, reason, device_id, pieces, job_id, send_id)
  select md5(h.id || '-back')::uuid, h.site_id, 'laser_return', j.job_no, h.from_person, coalesce(lab_office_admin(j.site_id), h.from_person), h.sent_at, 'rejected', p_at, current_person_id(), p_why, (current_device()).id, pcs, j.id, s.id
    from laser_jobs j where j.id = s.job_id on conflict (id) do nothing;
end $$;

-- what the receiver checks on the card: the group photo, ct, loss, and height before → after. weight = this lot only (a send can split in two)
create or replace function public.laser_send_json(h handovers) returns jsonb language sql stable security definer set search_path = public as $$
  with lot as (select piece_id from polish_job_pieces where h.kind = 'polish' and job_id = h.id
               union select (e->>'id')::uuid from jsonb_array_elements(coalesce(h.pieces, '[]'::jsonb)) e where h.kind <> 'polish'),
       o as (select x.*, (x.role = 'cell_piece' and x.piece_type = 'chocolate') as rest from laser_job_outputs x where x.send_id = h.send_id and x.deleted_at is null)
  select jsonb_build_object('id', s.id, 'job_id', s.job_id, 'by', (select name from people where id = s.person_id), 'outside', j.issued_to_party is not null, 'processes', to_jsonb(j.processes),
    'weight', round(s.weight - coalesce((select sum(weight) from o where not rest and piece_id not in (select piece_id from lot)), 0), 4), 'weight_in', s.weight_in, 'weight_out', s.weight,
    'photos', coalesce((select jsonb_agg(ph.storage_path order by array_position(s.photo_ids, ph.id)) from photos ph where ph.id = any(s.photo_ids) and ph.deleted_at is null), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', o.id, 'no', o.piece_no, 'type', o.piece_type, 'role', o.role, 'cell_no', o.cell_no, 'weight', o.weight, 'before', o.height_before,
        'after', o.height, 'rest', nullif(o.rest, false))) order by o.rest desc, o.cell_no nulls first, o.role desc, o.piece_no) from o where o.piece_id in (select piece_id from lot) or (o.rest and exists (
          select 1 from o y where y.piece_id in (select piece_id from lot) and y.weight is null))), '[]'::jsonb))
    from laser_sends s join laser_jobs j on j.id = s.job_id where s.id = h.send_id $$;

CREATE OR REPLACE FUNCTION public.handover_list_pieces(h handovers)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_agg(handover_piece(e->>'type', (e->>'id')::uuid) || jsonb_strip_nulls(jsonb_build_object('no', e->>'no', 'type', e->>'type',
           'weight', (e->>'weight')::numeric, 'height', (e->>'height')::numeric, 'before', (e->>'before')::numeric, 'cell_no', (e->>'cell_no')::int)) order by e->>'no')
  from jsonb_array_elements(coalesce(h.pieces, '[]'::jsonb)) e $function$;

CREATE OR REPLACE FUNCTION public.my_handovers(p_person uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := coalesce(p_person, current_person_id());
begin
  return jsonb_build_object('me', me,
    'pending', coalesce((select jsonb_agg(x.j || jsonb_strip_nulls(jsonb_build_object('send', x.snd)) || jsonb_build_object('count', jsonb_array_length(coalesce(x.j->'pieces', '[]'::jsonb)),
          'total_ct', coalesce((x.snd->>'weight')::numeric, (select round(sum((e->>'weight')::numeric), 3) from jsonb_array_elements(coalesce(x.j->'pieces', '[]'::jsonb)) e)))
        order by (x.j->>'mine')::boolean desc, x.j->>'sent_at')
      from (select jsonb_build_object('id', h.id, 'kind', h.kind, 'ref_no', h.ref_no, 'sent_at', h.sent_at,
        'from', (select name from people where id = h.from_person), 'to', (select name from people where id = h.to_person), 'to_id', h.to_person,
        'mine', coalesce(handover_for_me(h, me), false), 'to_me', h.to_person = me,
        'what', case h.kind
          when 'laser' then (select coalesce(array_to_string(j.processes, ', '), j.operation) from laser_jobs j where j.id = h.id)
          when 'polish' then polish_sides_text(h.id)
          when 'transfer' then 'To ' || (select l.name from dept_transfers t join stock_locations l on l.id = t.to_location_id where t.id = h.id)
          when 'laser_return' then 'Back from laser' when 'polish_return' then 'Back from polish' when 'vault' then 'Unused stock to Lab Office Vault (reserved for laser)' when 'owner' then (select 'For ' || pa.name from owner_issues oi join parties pa on pa.id = oi.party_id where oi.id = h.id) end,
        'pieces', case h.kind
          when 'laser' then (select jsonb_agg(handover_piece(i.piece_type, i.piece_id) || jsonb_strip_nulls(jsonb_build_object('no', i.piece_no, 'type', i.piece_type,
                               'weight', i.issue_weight, 'length', i.issue_length, 'width', i.issue_width, 'height', i.issue_height)) order by i.piece_no)
                             from laser_job_inputs i where i.job_id = h.id and i.status <> 'cancelled')
          when 'polish' then (select jsonb_agg(handover_piece(pp.piece_type, pp.piece_id) || jsonb_strip_nulls(jsonb_build_object('no', pp.piece_no, 'type', pp.piece_type,
                               'cell_no', pp.cell_no, 'height', pp.height_before)) order by pp.cell_no nulls last, pp.piece_no)
                             from polish_job_pieces pp where pp.job_id = h.id)
          when 'transfer' then (select jsonb_agg(handover_piece(l.piece_type, l.piece_id) || jsonb_strip_nulls(jsonb_build_object('no', l.piece_no, 'type', l.piece_type,
                               'weight', l.weight)) order by l.piece_no)
                             from dept_transfer_lines l where l.transfer_id = h.id)
          when 'owner' then (select jsonb_agg(handover_piece(op.piece_type, op.piece_id) || jsonb_strip_nulls(jsonb_build_object('no', op.piece_no, 'type', op.piece_type,
                               'code', op.code, 'weight', op.weight, 'length', op.length, 'width', op.width, 'height', op.height, 'batch_no', op.batch_no)) order by op.piece_no)
                             from owner_issue_pieces op where op.issue_id = h.id) else handover_list_pieces(h) end, 'status', h.status, 'reason', h.reason, 'from_id', h.from_person, 'by', (select name from people where id = h.done_by)) j,
        case when h.send_id is not null then laser_send_json(h) end snd
      from handovers h where (h.status = 'pending_receipt' or (h.status = 'rejected' and h.kind in ('laser_return', 'polish_return') and h.done_at > now() - interval '14 days')) and h.deleted_at is null and h.site_id in (select visible_site_ids())) x), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role) order by p.name) from people p
        where p.active and p.deleted_at is null and (p.home_site_id = (current_device()).site_id or p.role = 'admin'
          or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = (current_device()).site_id))), '[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.handover_reject(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare h handovers := handover_get(p); me uuid := current_person_id(); why text := nullif(trim(coalesce(p->>'reason', '')), '');
begin
  if h.status = 'rejected' then return jsonb_build_object('id', h.id, 'already', true); end if;
  if h.status <> 'pending_receipt' then raise exception 'HANDOVER_IS_% (nothing to reject)', upper(h.status); end if;
  if not handover_for_me(h, me) then
    raise exception 'ONLY_RECEIVER_CAN_REJECT (% must do it on their phone)', (select name from people where id = h.to_person); end if;
  if why is null then raise exception 'REASON_REQUIRED (what does not match)'; end if;
  update handovers set status = 'rejected', done_at = p_at, done_by = me, reason = why where id = h.id;
  perform handover_undo(h, 'Rejected by ' || (select name from people where id = me) || ': ' || why, p_at);
  perform laser_send_back(h, why, p_at);   -- 0157: a lot the laser sent to polish goes back to the laser, not to nobody
  return jsonb_build_object('id', h.id, 'ref_no', h.ref_no, 'status', 'rejected');
end $function$;

CREATE OR REPLACE FUNCTION public.handover_recall(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare h handovers := handover_get(p); me uuid := current_person_id();
begin
  if h.status = 'cancelled' then return jsonb_build_object('id', h.id, 'already', true); end if;
  if h.status <> 'pending_receipt' then raise exception 'HANDOVER_IS_% (only a waiting handover can be recalled)', upper(h.status); end if;
  if h.kind in ('laser_return', 'polish_return') then raise exception 'RETURN_CANNOT_BE_RECALLED (the receiver accepts or rejects it)'; end if;
  if h.from_person is distinct from me and not is_plain_admin() then raise exception 'ONLY_ISSUER_CAN_RECALL'; end if;
  update handovers set status = 'cancelled', done_at = p_at, done_by = me, reason = coalesce(nullif(trim(p->>'reason'), ''), 'Recalled') where id = h.id;
  perform handover_undo(h, 'Recalled by ' || (select name from people where id = me), p_at);
  perform laser_send_back(h, coalesce(nullif(trim(p->>'reason'), ''), 'Recalled'), p_at);   -- 0157
  return jsonb_build_object('id', h.id, 'ref_no', h.ref_no, 'status', 'cancelled');
end $function$;

-- ── 4. returns entered the old way (phones not updated yet): the real pieces, to the Lab Office admin
create or replace function public.return_after(p_kind text, p jsonb, p_at timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare jid uuid := nullif(p->>'job_id', '')::uuid; lj laser_jobs; pj polish_jobs; pcs jsonb;
begin
  if jid is null then return; end if;
  if p_kind like 'laser.receive%' or p_kind = 'laser.output' then
    if p_kind = 'laser.output' and not exists (select 1 from jsonb_array_elements(coalesce(p->'splits', '[]'::jsonb)) s where coalesce(s->>'dest', 'lab') <> 'polish') then return; end if;
    select * into lj from laser_jobs where id = jid;
    if lj.issued_to_party is not null then return; end if;   -- outside party: exempt
    -- 0157: what came OUT (new blocks, slices, the seed), not the chocolate or block that went in
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('type', o.piece_type, 'id', o.piece_id, 'no', o.piece_no, 'input_id', i.id, 'cell_no', o.cell_no, 'weight', o.weight, 'height', o.height, 'before', o.height_before))) into pcs
      from laser_job_inputs i join laser_job_outputs o on o.input_id = i.id and o.role <> 'scrap' and not (o.role = 'cell_piece' and o.piece_type = 'chocolate')
     where i.job_id = jid and i.status = 'received' and i.updated_at >= now() and o.created_at >= now();
    perform handover_open_list(md5('laser_return' || jid || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'))::uuid, lj.site_id, 'laser_return', lj.job_no,
      coalesce(lab_office_admin(lj.site_id), lj.issued_by), p_at, jid, pcs);
  elsif p_kind = 'polish.receive' then
    select * into pj from polish_jobs where id = jid;
    select jsonb_agg(jsonb_build_object('type', pp.piece_type, 'id', pp.piece_id, 'no', pp.piece_no, 'height', pp.height_after)) into pcs
      from polish_job_pieces pp where pp.job_id = jid;
    perform handover_open_list(md5('polish_return' || jid)::uuid, pj.site_id, 'polish_return', pj.job_no,
      coalesce(nullif(p->>'returned_to', '')::uuid, pj.issued_by), p_at, jid, pcs);
  end if;
end $$;
-- an old phone separates and then issues the same pieces to polish: one confirmation (polish), not two
create or replace function public.laser_return_moves_on(p jsonb, p_at timestamptz) returns void language sql security definer set search_path = public as $$
  update handovers set status = 'cancelled', done_at = p_at, done_by = current_person_id(), reason = 'Sent on to polish'
   where kind = 'laser_return' and send_id is null and status = 'pending_receipt' and job_id = nullif(p->>'from_laser_job', '')::uuid $$;
-- the next cycle waits until the lab has accepted the pieces back
create or replace function public.batch_return_guard(p_batch uuid) returns void language plpgsql stable security definer set search_path = public as $$
declare h handovers;
begin
  select x.* into h from handovers x where x.status in ('pending_receipt', 'rejected') and x.kind in ('laser_return', 'polish_return') and x.deleted_at is null and exists (
    select 1 from jsonb_array_elements(coalesce(x.pieces, '[]'::jsonb)) e where e->>'id' in (
      select coalesce(block_id, seed_id)::text from batch_cells where batch_id = p_batch and held_at_cycle is null union all select id::text from chocolates where batch_id = p_batch)) limit 1;
  if h.id is not null then raise exception '%', handover_wait_text(h); end if;
end $$;
select _m0157_patch('public.floor_cycle_start(jsonb, timestamptz)', 'batch_return_guard', $o$  if fresh and b.id is not null then
$o$, $n$  if fresh and b.id is not null then
    perform batch_return_guard(b.id);   -- 0157
$n$);

-- ── 5. a piece with no ct of its own (weighed together with others at the laser): its share of what its last batch weighs now
create or replace function public.piece_share_weight(p_block uuid, p_skip uuid) returns numeric language plpgsql stable security definer set search_path = public as $$
declare src uuid; tot numeric; known numeric; n int;
begin
  select bc.batch_id into src from batch_cells bc join batches b on b.id = bc.batch_id where bc.block_id = p_block and bc.batch_id <> p_skip and bc.held_at_cycle is null order by b.loaded_at desc nulls last limit 1;
  if src is null then return null; end if;
  tot := batch_weight_now(src);
  select coalesce(sum(k.weight), 0), count(*) filter (where k.weight is null) into known, n from batch_cells bc join blocks k on k.id = bc.block_id where bc.batch_id = src and bc.held_at_cycle is null;
  return case when n > 0 and tot > known then round((tot - known) / n, 4) end;
end $$;
select _m0157_patch('public.floor_batch_load_core(jsonb, timestamptz)', 'piece_share_weight', $o$      tw := tw + coalesce(bl.weight, 0);$o$, $n$      tw := tw + coalesce(bl.weight, piece_share_weight(bl.id, bid), 0);   -- 0157: never 0 ct for pieces weighed together$n$);
select _m0157_patch('public.floor_batch_load_core(jsonb, timestamptz)', 'typed total', $o$  update batches set total_pieces = n, total_weight = tw where id = bid;$o$, $n$  -- 0157: the typed total counts only when some piece has no ct of its own
  if jnum(p, 'total_weight') > 0 and exists (select 1 from batch_cells where batch_id = bid and start_weight is null) then tw := jnum(p, 'total_weight'); end if;
  update batches set total_pieces = n, total_weight = tw where id = bid;$n$);

-- ── 6. who issues, and the box
delete from public.role_permissions where role = 'laser' and code = 'laser.issue';
delete from public.person_permissions x using public.people p where p.id = x.person_id and p.role = 'laser' and x.code = 'laser.issue' and x.allowed;
update public.storage_boxes set auto_fill = true where box_no = 'BOX-1' and purpose = 'laser' and active and not auto_fill;   -- BOX-2 (issue first) stays filled by hand

-- ── 7. the two new actions
CREATE OR REPLACE FUNCTION public.sync_required_permission(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'batch.continue' then 'floor.load_batch' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle' when 'cycle.shutdown' then 'floor.end_cycle' when 'cycle.stage' then 'floor.start_cycle' when 'leak.test' then 'floor.start_cycle' when 'cycle.stop' then 'floor.end_cycle' when 'cycle.resume' then 'floor.end_cycle' when 'cycle.reopen' then 'floor.end_cycle' when 'cycle.laser_plan' then 'floor.end_cycle' when 'packet.split' then 'stock.boxes' when 'heat.round' then 'floor.end_cycle' when 'admin.override' then 'admin.manage'
    when 'reading.add' then 'floor.reading' when 'defect.report' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'maintenance.start' then 'floor.machine_status' when 'maintenance.end' then 'floor.machine_status'
    when 'maintenance.part' then 'machine.maintenance' when 'repair.send' then 'machine.maintenance' when 'repair.back' then 'machine.maintenance'
    when 'machine.photos' then 'floor.photos' when 'recipe.change' then 'admin.manage' when 'cycle.start_time' then 'floor.start_cycle'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.send' then 'laser.receive' when 'laser.resend' then 'laser.receive' when 'laser.output' then 'laser.receive' when 'laser.machines' then 'laser.receive' when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.cancel' then 'polish.supervise'
    when 'hold.release' then 'hold.manage'
    when 'batch.finish' then 'final.record'
    when 'stock.old_chocolate' then 'stock.purchase'
    when 'box.create' then 'stock.boxes' when 'box.put' then 'stock.boxes' when 'box.take' then 'stock.boxes' when 'box.edit' then 'stock.boxes'
    when 'cylinder.issue' then 'utility.entry' when 'cylinder.receive' then 'utility.entry'
    when 'final.details' then 'final.record' when 'owner.issue' then 'owner.issue' when 'owner.cancel' then 'owner.issue'
    -- '*' = no single right: the action checks the person itself (receiver / sender, station role, plain admin)
    when 'handover.confirm' then '*' when 'handover.reject' then '*' when 'handover.recall' then '*' when 'handover.override' then '*' when 'handover.resend' then '*'
    when 'laser.vault_return' then '*' when 'laser.vault_withdraw' then '*' when 'acid.boil' then '*'
    when 'defect.clear' then '*' when 'layout.correct' then '*'   -- 0153: shift incharge or plain admin, checked in the action
    when 'result.edit' then 'admin.manage' when 'final.approve' then '*' when 'final.keep' then '*' end $function$;

CREATE OR REPLACE FUNCTION public.sync_apply(p_kind text, p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare need text := sync_required_permission(p_kind); r jsonb; v_ask boolean := false; v_ok uuid;
begin
  -- deny by default: an action nobody gave a right to is refused, never let through
  if need is null then raise exception 'UNKNOWN_KIND %', p_kind; end if;
  -- the owner only looks (0149): one gate for every action, with the few the owner is meant to do
  if coalesce((select is_owner from people where id = current_person_id()), false)
     and p_kind not in ('owner.issue', 'owner.cancel', 'recipe.change', 'handover.confirm', 'handover.reject', 'handover.recall') then
    raise exception 'OWNER_READ_ONLY (the owner screen only looks; an admin or the floor does this)'; end if;
  if need <> '*' and not can(need) then
    raise exception 'NOT_ALLOWED: % cannot "%"', (select name from people where id = current_person_id()), (select label from permissions where code = need);
  end if;
  if p_kind = 'handover.confirm' then return handover_confirm(p, p_at); end if;
  if p_kind = 'handover.reject' then return handover_reject(p, p_at); end if;
  if p_kind = 'handover.recall' then return handover_recall(p, p_at); end if;
  if p_kind = 'handover.override' then return handover_override(p, p_at); end if;
  if p_kind = 'handover.resend' then return handover_resend(p, p_at); end if;
  perform station_guard(p_kind, p);
  perform layout_guard(p_kind, p);   -- 0153: numbers of an older layout are refused
  if p_kind = 'defect.clear' then return defect_clear(p, p_at); end if;
  if p_kind = 'layout.correct' then return layout_correct(p, p_at); end if;
  if p_kind = 'laser.send' then return laser_send(p, p_at); end if;       -- 0157: work + group photo + destination, in one save
  if p_kind = 'laser.resend' then return laser_resend(p, p_at); end if;
  if p_kind = 'laser.machines' then return laser_machines_set(p, p_at); end if;
  if p_kind = 'laser.vault_return' then return vault_return(p, p_at); end if;
  if p_kind = 'laser.vault_withdraw' then return vault_withdraw(p, p_at); end if;
  if p_kind = 'polish.issue' then perform polish_faced_check(p, p_at); perform laser_return_moves_on(p, p_at); end if;
  if p_kind = 'laser.output' then r := laser_output(p, p_at); perform return_after(p_kind, p, p_at); return r; end if;
  if p_kind = 'acid.boil' then return acid_boil(p, p_at); end if;
  if p_kind = 'batch.continue' then return batch_continue(p, p_at); end if;
  if p_kind = 'result.edit' then return result_edit(p, p_at); end if;
  if p_kind in ('final.approve', 'final.keep') then return final_decide(p_kind, p, p_at); end if;
  -- Final needs an Admin (0149): signed on the spot with the Admin's PIN, else it is saved as a request and the batch stays usable
  if p_kind = 'batch.finish' and not is_plain_admin() then return final_request(p, p_at); end if;
  if p_kind = 'cycle.end' and coalesce((p->>'is_final')::boolean, false) then
    v_ok := final_approver(p);
    if v_ok is null then v_ask := true; p := p || '{"is_final": false}'::jsonb; end if;
  end if;
  if p_kind = 'cycle.start' and jsonb_array_length(coalesce(p->'photos', '[]'::jsonb)) = 0 and nullif(p->>'batch_id', '') is not null then
    p := p || coalesce((select jsonb_build_object('photos', jsonb_agg(jsonb_build_object('id', md5(coalesce(p->>'cycle_id', '') || (x->>'id'))::uuid, 'path', x->>'path', 'kind', 'plotting', 'taken_at', x->>'taken_at')))
                        from batch_continuation((p->>'batch_id')::uuid) k, jsonb_array_elements(k.photos) x where k.id is not null having count(*) > 0), '{}'::jsonb);
  end if;
  perform set_config('app.handover_to', coalesce(case when p_kind = 'owner.issue' then p->>'to_person' end, ''), true);
  perform set_config('app.returned_by', coalesce(case when p_kind = 'polish.receive' then p->>'returned_by' end, ''), true);
  r := sync_apply_core(p_kind, p, p_at);
  perform pr3_after(p_kind, p, r);
  perform signer_after(p_kind, p);
  perform return_after(p_kind, p, p_at);
  if v_ask and not coalesce((r->>'already')::boolean, false) then
    update cycles set final_requested_at = p_at, final_requested_by = coalesce(ended_by, current_person_id()) where id = (p->>'cycle_id')::uuid;
    r := r || '{"final_pending": true}'::jsonb;
  elsif v_ok is not null and not coalesce((r->>'already')::boolean, false) then
    perform final_log((p->>'cycle_id')::uuid, v_ok, 'approve', 'Approved with the Admin PIN at Result', p_at);
  elsif p_kind = 'cycle.start' then   -- grown again: an open Final request is answered by the start itself
    update cycles set final_requested_at = null, final_requested_by = null
     where final_requested_at is not null and batch_id = (select batch_id from cycles where id = nullif(p->>'cycle_id', '')::uuid);
  end if;
  return r;
end $function$;

drop function public._m0157_patch(regprocedure, text, text, text);
revoke execute on function public.laser_send(jsonb, timestamptz), public.laser_resend(jsonb, timestamptz), public.laser_send_go(uuid, uuid[], uuid, jsonb, timestamptz), public.laser_send_who(laser_jobs, jsonb, timestamptz),
  public.laser_send_back(handovers, text, timestamptz), public.laser_send_json(handovers), public.laser_send_pieces(uuid, uuid[], uuid[]), public.laser_return_moves_on(jsonb, timestamptz), public.batch_return_guard(uuid),
  public.piece_share_weight(uuid, uuid), public.lab_office_admin(uuid) from public, anon, authenticated;
