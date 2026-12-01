-- Pearl CVD · Phase 4 · laser (facing + cutting/PKT), department transfers, loss, pending-at-laser
-- Kodllin names: "Laser Cutting" = LASER FACING (same piece out); "Laser Cutting Pkt" = LASER CUTTING/PKT (several pieces out).

-- where a piece physically is (department/vault); null = its site's Lab
alter table seeds      add column if not exists location_id uuid references stock_locations(id);
alter table blocks     add column if not exists location_id uuid references stock_locations(id);
alter table chocolates add column if not exists location_id uuid references stock_locations(id);

create table laser_jobs (
  id uuid primary key,                                   -- made on the phone
  job_no text unique,                                    -- LJ/0001 (server)
  site_id uuid not null references sites(id),
  operation text not null check (operation in ('facing','pkt')),
  issued_to_person uuid references people(id),           -- in-house laser operator
  issued_to_party uuid references parties(id),           -- or outside laser party
  issued_by uuid references people(id),
  issued_at timestamptz not null,
  received_at timestamptz,
  status text not null default 'issued' check (status in ('issued','partly_received','received','cancelled')),
  challan_no text, rate_basis text check (rate_basis in ('per_ct','per_piece')), rate numeric(12,2), charge numeric(14,2),
  gate_out_at timestamptz, gate_in_at timestamptz,
  input_weight numeric(12,4), output_weight numeric(12,4), loss_weight numeric(12,4), loss_pct numeric(8,2),
  notes text, cancel_reason text,
  check ((issued_to_person is not null) <> (issued_to_party is not null))
);
select app_std_table('laser_jobs');

create table laser_job_inputs (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references laser_jobs(id) on delete cascade,
  piece_type text not null check (piece_type in ('chocolate','block')),
  piece_id uuid not null, piece_no text not null,
  issue_weight numeric(10,4), issue_length numeric(8,2), issue_width numeric(8,2), issue_height numeric(8,2),
  status text not null default 'pending' check (status in ('pending','received','cancelled')),
  received_at timestamptz, mode text,                    -- facing / choc_to_blocks / seed_removal / plate
  unique (job_id, piece_id)
);
select app_std_table('laser_job_inputs');

create table laser_job_outputs (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references laser_jobs(id) on delete cascade,
  input_id uuid not null references laser_job_inputs(id) on delete cascade,
  role text not null check (role in ('same_piece','new_block','existing_block','recovered_seed','child_plate','scrap')),
  piece_type text check (piece_type in ('chocolate','block','seed')),
  piece_id uuid, piece_no text, cell_no int,
  weight numeric(10,4) not null, length numeric(8,2), width numeric(8,2), height numeric(8,2),
  color_id uuid references colors(id), stress_id uuid references stress_types(id), size_band_id uuid references size_bands(id),
  photo_id uuid
);
select app_std_table('laser_job_outputs');

create table dept_transfers (
  id uuid primary key,                                   -- made on the phone
  transfer_no text unique,                               -- DT/0001
  site_id uuid not null references sites(id),
  from_location_id uuid references stock_locations(id), to_location_id uuid not null references stock_locations(id),
  to_person uuid references people(id), at timestamptz not null, notes text
);
select app_std_table('dept_transfers');
create table dept_transfer_lines (
  id uuid primary key default gen_random_uuid(),
  transfer_id uuid not null references dept_transfers(id) on delete cascade,
  piece_type text not null, piece_id uuid not null, piece_no text not null, weight numeric(10,4)
);
select app_std_table('dept_transfer_lines');

do $$
declare t text;
begin
  foreach t in array array['laser_jobs','laser_job_inputs','laser_job_outputs','dept_transfers','dept_transfer_lines'] loop
    execute format('create trigger trg_stamp before insert or update on %I for each row execute function app_stamp()', t);
    execute format('create trigger trg_audit after insert or update or delete on %I for each row execute function app_audit()', t);
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;
create policy laser_jobs_read on laser_jobs for select to authenticated using (site_id in (select visible_site_ids()));
create policy laser_job_inputs_read on laser_job_inputs for select to authenticated using (job_id in (select id from laser_jobs));
create policy laser_job_outputs_read on laser_job_outputs for select to authenticated using (job_id in (select id from laser_jobs));
create policy dept_transfers_read on dept_transfers for select to authenticated using (site_id in (select visible_site_ids()));
create policy dept_transfer_lines_read on dept_transfer_lines for select to authenticated using (transfer_id in (select id from dept_transfers));

-- ───────────────────────── numbering: next free block / child number (fills gaps, continues after Kodllin) ─────────────────────────
create or replace function next_block_no(p_batch_no text) returns text language plpgsql security definer set search_path = public as $$
declare n int := 1;
begin
  perform pg_advisory_xact_lock(hashtext('blockno:' || p_batch_no));
  while exists (select 1 from blocks where block_no = p_batch_no || '/B' || n) loop n := n + 1; end loop;
  return p_batch_no || '/B' || n;
end $$;
create or replace function next_child_no(p_block_no text) returns text language plpgsql security definer set search_path = public as $$
declare n int := 1;
begin
  perform pg_advisory_xact_lock(hashtext('childno:' || p_block_no));
  while exists (select 1 from blocks where block_no = p_block_no || '/' || n) loop n := n + 1; end loop;
  return p_block_no || '/' || n;
end $$;
create or replace function band_for_height(p_h numeric, p_l numeric default 10) returns uuid language sql stable as $$
  select id from size_bands where active and thickness_min < thickness_max and p_h between thickness_min and thickness_max
  order by (length = p_l) desc, length limit 1 $$;
create or replace function app_event(p_type text) returns void language sql as $$ select set_config('app.event_type', coalesce(p_type, ''), true) $$;

-- ───────────────────────── issue ─────────────────────────
create or replace function laser_issue(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare jid uuid := (p->>'job_id')::uuid; op text := p->>'operation'; site uuid := (current_device()).site_id; it jsonb; n int := 0;
        ch chocolates; bl blocks; final boolean; tw numeric := 0; jno text;
begin
  if exists (select 1 from laser_jobs where id = jid) then return (select jsonb_build_object('job_id', id, 'job_no', job_no) from laser_jobs where id = jid); end if;
  if op not in ('facing','pkt') then raise exception 'BAD_OPERATION'; end if;
  if nullif(p->>'person_id','') is null and nullif(p->>'party_id','') is null then raise exception 'ISSUE_TO_REQUIRED'; end if;
  jno := 'LJ/' || lpad(next_number('laser_job')::text, 4, '0');
  insert into laser_jobs(id, job_no, site_id, operation, issued_to_person, issued_to_party, issued_by, issued_at, challan_no, rate_basis, rate, gate_out_at, notes)
  values (jid, jno, site, op, nullif(p->>'person_id','')::uuid, nullif(p->>'party_id','')::uuid, current_person_id(), p_at,
          nullif(p->>'challan_no',''), nullif(p->>'rate_basis',''), jnum(p,'rate'), nullif(p->>'gate_out_at','')::timestamptz, nullif(p->>'notes',''));
  perform app_event('issued');
  for it in select value from jsonb_array_elements(coalesce(p->'pieces','[]'::jsonb)) loop
    n := n + 1;
    if it->>'piece_type' = 'chocolate' then
      select * into ch from chocolates where id = (it->>'piece_id')::uuid for update;
      if ch.id is null or ch.site_id <> site then raise exception 'UNKNOWN_CHOCOLATE'; end if;
      if ch.status <> 'available' then raise exception 'NOT_AVAILABLE % (is %)', ch.chocolate_no, ch.status; end if;
      final := coalesce((select is_final from cycles where id = ch.origin_cycle_id), false);
      if op = 'pkt' and not final then raise exception 'ONLY_FINAL_CHOCOLATES_GO_TO_PKT (%)', ch.chocolate_no; end if;
      if op = 'facing' and final then raise exception 'FINAL_CHOCOLATE_GOES_TO_PKT_NOT_FACING (%)', ch.chocolate_no; end if;
      insert into laser_job_inputs(job_id, piece_type, piece_id, piece_no, issue_weight, issue_length, issue_width, issue_height)
      values (jid, 'chocolate', ch.id, ch.chocolate_no, coalesce(ch.current_weight, ch.weight), ch.length, ch.width, ch.height);
      update chocolates set status = 'at_laser' where id = ch.id;
      tw := tw + coalesce(ch.current_weight, ch.weight, 0);
    elsif it->>'piece_type' = 'block' then
      select * into bl from blocks where id = (it->>'piece_id')::uuid for update;
      if bl.id is null or bl.site_id <> site then raise exception 'UNKNOWN_BLOCK'; end if;
      if bl.status <> 'available' then raise exception 'NOT_AVAILABLE % (is %)', bl.block_no, bl.status; end if;
      insert into laser_job_inputs(job_id, piece_type, piece_id, piece_no, issue_weight, issue_length, issue_width, issue_height)
      values (jid, 'block', bl.id, bl.block_no, bl.weight, bl.length, bl.width, bl.height);
      update blocks set status = 'at_laser' where id = bl.id;
      tw := tw + coalesce(bl.weight, 0);
    else raise exception 'BAD_PIECE_TYPE'; end if;
  end loop;
  perform app_event(null);
  if n = 0 then raise exception 'NO_PIECES'; end if;
  update laser_jobs set input_weight = tw where id = jid;
  return jsonb_build_object('job_id', jid, 'job_no', jno);
end $$;

-- after every receive: job totals, loss, charge, status
create or replace function laser_job_totals(p_job uuid, p_at timestamptz) returns void language plpgsql security definer set search_path = public as $$
declare j laser_jobs; pend int; inw numeric; outw numeric; n int;
begin
  select * into j from laser_jobs where id = p_job;
  select count(*) filter (where status = 'pending'), sum(issue_weight) filter (where status = 'received'), count(*) filter (where status = 'received')
    into pend, inw, n from laser_job_inputs where job_id = p_job;
  select sum(weight) into outw from laser_job_outputs where job_id = p_job;
  update laser_jobs set output_weight = outw, loss_weight = inw - coalesce(outw, 0),
         loss_pct = case when inw > 0 then round((inw - coalesce(outw, 0)) * 100 / inw, 2) end,
         status = case when pend = 0 then 'received' else 'partly_received' end,
         received_at = case when pend = 0 then p_at else received_at end,
         gate_in_at = case when pend = 0 and issued_to_party is not null then coalesce(gate_in_at, p_at) else gate_in_at end,
         charge = case when issued_to_party is not null and rate is not null then
                    case rate_basis when 'per_piece' then round(rate * n, 2) else round(rate * coalesce(inw, 0), 2) end end
   where id = p_job;
end $$;

create or replace function laser_input(p_job uuid, p_input uuid) returns laser_job_inputs language plpgsql security definer set search_path = public as $$
declare i laser_job_inputs;
begin
  select * into i from laser_job_inputs where id = p_input and job_id = p_job for update;
  if i.id is null then raise exception 'UNKNOWN_JOB_INPUT'; end if;
  if (select site_id from laser_jobs where id = p_job) not in (select visible_site_ids()) then raise exception 'JOB_ON_OTHER_SITE'; end if;
  if i.status <> 'pending' then raise exception 'ALREADY_RECEIVED_OR_CANCELLED %', i.piece_no; end if;
  return i;
end $$;

-- ───────────────────────── receive: FACING (same piece back, new weight/size) ─────────────────────────
create or replace function laser_receive_facing(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare jid uuid := (p->>'job_id')::uuid; r jsonb; i laser_job_inputs; w numeric; warn text[] := '{}';
begin
  if (select operation from laser_jobs where id = jid) <> 'facing' then raise exception 'NOT_A_FACING_JOB'; end if;
  for r in select value from jsonb_array_elements(coalesce(p->'rows','[]'::jsonb)) loop
    i := laser_input(jid, (r->>'input_id')::uuid);
    w := jnum(r,'weight');
    if w is null or w <= 0 then raise exception 'WEIGHT_REQUIRED %', i.piece_no; end if;
    if w > i.issue_weight then raise exception 'WEIGHT_CANNOT_GROW % (% > %)', i.piece_no, w, i.issue_weight; end if;
    if jnum(r,'length') > i.issue_length or jnum(r,'width') > i.issue_width then warn := warn || (i.piece_no || ' L/W grew'); end if;
    perform app_event('faced');
    if i.piece_type = 'chocolate' then
      update chocolates set current_weight = w, length = coalesce(jnum(r,'length'), length), width = coalesce(jnum(r,'width'), width),
             height = coalesce(jnum(r,'height'), height), status = 'available' where id = i.piece_id;
    else
      update blocks set weight = w, length = coalesce(jnum(r,'length'), length), width = coalesce(jnum(r,'width'), width),
             height = coalesce(jnum(r,'height'), height), size_band_id = coalesce(band_for_height(jnum(r,'height')), size_band_id), status = 'available'
       where id = i.piece_id;
    end if;
    perform app_event(null);
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight, length, width, height, photo_id)
    values (jid, i.id, 'same_piece', i.piece_type, i.piece_id, i.piece_no, w, jnum(r,'length'), jnum(r,'width'), jnum(r,'height'), nullif(r->>'photo_id','')::uuid);
    update laser_job_inputs set status = 'received', received_at = p_at, mode = 'facing' where id = i.id;
  end loop;
  perform floor_add_photos(p->'photos', (select site_id from laser_jobs where id = jid), 'laser_job', jid, 'laser');
  perform laser_job_totals(jid, p_at);
  return jsonb_build_object('job_id', jid, 'warnings', to_jsonb(warn));
end $$;

-- ───────────────────────── receive: PKT mode A — final chocolate → one block per grid cell ─────────────────────────
create or replace function laser_receive_pkt_chocolate(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare jid uuid := (p->>'job_id')::uuid; i laser_job_inputs; ch chocolates; b batches; r jsonb; bc batch_cells; bno text; bid uuid;
        tot numeric := 0; made jsonb := '[]'::jsonb; warn text[] := '{}'; site uuid; white uuid; t2 uuid;
begin
  if (select operation from laser_jobs where id = jid) <> 'pkt' then raise exception 'NOT_A_PKT_JOB'; end if;
  i := laser_input(jid, (p->>'input_id')::uuid);
  if i.piece_type <> 'chocolate' then raise exception 'INPUT_IS_NOT_A_CHOCOLATE'; end if;
  select * into ch from chocolates where id = i.piece_id for update;
  select * into b from batches where id = ch.batch_id;
  site := ch.site_id;
  select id into white from colors where code = 'WHITE'; select id into t2 from stress_types where code = 'T2';
  select coalesce(sum(jnum(x,'weight')), 0) into tot from jsonb_array_elements(coalesce(p->'rows','[]'::jsonb)) x;
  if tot <= 0 then raise exception 'NO_OUTPUT_ROWS'; end if;
  if tot > i.issue_weight then raise exception 'OUTPUT_WEIGHT_MORE_THAN_CHOCOLATE (% > %)', tot, i.issue_weight; end if;

  for r in select value from jsonb_array_elements(p->'rows') order by coalesce((value->>'cell_no')::int, 100000), value->>'kind' loop
    if coalesce(r->>'kind', 'cell') = 'scrap' or coalesce((r->>'scrap')::boolean, false) then
      insert into laser_job_outputs(job_id, input_id, role, cell_no, weight, length, width, height, photo_id)
      values (jid, i.id, 'scrap', nullif(r->>'cell_no','')::int, jnum(r,'weight'), jnum(r,'length'), jnum(r,'width'), jnum(r,'height'), nullif(r->>'photo_id','')::uuid);
      continue;
    end if;
    select * into bc from batch_cells where batch_id = b.id and cell_no = (r->>'cell_no')::int;
    if bc.id is null then raise exception 'CELL_NOT_IN_BATCH %', r->>'cell_no'; end if;
    if jnum(r,'weight') is null or jnum(r,'weight') <= 0 then raise exception 'WEIGHT_REQUIRED (cell %)', bc.cell_no; end if;
    if bc.piece_type = 'seed' then
      -- seed cell → NEW block <batch_no>/Bn (lowest free n); the seed stays attached
      bno := next_block_no(b.batch_no);
      perform app_event('cut_from_chocolate');
      insert into blocks(block_no, barcode, site_id, seed_id, chocolate_id, size_band_id, color_id, stress_id, weight, length, width, height, grow_count, status)
      values (bno, '3' || lpad(next_number('barcode_block')::text, 9, '0'), site, bc.seed_id, ch.id,
              coalesce(nullif(r->>'size_band_id','')::uuid, band_for_height(jnum(r,'height'))), coalesce(nullif(r->>'color_id','')::uuid, white),
              coalesce(nullif(r->>'stress_id','')::uuid, t2), jnum(r,'weight'), jnum(r,'length'), jnum(r,'width'), jnum(r,'height'), 1, 'available')
      returning id into bid;
      insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, length, width, height, color_id, stress_id, size_band_id, photo_id)
      select jid, i.id, 'new_block', 'block', bid, bno, bc.cell_no, weight, length, width, height, color_id, stress_id, size_band_id, nullif(r->>'photo_id','')::uuid from blocks where id = bid;
    else
      -- block cell → the SAME block number comes back, grown (grow count +1)
      perform app_event('received_grown');
      update blocks set weight = jnum(r,'weight'), length = coalesce(jnum(r,'length'), length), width = coalesce(jnum(r,'width'), width),
             height = coalesce(jnum(r,'height'), height), size_band_id = coalesce(nullif(r->>'size_band_id','')::uuid, band_for_height(jnum(r,'height')), size_band_id),
             color_id = coalesce(nullif(r->>'color_id','')::uuid, color_id), stress_id = coalesce(nullif(r->>'stress_id','')::uuid, stress_id),
             chocolate_id = ch.id, status = 'available'
       where id = bc.block_id returning block_no into bno;
      insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, length, width, height, photo_id)
      values (jid, i.id, 'existing_block', 'block', bc.block_id, bno, bc.cell_no, jnum(r,'weight'), jnum(r,'length'), jnum(r,'width'), jnum(r,'height'), nullif(r->>'photo_id','')::uuid);
    end if;
    if jnum(r,'length') > bc.start_length * 1.5 then warn := warn || ('cell ' || bc.cell_no || ' length looks large'); end if;
    made := made || jsonb_build_array(jsonb_build_object('cell_no', bc.cell_no, 'block_no', bno));
  end loop;
  perform app_event('cut');
  update chocolates set status = 'consumed', current_weight = 0 where id = ch.id;
  perform app_event(null);
  update laser_job_inputs set status = 'received', received_at = p_at, mode = 'choc_to_blocks' where id = i.id;
  perform floor_add_photos(p->'photos', site, 'laser_job', jid, 'laser');
  perform laser_job_totals(jid, p_at);
  return jsonb_build_object('job_id', jid, 'chocolate_no', ch.chocolate_no, 'blocks', made, 'loss', i.issue_weight - tot, 'warnings', to_jsonb(warn));
end $$;

-- ───────────────────────── receive: PKT mode B — block → seed removal, or slice a bottom plate ─────────────────────────
create or replace function laser_receive_pkt_block(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare jid uuid := (p->>'job_id')::uuid; i laser_job_inputs; bl blocks; mode text := p->>'mode'; m jsonb := p->'main'; o jsonb := p->'other';
        tot numeric; cno text; cid uuid; white uuid; t2 uuid; sd seeds; res jsonb;
begin
  if (select operation from laser_jobs where id = jid) <> 'pkt' then raise exception 'NOT_A_PKT_JOB'; end if;
  i := laser_input(jid, (p->>'input_id')::uuid);
  if i.piece_type <> 'block' then raise exception 'INPUT_IS_NOT_A_BLOCK'; end if;
  select * into bl from blocks where id = i.piece_id for update;
  select id into white from colors where code = 'WHITE'; select id into t2 from stress_types where code = 'T2';
  if jnum(m,'weight') is null or jnum(o,'weight') is null then raise exception 'BOTH_WEIGHTS_REQUIRED'; end if;
  tot := jnum(m,'weight') + jnum(o,'weight');
  if tot > i.issue_weight then raise exception 'OUTPUT_WEIGHT_MORE_THAN_INPUT (% > %)', tot, i.issue_weight; end if;

  -- the block keeps its number with its new size
  perform app_event(case mode when 'seed_removal' then 'seed_removed' else 'sliced' end);
  update blocks set weight = jnum(m,'weight'), length = coalesce(jnum(m,'length'), length), width = coalesce(jnum(m,'width'), width),
         height = coalesce(jnum(m,'height'), height), size_band_id = coalesce(nullif(m->>'size_band_id','')::uuid, band_for_height(jnum(m,'height')), size_band_id),
         color_id = coalesce(nullif(m->>'color_id','')::uuid, color_id, white), stress_id = coalesce(nullif(m->>'stress_id','')::uuid, stress_id, t2),
         seed_separated = seed_separated or mode = 'seed_removal', status = 'available'
   where id = bl.id;
  insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight, length, width, height, photo_id)
  values (jid, i.id, 'same_piece', 'block', bl.id, bl.block_no, jnum(m,'weight'), jnum(m,'length'), jnum(m,'width'), jnum(m,'height'), nullif(m->>'photo_id','')::uuid);

  if mode = 'seed_removal' then
    -- the purchased seed under the block is separated and goes back to available seeds
    if bl.seed_id is null or bl.seed_separated or bl.parent_block_id is not null then raise exception 'NO_SEED_ATTACHED_TO_THIS_BLOCK (use plate slicing)'; end if;
    select * into sd from seeds where id = bl.seed_id for update;
    perform app_event('seed_recovered');
    update seeds set weight = jnum(o,'weight'), length = coalesce(jnum(o,'length'), length), width = coalesce(jnum(o,'width'), width),
           height = coalesce(jnum(o,'height'), height), size_band_id = coalesce(nullif(o->>'size_band_id','')::uuid, band_for_height(jnum(o,'height')), size_band_id),
           color_id = coalesce(nullif(o->>'color_id','')::uuid, white), stress_id = coalesce(nullif(o->>'stress_id','')::uuid, t2), status = 'available'
     where id = sd.id;
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight, length, width, height, photo_id)
    values (jid, i.id, 'recovered_seed', 'seed', sd.id, sd.seed_no, jnum(o,'weight'), jnum(o,'length'), jnum(o,'width'), jnum(o,'height'), nullif(o->>'photo_id','')::uuid);
    res := jsonb_build_object('block_no', bl.block_no, 'seed_no', sd.seed_no);
  elsif mode = 'plate' then
    -- a thin bottom plate becomes a NEW child block <block_no>/n; the parent keeps its number
    cno := next_child_no(bl.block_no);
    perform app_event('plate_created');
    insert into blocks(block_no, barcode, site_id, parent_block_id, chocolate_id, size_band_id, color_id, stress_id, weight, length, width, height, status)
    values (cno, '3' || lpad(next_number('barcode_block')::text, 9, '0'), bl.site_id, bl.id, bl.chocolate_id,
            coalesce(nullif(o->>'size_band_id','')::uuid, band_for_height(jnum(o,'height'))), coalesce(nullif(o->>'color_id','')::uuid, white),
            coalesce(nullif(o->>'stress_id','')::uuid, t2), jnum(o,'weight'), jnum(o,'length'), jnum(o,'width'), jnum(o,'height'), 'available')
    returning id into cid;
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight, length, width, height, photo_id)
    values (jid, i.id, 'child_plate', 'block', cid, cno, jnum(o,'weight'), jnum(o,'length'), jnum(o,'width'), jnum(o,'height'), nullif(o->>'photo_id','')::uuid);
    res := jsonb_build_object('block_no', bl.block_no, 'child_no', cno);
  else raise exception 'MODE_MUST_BE_SEED_REMOVAL_OR_PLATE'; end if;
  perform app_event(null);
  update laser_job_inputs set status = 'received', received_at = p_at, mode = mode where id = i.id;
  perform floor_add_photos(p->'photos', bl.site_id, 'laser_job', jid, 'laser');
  perform laser_job_totals(jid, p_at);
  return res || jsonb_build_object('job_id', jid, 'loss', i.issue_weight - tot);
end $$;

-- ───────────────────────── cancel (supervisor/admin): unlock pending pieces ─────────────────────────
create or replace function laser_cancel(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare jid uuid := (p->>'job_id')::uuid; i laser_job_inputs; n int := 0;
begin
  if not has_role('admin','supervisor') then raise exception 'ONLY_SUPERVISOR_CAN_CANCEL'; end if;
  if nullif(p->>'reason','') is null then raise exception 'REASON_REQUIRED'; end if;
  perform app_event('laser_cancelled');
  for i in select * from laser_job_inputs where job_id = jid and status = 'pending' for update loop
    if i.piece_type = 'chocolate' then update chocolates set status = 'available' where id = i.piece_id and status = 'at_laser';
    else update blocks set status = 'available' where id = i.piece_id and status = 'at_laser'; end if;
    update laser_job_inputs set status = 'cancelled' where id = i.id; n := n + 1;
  end loop;
  perform app_event(null);
  if n = 0 then raise exception 'NOTHING_PENDING_TO_CANCEL'; end if;
  update laser_jobs set status = case when exists (select 1 from laser_job_inputs where job_id = jid and status = 'received') then 'received' else 'cancelled' end,
         cancel_reason = p->>'reason' where id = jid;
  return jsonb_build_object('cancelled', n);
end $$;

-- ───────────────────────── correct a received output (supervisor/admin, audited) ─────────────────────────
create or replace function laser_correct(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o laser_job_outputs;
begin
  if not has_role('admin','supervisor') then raise exception 'ONLY_SUPERVISOR_CAN_CORRECT'; end if;
  select * into o from laser_job_outputs where id = (p->>'output_id')::uuid for update;
  if o.id is null then raise exception 'UNKNOWN_OUTPUT'; end if;
  if nullif(p->>'reason','') is null then raise exception 'REASON_REQUIRED'; end if;
  update laser_job_outputs set weight = coalesce(jnum(p,'weight'), weight), length = coalesce(jnum(p,'length'), length),
         width = coalesce(jnum(p,'width'), width), height = coalesce(jnum(p,'height'), height) where id = o.id;
  perform app_event('corrected'); perform set_config('app.event_note', p->>'reason', true);
  if o.piece_type = 'block' then update blocks set weight = coalesce(jnum(p,'weight'), weight), length = coalesce(jnum(p,'length'), length),
         width = coalesce(jnum(p,'width'), width), height = coalesce(jnum(p,'height'), height) where id = o.piece_id;
  elsif o.piece_type = 'seed' then update seeds set weight = coalesce(jnum(p,'weight'), weight), length = coalesce(jnum(p,'length'), length),
         width = coalesce(jnum(p,'width'), width), height = coalesce(jnum(p,'height'), height) where id = o.piece_id;
  elsif o.piece_type = 'chocolate' then update chocolates set current_weight = coalesce(jnum(p,'weight'), current_weight), length = coalesce(jnum(p,'length'), length),
         width = coalesce(jnum(p,'width'), width), height = coalesce(jnum(p,'height'), height) where id = o.piece_id;
  end if;
  perform app_event(null); perform set_config('app.event_note', '', true);
  perform laser_job_totals(o.job_id, p_at);
  return jsonb_build_object('ok', true);
end $$;

-- ───────────────────────── department transfer (no processing) ─────────────────────────
create or replace function dept_transfer(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare tid uuid := (p->>'transfer_id')::uuid; site uuid := (current_device()).site_id; loc uuid := (p->>'to_location_id')::uuid; it jsonb; n int := 0; tno text;
        pno text; w numeric; st text;
begin
  if exists (select 1 from dept_transfers where id = tid) then return (select jsonb_build_object('transfer_no', transfer_no) from dept_transfers where id = tid); end if;
  if not exists (select 1 from stock_locations where id = loc and site_id = site) then raise exception 'LOCATION_NOT_ON_THIS_SITE'; end if;
  tno := 'DT/' || lpad(next_number('dept_transfer')::text, 4, '0');
  insert into dept_transfers(id, transfer_no, site_id, to_location_id, to_person, at, notes)
  values (tid, tno, site, loc, nullif(p->>'to_person','')::uuid, p_at, nullif(p->>'notes',''));
  perform app_event('transferred'); perform set_config('app.event_note', (select name from stock_locations where id = loc), true);
  for it in select value from jsonb_array_elements(coalesce(p->'pieces','[]'::jsonb)) loop
    n := n + 1;
    if it->>'piece_type' = 'seed' then update seeds set location_id = loc, updated_at = now() where id = (it->>'piece_id')::uuid and site_id = site returning seed_no, weight, status into pno, w, st;
    elsif it->>'piece_type' = 'block' then update blocks set location_id = loc where id = (it->>'piece_id')::uuid and site_id = site returning block_no, weight, status into pno, w, st;
    elsif it->>'piece_type' = 'chocolate' then update chocolates set location_id = loc where id = (it->>'piece_id')::uuid and site_id = site returning chocolate_no, current_weight, status into pno, w, st;
    else raise exception 'BAD_PIECE_TYPE'; end if;
    if pno is null then raise exception 'UNKNOWN_PIECE'; end if;
    if st in ('at_laser','in_batch','in_machine') then raise exception 'PIECE_IS_BUSY % (%)', pno, st; end if;
    -- location change alone does not fire the ledger trigger's "measured" rule; record the move explicitly
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, to_status, weight, site_id, note, person_id, device_id, ref_table, ref_id)
    values (it->>'piece_type', (it->>'piece_id')::uuid, pno, 'transferred', p_at, st, w, site, (select name from stock_locations where id = loc),
            current_person_id(), (current_device()).id, 'dept_transfers', tid);
    insert into dept_transfer_lines(transfer_id, piece_type, piece_id, piece_no, weight) values (tid, it->>'piece_type', (it->>'piece_id')::uuid, pno, w);
  end loop;
  perform app_event(null); perform set_config('app.event_note', '', true);
  if n = 0 then raise exception 'NO_PIECES'; end if;
  return jsonb_build_object('transfer_no', tno, 'pieces', n);
end $$;

-- ───────────────────────── sync dispatch (one place to add new kinds) ─────────────────────────
create or replace function sync_apply(p_kind text, p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  return case p_kind
    when 'checklist.start' then floor_checklist_start(p, p_at)
    when 'checklist.step'  then floor_checklist_step(p, p_at)
    when 'batch.load'      then floor_batch_load(p, p_at)
    when 'cycle.start'     then floor_cycle_start(p, p_at)
    when 'reading.add'     then floor_reading_add(p, p_at)
    when 'cycle.end'       then floor_cycle_end(p, p_at)
    when 'machine.down'    then floor_machine_down(p, p_at)
    when 'machine.up'      then floor_machine_up(p, p_at)
    when 'machine.photos'  then floor_machine_photos(p, p_at)
    when 'laser.issue'          then laser_issue(p, p_at)
    when 'laser.receive_facing' then laser_receive_facing(p, p_at)
    when 'laser.receive_pkt_chocolate' then laser_receive_pkt_chocolate(p, p_at)
    when 'laser.receive_pkt_block'     then laser_receive_pkt_block(p, p_at)
    when 'laser.cancel'         then laser_cancel(p, p_at)
    when 'laser.correct'        then laser_correct(p, p_at)
    when 'transfer.dept'        then dept_transfer(p, p_at)
    else null end;
end $$;

-- ───────────────────────── laser snapshot for phones (cached offline) ─────────────────────────
create or replace function laser_snapshot() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'server_time', now(),
    'pending', coalesce((select jsonb_agg(jsonb_build_object(
        'id', j.id, 'job_no', j.job_no, 'operation', j.operation, 'status', j.status, 'issued_at', j.issued_at,
        'to', coalesce((select name from people where id = j.issued_to_person), (select name from parties where id = j.issued_to_party)),
        'outside', j.issued_to_party is not null, 'challan_no', j.challan_no, 'input_weight', j.input_weight,
        'inputs', (select jsonb_agg(jsonb_build_object('id', i.id, 'piece_type', i.piece_type, 'piece_id', i.piece_id, 'piece_no', i.piece_no, 'status', i.status,
                     'code', coalesce((select short_code from blocks where id = i.piece_id), (select short_code from chocolates where id = i.piece_id)),
                     'weight', i.issue_weight, 'length', i.issue_length, 'width', i.issue_width, 'height', i.issue_height,
                     'has_seed', (select bl.seed_id is not null and not bl.seed_separated and bl.parent_block_id is null from blocks bl where bl.id = i.piece_id),
                     'seed', (select jsonb_build_object('seed_no', s.seed_no, 'weight', s.weight, 'length', s.length, 'width', s.width, 'height', s.height)
                              from blocks bl join seeds s on s.id = bl.seed_id where bl.id = i.piece_id and not bl.seed_separated and bl.parent_block_id is null),
                     'batch_no', (select bt.batch_no from chocolates ch join batches bt on bt.id = ch.batch_id where ch.id = i.piece_id),
                     'cells', (select jsonb_agg(jsonb_build_object('cell_no', bc.cell_no, 'piece_type', bc.piece_type,
                                  'piece_no', coalesce(bk.block_no, sd.seed_no), 'width', bc.start_width) order by bc.cell_no)
                               from chocolates ch join batch_cells bc on bc.batch_id = ch.batch_id
                               left join blocks bk on bk.id = bc.block_id left join seeds sd on sd.id = bc.seed_id where ch.id = i.piece_id)
                   ) order by i.piece_no) from laser_job_inputs i where i.job_id = j.id)
      ) order by j.issued_at)
      from laser_jobs j where j.status in ('issued','partly_received') and j.site_id in (select visible_site_ids())), '[]'::jsonb),
    'operators', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name) from people p
                  where p.active and p.deleted_at is null and p.role in ('laser','supervisor','admin','operator')
                    and (p.home_site_id = (current_device()).site_id or p.role = 'admin')), '[]'::jsonb),
    'parties', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from parties where kind = 'laser_party' and active), '[]'::jsonb),
    'chocolates', coalesce((select jsonb_agg(jsonb_build_array(ch.id, ch.chocolate_no, ch.barcode, coalesce(ch.current_weight, ch.weight), ch.length, ch.width, ch.height,
                    coalesce((select is_final from cycles where id = ch.origin_cycle_id), false), (select batch_no from batches where id = ch.batch_id), ch.short_code))
                  from chocolates ch where ch.status = 'available' and ch.site_id in (select visible_site_ids())), '[]'::jsonb),
    'locations', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name) order by l.name) from stock_locations l
                  where l.site_id = (current_device()).site_id), '[]'::jsonb),
    'alert_hours', coalesce((select (value #>> '{}')::numeric from settings where key = 'laser_pending_alert_hours'), 24),
    'bands', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'label', label, 'length', length, 'width', width, 'min', thickness_min, 'max', thickness_max) order by label)
                  from size_bands where active), '[]'::jsonb),
    'colors', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from colors), '[]'::jsonb),
    'stress', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from stress_types), '[]'::jsonb))
$$;

-- laser loss report (online): by operation, operator/party and piece type
create or replace function laser_loss_report(p_from date, p_to date) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'jobs', coalesce((select jsonb_agg(jsonb_build_object('job_no', j.job_no, 'operation', j.operation, 'status', j.status, 'issued_at', j.issued_at, 'received_at', j.received_at,
              'to', coalesce((select name from people where id = j.issued_to_person), (select name from parties where id = j.issued_to_party)),
              'outside', j.issued_to_party is not null, 'pieces', (select count(*) from laser_job_inputs where job_id = j.id and status <> 'cancelled'),
              'in', j.input_weight, 'out', j.output_weight, 'loss', j.loss_weight, 'loss_pct', j.loss_pct, 'charge', j.charge, 'challan_no', j.challan_no) order by j.issued_at desc)
            from laser_jobs j where j.site_id in (select visible_site_ids()) and j.issued_at::date between p_from and p_to and j.status <> 'cancelled'), '[]'::jsonb),
    'by_group', coalesce((select jsonb_agg(g) from (
        select jsonb_build_object('operation', j.operation, 'to', coalesce(pp.name, pa.name), 'piece_type', i.piece_type,
               'pieces', count(*), 'in', round(sum(i.issue_weight), 3),
               'out', round(sum((select coalesce(sum(o.weight), 0) from laser_job_outputs o where o.input_id = i.id)), 3)) g
        from laser_jobs j join laser_job_inputs i on i.job_id = j.id and i.status = 'received'
        left join people pp on pp.id = j.issued_to_person left join parties pa on pa.id = j.issued_to_party
        where j.site_id in (select visible_site_ids()) and j.issued_at::date between p_from and p_to
        group by j.operation, coalesce(pp.name, pa.name), i.piece_type) q), '[]'::jsonb))
$$;

revoke all on function laser_snapshot(), laser_loss_report(date, date) from public, anon;
grant execute on function laser_snapshot(), laser_loss_report(date, date) to authenticated;
revoke all on function laser_issue(jsonb, timestamptz), laser_receive_facing(jsonb, timestamptz), laser_receive_pkt_chocolate(jsonb, timestamptz),
  laser_receive_pkt_block(jsonb, timestamptz), laser_cancel(jsonb, timestamptz), laser_correct(jsonb, timestamptz), dept_transfer(jsonb, timestamptz),
  laser_job_totals(uuid, timestamptz), laser_input(uuid, uuid), next_block_no(text), next_child_no(text), sync_apply(text, jsonb, timestamptz)
  from public, anon, authenticated;

-- floor_pieces also returns available blocks (unchanged) — chocolates for laser come from laser_snapshot.

-- ───────────────────────── redefined for laser: cycle start (chocolate must be back from laser; faced height = start height), snapshot ('faced'), sync_push → sync_apply ─────────────────────────
create or replace function floor_cycle_start(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare st machine_state; m machines; b batches; cid uuid := (p->>'cycle_id')::uuid; cno int; prev cycles;
        itype text; ichoc uuid; faced_h numeric; v_start timestamptz := (p->>'start_at')::timestamptz; late text := nullif(p->>'late_start_reason','');
begin
  if exists (select 1 from cycles where id = cid) then return (select jsonb_build_object('cycle_id', id, 'cycle_no', cycle_no) from cycles where id = cid); end if;
  st := floor_machine((p->>'machine_id')::uuid);
  select * into m from machines where id = st.machine_id;
  select * into b from batches where id = coalesce(nullif(p->>'batch_id','')::uuid, st.batch_id);
  if b.id is null or b.machine_id <> m.id or b.status not in ('loaded','growing') then raise exception 'NO_ACTIVE_BATCH_ON_MACHINE'; end if;
  if st.state not in ('loaded','available') then raise exception 'START_NEEDS_LOADED_OR_AVAILABLE (machine is %)', st.state; end if;
  -- the 8-step cleaning checklist must be completed since the last cycle ended
  if st.checklist_run_id is null or not exists (select 1 from checklist_runs where id = st.checklist_run_id and status = 'completed') then
    raise exception 'CLEANING_CHECKLIST_NOT_COMPLETED';
  end if;
  if jsonb_array_length(coalesce(p->'photos','[]'::jsonb)) = 0 then raise exception 'PLOTTING_PHOTO_REQUIRED'; end if;
  if v_start > p_at + interval '5 minutes' then raise exception 'START_TIME_IN_THE_FUTURE'; end if;
  if p_at - v_start > interval '15 minutes' and late is null then late := 'Entered late'; end if;

  select * into prev from cycles where batch_id = b.id and status = 'completed' order by cycle_no desc limit 1;
  cno := coalesce(prev.cycle_no, 0) + 1;
  if prev.id is null then itype := 'batch';
  else
    if prev.is_final then raise exception 'BATCH_ALREADY_FINAL'; end if;
    itype := 'chocolate'; ichoc := prev.output_chocolate_id;
    if (select status from chocolates where id = ichoc) <> 'available' then
      raise exception 'CHOCOLATE_NOT_AVAILABLE (is %; receive it from the laser first)', (select status from chocolates where id = ichoc);
    end if;
    faced_h := (select ch.height from chocolates ch where ch.id = ichoc
                 and exists (select 1 from piece_events e where e.piece_id = ichoc and e.event_type = 'faced' and e.at >= prev.end_at));
    update chocolates set status = 'in_machine' where id = ichoc;
  end if;

  insert into cycles(id, batch_id, machine_id, site_id, cycle_no, run_no, input_type, input_chocolate_id,
                     start_at, start_entered_at, late_start_reason, start_remark, started_by)
  values (cid, b.id, m.id, m.site_id, cno, nullif(p->>'run_no',''), itype, ichoc, v_start, p_at, late, nullif(p->>'remark',''), current_person_id());

  -- start heights: given per cell (e.g. after facing), else previous final height, else the piece's loading height
  insert into cycle_cell_heights(cycle_id, cell_id, start_height)
  select cid, bc.id,
         coalesce((select jnum(h, 'start') from jsonb_array_elements(coalesce(p->'start_heights','[]'::jsonb)) h where (h->>'cell_no')::int = bc.cell_no limit 1),
                  faced_h,
                  (select ch.final_height from cycle_cell_heights ch where ch.cycle_id = prev.id and ch.cell_id = bc.id),
                  bc.start_height)
  from batch_cells bc where bc.batch_id = b.id;

  perform floor_add_photos(p->'photos', m.site_id, 'cycle', cid, 'plotting');
  update batches set status = 'growing' where id = b.id;
  perform floor_set_state(m.id, 'operational', v_start, b.id, cid, st.checklist_run_id);
  return jsonb_build_object('cycle_id', cid, 'cycle_no', cno, 'late_start_reason', late);
end $$;


create or replace function floor_snapshot() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'server_time', now(),
    'machines', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'code', m.code, 'site_id', m.site_id, 'capacity_kw', m.capacity_kw, 'area', a.name, 'area_sort', a.sort_order,
        'state', s.state, 'since', s.since, 'down_reason', s.down_reason, 'checklist_run_id', s.checklist_run_id,
        'checklist_done', (select coalesce(jsonb_agg(rs.step_no order by rs.step_no), '[]'::jsonb) from checklist_run_steps rs
                           join checklist_runs r on r.id = rs.run_id where r.id = s.checklist_run_id),
        'checklist_complete', (select r.status = 'completed' from checklist_runs r where r.id = s.checklist_run_id),
        'batch', (select jsonb_build_object('id', b.id, 'batch_no', b.batch_no, 'seed_size', b.seed_size, 'holder_size', b.holder_size,
                     'recipe', (select name from recipes where id = b.recipe_id), 'moly_stacking_text', b.moly_stacking_text, 'status', b.status,
                     'total_pieces', b.total_pieces, 'total_weight', b.total_weight,
                     'cells', (select jsonb_agg(jsonb_build_object('cell_no', bc.cell_no, 'row', bc.row, 'col', bc.col, 'piece_type', bc.piece_type,
                                 'piece_no', coalesce(sd.seed_no, bl.block_no), 'start_weight', bc.start_weight, 'start_width', bc.start_width,
                                 'start_height', bc.start_height) order by bc.cell_no)
                               from batch_cells bc left join seeds sd on sd.id = bc.seed_id left join blocks bl on bl.id = bc.block_id
                               where bc.batch_id = b.id),
                     'cycles_done', (select count(*) from cycles where batch_id = b.id and status = 'completed'),
                     'last_cycle', (select jsonb_build_object('cycle_no', lc.cycle_no, 'is_final', lc.is_final, 'end_at', lc.end_at,
                                       'chocolate', (select jsonb_build_object('chocolate_no', chocolate_no, 'weight', current_weight, 'length', length,
                                                     'width', width, 'height', height, 'status', status,
                                                     'faced', exists (select 1 from piece_events e where e.piece_id = lc.output_chocolate_id and e.event_type = 'faced' and e.at >= lc.end_at))
                                                   from chocolates where id = lc.output_chocolate_id),
                                       'final_heights', (select jsonb_object_agg(bc.cell_no::text, ch.final_height) from cycle_cell_heights ch
                                                          join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = lc.id))
                                    from cycles lc where lc.batch_id = b.id and lc.status = 'completed' order by lc.cycle_no desc limit 1))
                  from batches b where b.id = s.batch_id),
        'cycle', (select jsonb_build_object('id', c.id, 'cycle_no', c.cycle_no, 'run_no', c.run_no, 'start_at', c.start_at, 'input_type', c.input_type,
                     'start_heights', (select jsonb_object_agg(bc.cell_no::text, ch.start_height) from cycle_cell_heights ch
                                        join batch_cells bc on bc.id = ch.cell_id where ch.cycle_id = c.id),
                     'weight_entering', case when c.input_type = 'batch' then (select sum(start_weight) from batch_cells where batch_id = c.batch_id)
                                             else (select coalesce(current_weight, weight) from chocolates where id = c.input_chocolate_id) end)
                  from cycles c where c.id = s.cycle_id),
        'runs_this_month', (select count(*) from cycles c where c.machine_id = m.id
                              and date_trunc('month', c.start_at at time zone 'Asia/Kolkata') = date_trunc('month', now() at time zone 'Asia/Kolkata')),
        'last_reading', (select to_jsonb(r) - 'created_by' - 'updated_by' - 'device_id' - 'kodllin_id' - 'deleted_at'
                         from readings r where r.machine_id = m.id order by r.taken_at desc limit 1)
      ) order by m.sort_order, m.code)
      from machines m join machine_state s on s.machine_id = m.id left join areas a on a.id = m.area_id
      where m.deleted_at is null and m.site_id in (select visible_site_ids())), '[]'::jsonb),
    'recipes', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort_order) from recipes where deleted_at is null), '[]'::jsonb),
    'reasons', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'code', r.code,
                  'uses', (select count(*) from cycles c where c.end_reason_id = r.id and c.end_at > now() - interval '60 days')) order by r.name)
                from closure_reasons r where r.active), '[]'::jsonb),
    'checklist_steps', coalesce((select jsonb_agg(jsonb_build_object('step_no', cs.step_no, 'title', cs.title) order by cs.step_no)
                from checklist_steps cs join checklist_templates t on t.id = cs.template_id
                where t.name = 'Machine Cleaning' and t.active and (t.site_id = (current_device()).site_id or t.site_id is null)), '[]'::jsonb),
    'colors', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from colors), '[]'::jsonb),
    'stress', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'code', code) order by sort_order) from stress_types), '[]'::jsonb),
    'molies', coalesce((select jsonb_agg(jsonb_build_object('id', mo.id, 'moly_no', mo.moly_no, 'kind', t.kind, 'diameter', t.diameter,
                  'thickness', t.thickness, 'button', t.button_details, 'code', t.code) order by mo.moly_no)
                from molies mo left join moly_types t on t.id = mo.moly_type_id
                where mo.status = 'available' and mo.site_id in (select visible_site_ids())), '[]'::jsonb)
  )
$$;


create or replace function sync_push(p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d devices; it jsonb; prev sync_inbox; out jsonb := '[]'::jsonb; res jsonb; st text; err text; pid uuid; at timestamptz;
begin
  d := current_device();
  if d.id is null then raise exception 'NOT_A_DEVICE'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    select * into prev from sync_inbox where client_id = (it->>'client_id')::uuid;
    if prev.client_id is not null then
      out := out || jsonb_build_array(jsonb_build_object('client_id', prev.client_id, 'status', prev.status, 'result', prev.result, 'error', prev.error, 'replay', true));
      continue;
    end if;
    st := 'applied'; err := null; res := null;
    at := coalesce((it->>'device_time')::timestamptz, now());
    begin
      if it->>'kind' = 'person_session.open_offline' then
        if not exists (select 1 from people p where p.id = (it->'payload'->>'person_id')::uuid and p.active
                       and (p.home_site_id = d.site_id or p.role = 'admin'
                            or exists (select 1 from person_sites ps where ps.person_id = p.id and ps.site_id = d.site_id))) then
          raise exception 'PERSON_NOT_ALLOWED_ON_DEVICE';
        end if;
        insert into person_sessions(id, person_id, device_id, started_at, expires_at, offline_verified)
        values ((it->'payload'->>'session_id')::uuid, (it->'payload'->>'person_id')::uuid, d.id, at, at + interval '12 hours', true)
        on conflict (id) do nothing;
        res := jsonb_build_object('session_id', it->'payload'->>'session_id');
      elsif it->>'kind' = 'ping' then
        res := jsonb_build_object('pong', now());
      else
        -- every floor action needs the person who did it (a session of THIS device, valid at the time it happened)
        select s.person_id into pid from person_sessions s join people p on p.id = s.person_id
         where s.id = nullif(it->>'person_session_id','')::uuid and s.device_id = d.id and p.active
           and at between s.started_at - interval '5 minutes' and s.expires_at + interval '1 hour';
        if pid is null then raise exception 'NO_VALID_PERSON_SESSION'; end if;
        perform set_config('app.sync_person_id', pid::text, true);
        res := sync_apply(it->>'kind', it->'payload', at);
        if res is null then raise exception 'UNKNOWN_KIND %', it->>'kind'; end if;
        perform set_config('app.sync_person_id', '', true);
      end if;
    exception when others then
      st := 'conflict'; err := sqlerrm;
      perform set_config('app.sync_person_id', '', true);
    end;
    insert into sync_inbox(client_id, device_id, person_session_id, kind, payload, device_time, status, error, result)
    values ((it->>'client_id')::uuid, d.id, nullif(it->>'person_session_id','')::uuid, it->>'kind',
            coalesce(it->'payload','{}'::jsonb), at, st, err, res);
    out := out || jsonb_build_array(jsonb_build_object('client_id', it->>'client_id', 'status', st, 'result', res, 'error', err));
  end loop;
  return out;
end $$;

