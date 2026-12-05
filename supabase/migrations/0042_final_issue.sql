-- Pearl CVD · final cycle → finished pieces → issue to owner (owner 05-12-2026)
-- After the final cycle (about 6–7 mm) the chocolate is separated at the laser (remove DLC, sometimes facing). Each piece keeps its number and
-- becomes a finished piece. Its final details are recorded (weight, L × W × H, colour, stress, grade, note), then pieces are issued to an owner
-- (there can be several owners) with a numbered slip that can be printed. Backward compatible: new statuses / columns / tables / kinds only.

alter table seeds drop constraint if exists seeds_status_check;
alter table seeds add constraint seeds_status_check check (status in ('available','in_batch','at_laser','scrapped','consumed','finished','issued'));
alter table blocks drop constraint if exists blocks_status_check;
alter table blocks add constraint blocks_status_check check (status in ('available','in_batch','at_laser','scrapped','consumed','finished','issued'));
alter table seeds add column if not exists stress_id uuid references stress_types(id);
alter table seeds add column if not exists grade text, add column if not exists final_note text, add column if not exists final_at timestamptz;
alter table blocks add column if not exists grade text, add column if not exists final_note text, add column if not exists final_at timestamptz;

create table if not exists owner_issues (
  id uuid primary key default gen_random_uuid(),
  issue_no text not null unique,
  site_id uuid not null references sites(id),
  party_id uuid not null references parties(id),
  issued_at timestamptz not null default now(),
  issued_by uuid references people(id),
  received_by text,
  notes text,
  total_pieces int not null default 0,
  total_weight numeric(10,4),
  status text not null default 'issued' check (status in ('issued','cancelled'))
);
select app_std_table('owner_issues');
create table if not exists owner_issue_pieces (
  id uuid primary key default gen_random_uuid(),
  issue_id uuid not null references owner_issues(id) on delete cascade,
  piece_type text not null check (piece_type in ('seed','block')),
  piece_id uuid not null, piece_no text not null, code text,
  batch_id uuid references batches(id), batch_no text, cell_no int,
  weight numeric(10,4), length numeric(8,2), width numeric(8,2), height numeric(8,2),
  color text, stress text, grade text, note text,
  cycles int, start_height numeric(8,2),
  created_at timestamptz not null default now()
);
create index if not exists owner_issue_pieces_issue on owner_issue_pieces(issue_id);
create index if not exists owner_issue_pieces_piece on owner_issue_pieces(piece_id);
alter table owner_issues enable row level security;
alter table owner_issue_pieces enable row level security;
drop policy if exists owner_issues_read on owner_issues;
create policy owner_issues_read on owner_issues for select to authenticated using (site_id in (select visible_site_ids()));
drop policy if exists owner_issue_pieces_read on owner_issue_pieces;
create policy owner_issue_pieces_read on owner_issue_pieces for select to authenticated using (issue_id in (select id from owner_issues));

insert into permissions(code, label, grp, sort_order) values
  ('final.record', 'Record final piece details', 'Final', 40),
  ('owner.issue', 'Issue finished pieces to owner', 'Final', 41) on conflict (code) do nothing;
insert into role_permissions(role, code) select r::app_role, 'final.record' from unnest(array['admin','supervisor','laser']) r on conflict do nothing;
insert into role_permissions(role, code) select r::app_role, 'owner.issue' from unnest(array['admin','supervisor']) r on conflict do nothing;

-- a final cycle that ended as separate pieces: those pieces are finished (they no longer go back to stock as seeds)
create or replace function final_pieces_finished(p_cycle uuid) returns void language plpgsql security definer set search_path = public as $$
declare c cycles;
begin
  select * into c from cycles where id = p_cycle;
  if c.id is null or not c.is_final or c.output_type <> 'pieces' then return; end if;
  update seeds set status = 'finished' where status = 'available' and id in (select seed_id from batch_cells where batch_id = c.batch_id and held_at_cycle is null);
  update blocks set status = 'finished' where status = 'available' and id in (select block_id from batch_cells where batch_id = c.batch_id and held_at_cycle is null);
end $$;
revoke all on function final_pieces_finished(uuid) from public, anon, authenticated;

-- one finished piece as json (for the board and the slip)
create or replace function final_piece_json(bc batch_cells) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('cell_no', bc.cell_no, 'piece_type', bc.piece_type, 'piece_id', coalesce(bc.seed_id, bc.block_id),
    'piece_no', coalesce(s.seed_no, k.block_no), 'code', coalesce(s.short_code, k.short_code), 'status', coalesce(s.status, k.status),
    'weight', coalesce(s.weight, k.weight), 'length', coalesce(s.length, k.length), 'width', coalesce(s.width, k.width), 'height', coalesce(s.height, k.height),
    'color_id', coalesce(s.color_id, k.color_id), 'stress_id', coalesce(s.stress_id, k.stress_id), 'grade', coalesce(s.grade, k.grade),
    'note', coalesce(s.final_note, k.final_note), 'final_at', coalesce(s.final_at, k.final_at), 'start_height', bc.start_height,
    'issue_no', (select oi.issue_no from owner_issue_pieces op join owner_issues oi on oi.id = op.issue_id where op.piece_id = coalesce(bc.seed_id, bc.block_id) and oi.status = 'issued' order by oi.issued_at desc limit 1))
  from (select 1) one left join seeds s on s.id = bc.seed_id left join blocks k on k.id = bc.block_id
$$;
revoke all on function final_piece_json(batch_cells) from public, anon, authenticated;

-- the Final board: batches after their final cycle, owners, recent issue slips
create or replace function final_board() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (can('stock.view') or can('machines.view')) then raise exception 'NOT_ALLOWED: final pieces'; end if;
  return jsonb_build_object(
    'batches', coalesce((select jsonb_agg(x order by x->>'end_at' desc) from (
      select jsonb_build_object('batch_id', b.id, 'batch_no', b.batch_no, 'cycle_no', c.cycle_no, 'end_at', c.end_at, 'output', c.output_type,
        'machine', (select code from machines where id = c.machine_id),
        'chocolate', (select jsonb_build_object('id', ch.id, 'no', ch.chocolate_no, 'code', ch.short_code, 'status', ch.status, 'weight', ch.current_weight) from chocolates ch where ch.id = c.output_chocolate_id),
        'pieces', coalesce((select jsonb_agg(final_piece_json(bc) order by bc.cell_no) from batch_cells bc where bc.batch_id = b.id and bc.held_at_cycle is null), '[]'::jsonb)) x
      from batches b
      cross join lateral (select * from cycles c where c.batch_id = b.id and c.status = 'completed' order by c.cycle_no desc limit 1) c
      where b.deleted_at is null and b.site_id in (select visible_site_ids()) and c.is_final
        and (exists (select 1 from batch_cells bc left join seeds s on s.id = bc.seed_id left join blocks k on k.id = bc.block_id
                      where bc.batch_id = b.id and bc.held_at_cycle is null and coalesce(s.status, k.status) = 'finished')
             or (c.end_at > now() - interval '45 days' and (exists (select 1 from chocolates ch where ch.id = c.output_chocolate_id and ch.status in ('available','at_laser'))
                  or exists (select 1 from owner_issue_pieces op join owner_issues oi on oi.id = op.issue_id where op.batch_id = b.id and oi.issued_at > now() - interval '7 days'))))) z), '[]'::jsonb),
    'owners', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from parties where kind = 'owner' and active and deleted_at is null), '[]'::jsonb),
    'colors', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort_order) from colors), '[]'::jsonb),
    'stresses', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by sort_order) from stress_types), '[]'::jsonb),
    'issues', coalesce((select jsonb_agg(x order by x->>'issued_at' desc) from (
      select jsonb_build_object('id', oi.id, 'issue_no', oi.issue_no, 'owner', p.name, 'issued_at', oi.issued_at, 'pieces', oi.total_pieces, 'weight', oi.total_weight, 'status', oi.status) x
      from owner_issues oi join parties p on p.id = oi.party_id where oi.site_id in (select visible_site_ids()) order by oi.issued_at desc limit 30) z), '[]'::jsonb));
end $$;
revoke all on function final_board() from public, anon;
grant execute on function final_board() to authenticated;

-- action final.details { batch_id, rows: [{ cell_no, weight, length, width, height, color_id, stress_id, grade, note }] }
create or replace function final_details(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare b batches; r jsonb; bc batch_cells; st text; n int := 0;
begin
  select * into b from batches where id = (p->>'batch_id')::uuid and deleted_at is null;
  if b.id is null or b.site_id not in (select visible_site_ids()) then raise exception 'UNKNOWN_BATCH'; end if;
  for r in select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) loop
    select * into bc from batch_cells where batch_id = b.id and cell_no = (r->>'cell_no')::int and held_at_cycle is null;
    if bc.id is null then raise exception 'UNKNOWN_PIECE cell %', r->>'cell_no'; end if;
    st := coalesce((select status from seeds where id = bc.seed_id), (select status from blocks where id = bc.block_id));
    if st <> 'finished' then raise exception 'PIECE_NOT_FINISHED cell % (%)', bc.cell_no, st; end if;
    if coalesce(jnum(r, 'weight'), 0) <= 0 then raise exception 'WEIGHT_REQUIRED cell %', bc.cell_no; end if;
    if coalesce(jnum(r, 'height'), 0) <= 0 then raise exception 'HEIGHT_REQUIRED cell %', bc.cell_no; end if;
    if bc.seed_id is not null then
      update seeds set weight = jnum(r, 'weight'), length = coalesce(jnum(r, 'length'), length), width = coalesce(jnum(r, 'width'), width), height = jnum(r, 'height'),
             color_id = coalesce(nullif(r->>'color_id', '')::uuid, color_id), stress_id = coalesce(nullif(r->>'stress_id', '')::uuid, stress_id),
             grade = nullif(trim(r->>'grade'), ''), final_note = nullif(trim(r->>'note'), ''), final_at = p_at where id = bc.seed_id;
    else
      update blocks set weight = jnum(r, 'weight'), length = coalesce(jnum(r, 'length'), length), width = coalesce(jnum(r, 'width'), width), height = jnum(r, 'height'),
             color_id = coalesce(nullif(r->>'color_id', '')::uuid, color_id), stress_id = coalesce(nullif(r->>'stress_id', '')::uuid, stress_id),
             grade = nullif(trim(r->>'grade'), ''), final_note = nullif(trim(r->>'note'), ''), final_at = p_at where id = bc.block_id;
    end if;
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, weight, height, batch_id, site_id, note, person_id)
    values (bc.piece_type, coalesce(bc.seed_id, bc.block_id), coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id)),
            'final_details', p_at, jnum(r, 'weight'), jnum(r, 'height'), b.id, b.site_id,
            concat_ws(' · ', nullif(concat_ws(' × ', jnum(r, 'length'), jnum(r, 'width'), jnum(r, 'height')), ''), nullif(trim(r->>'grade'), ''), nullif(trim(r->>'note'), '')), current_person_id());
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'NO_PIECES'; end if;
  return jsonb_build_object('batch_id', b.id, 'pieces', n);
end $$;
revoke all on function final_details(jsonb, timestamptz) from public, anon, authenticated;

-- action owner.issue { issue_id, party_id | owner_name, received_by, notes, pieces: [{ piece_type, piece_id }] }
create or replace function owner_issue(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare iid uuid := (p->>'issue_id')::uuid; pid uuid := nullif(p->>'party_id', '')::uuid; oname text := nullif(trim(p->>'owner_name'), '');
        x jsonb; s seeds; k blocks; bc batch_cells; site uuid; ino text; n int := 0; w numeric := 0; ptype text; pc uuid;
begin
  if exists (select 1 from owner_issues where id = iid) then return jsonb_build_object('issue_id', iid, 'issue_no', (select issue_no from owner_issues where id = iid)); end if;
  if pid is null and oname is not null then
    select id into pid from parties where kind = 'owner' and lower(name) = lower(oname) and deleted_at is null limit 1;
    if pid is null then insert into parties(name, kind) values (oname, 'owner') returning id into pid; end if;
  end if;
  if pid is null or not exists (select 1 from parties where id = pid and kind = 'owner') then raise exception 'OWNER_REQUIRED'; end if;
  if jsonb_array_length(coalesce(p->'pieces', '[]'::jsonb)) = 0 then raise exception 'NO_PIECES'; end if;
  site := coalesce((select home_site_id from people where id = current_person_id()), (select id from sites where code = 'MASMA'));
  ino := 'OI/' || lpad(next_number('owner_issue')::text, 4, '0');
  insert into owner_issues(id, issue_no, site_id, party_id, issued_at, issued_by, received_by, notes)
  values (iid, ino, site, pid, p_at, current_person_id(), nullif(trim(p->>'received_by'), ''), nullif(trim(p->>'notes'), ''));
  for x in select value from jsonb_array_elements(p->'pieces') loop
    ptype := x->>'piece_type'; pc := (x->>'piece_id')::uuid; s := null; k := null;
    if ptype = 'seed' then select * into s from seeds where id = pc for update; else select * into k from blocks where id = pc for update; end if;
    if coalesce(s.status, k.status) is distinct from 'finished' then raise exception 'PIECE_NOT_READY % (%)', coalesce(s.seed_no, k.block_no, pc::text), coalesce(s.status, k.status); end if;
    if coalesce(s.final_at, k.final_at) is null then raise exception 'FINAL_DETAILS_MISSING %', coalesce(s.seed_no, k.block_no); end if;
    select * into bc from batch_cells where (seed_id = pc or block_id = pc) and held_at_cycle is null order by created_at desc limit 1;
    insert into owner_issue_pieces(issue_id, piece_type, piece_id, piece_no, code, batch_id, batch_no, cell_no, weight, length, width, height, color, stress, grade, note, cycles, start_height)
    values (iid, ptype, pc, coalesce(s.seed_no, k.block_no), coalesce(s.short_code, k.short_code), bc.batch_id, (select batch_no from batches where id = bc.batch_id), bc.cell_no,
            coalesce(s.weight, k.weight), coalesce(s.length, k.length), coalesce(s.width, k.width), coalesce(s.height, k.height),
            (select name from colors where id = coalesce(s.color_id, k.color_id)), (select name from stress_types where id = coalesce(s.stress_id, k.stress_id)),
            coalesce(s.grade, k.grade), coalesce(s.final_note, k.final_note),
            (select count(*) from cycles where batch_id = bc.batch_id and status = 'completed'), bc.start_height);
    if ptype = 'seed' then update seeds set status = 'issued' where id = pc; else update blocks set status = 'issued' where id = pc; end if;
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, from_status, to_status, weight, height, batch_id, site_id, note, person_id, ref_table, ref_id)
    values (ptype, pc, coalesce(s.seed_no, k.block_no), 'issued_to_owner', p_at, 'finished', 'issued', coalesce(s.weight, k.weight), coalesce(s.height, k.height), bc.batch_id, site,
            ino || ' · ' || (select name from parties where id = pid), current_person_id(), 'owner_issue', iid);
    n := n + 1; w := w + coalesce(s.weight, k.weight, 0);
  end loop;
  update owner_issues set total_pieces = n, total_weight = w where id = iid;
  return jsonb_build_object('issue_id', iid, 'issue_no', ino, 'pieces', n, 'weight', w);
end $$;
revoke all on function owner_issue(jsonb, timestamptz) from public, anon, authenticated;

-- the printable slip
create or replace function owner_issue_slip(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare oi owner_issues;
begin
  if not (can('stock.view') or can('machines.view')) then raise exception 'NOT_ALLOWED: issue slip'; end if;
  select * into oi from owner_issues where id = p_id and site_id in (select visible_site_ids());
  if oi.id is null then return null; end if;
  return jsonb_build_object('id', oi.id, 'issue_no', oi.issue_no, 'issued_at', oi.issued_at, 'status', oi.status, 'received_by', oi.received_by, 'notes', oi.notes,
    'pieces_count', oi.total_pieces, 'weight', oi.total_weight,
    'owner', (select jsonb_build_object('name', name, 'mobile', mobile, 'address', address, 'gstin', gstin) from parties where id = oi.party_id),
    'issued_by', (select name from people where id = oi.issued_by),
    'site', (select jsonb_build_object('name', st.name, 'company', co.legal_name, 'address', co.address, 'gstin', co.gstin) from sites st left join companies co on co.id = st.company_id where st.id = oi.site_id),
    'pieces', coalesce((select jsonb_agg(to_jsonb(op) - 'issue_id' - 'created_at' order by op.batch_no, op.cell_no) from owner_issue_pieces op where op.issue_id = oi.id), '[]'::jsonb));
end $$;
revoke all on function owner_issue_slip(uuid) from public, anon;
grant execute on function owner_issue_slip(uuid) to authenticated;

-- laser: a final chocolate can now be separated too; its pieces become finished
create or replace function laser_receive_separate(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare jid uuid := (p->>'job_id')::uuid; i laser_job_inputs; ch chocolates; c cycles; bc batch_cells; r jsonb;
        tw numeric := jnum(p, 'total_weight'); allw boolean := true; sumw numeric := 0; n int := 0; nheld int := 0; pno text; pid uuid; site uuid;
begin
  i := laser_input(jid, (p->>'input_id')::uuid);
  if i.piece_type <> 'chocolate' then raise exception 'NOT_A_CHOCOLATE %', i.piece_no; end if;
  select * into ch from chocolates where id = i.piece_id for update;
  select * into c from cycles where id = ch.origin_cycle_id;
  if c.id is null then raise exception 'CHOCOLATE_HAS_NO_CYCLE %', ch.chocolate_no; end if;
  site := (select site_id from laser_jobs where id = jid);
  for bc in select * from batch_cells where batch_id = ch.batch_id and held_at_cycle is null order by cell_no loop
    r := (select value from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) where (value->>'cell_no')::int = bc.cell_no limit 1);
    pid := coalesce(bc.seed_id, bc.block_id);
    pno := coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id));
    if r is null then raise exception 'HEIGHT_REQUIRED cell % (%)', bc.cell_no, pno; end if;
    if coalesce((r->>'hold')::boolean, false) then
      update batch_cells set held_at_cycle = c.cycle_no + 1, hold_reason = coalesce(nullif(r->>'reason', ''), 'Held at laser') where id = bc.id;
      nheld := nheld + 1;
    elsif coalesce(jnum(r, 'height'), 0) <= 0 then raise exception 'HEIGHT_REQUIRED cell % (%)', bc.cell_no, pno;
    end if;
    if jnum(r, 'weight') is null then allw := false; else sumw := sumw + jnum(r, 'weight'); end if;
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, cell_no, weight, height)
    values (jid, i.id, 'cell_piece', bc.piece_type, pid, pno, bc.cell_no, jnum(r, 'weight'), jnum(r, 'height'));
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, weight, height, batch_id, cycle_id, site_id, note, person_id, ref_table, ref_id)
    values (bc.piece_type, pid, pno, case when coalesce((r->>'hold')::boolean, false) then 'held' else 'separated' end, p_at, jnum(r, 'weight'), jnum(r, 'height'),
            ch.batch_id, c.id, site, case when coalesce((r->>'hold')::boolean, false) then 'Held at laser: ' || coalesce(nullif(r->>'reason', ''), '-')
                                     else 'Separated at laser from ' || ch.chocolate_no || ', keeps its number' end, current_person_id(), 'laser_job', jid);
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'NO_PIECES'; end if;
  if allw then tw := coalesce(tw, sumw); end if;
  if tw is null or tw <= 0 then raise exception 'TOTAL_WEIGHT_REQUIRED (weigh all pieces together)'; end if;
  if tw > coalesce(i.issue_weight, tw) then raise exception 'WEIGHT_CANNOT_GROW (% > % ct)', tw, i.issue_weight; end if;
  if not allw then   -- the total is the laser output (per-piece weights not taken)
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight)
    values (jid, i.id, 'cell_piece', 'chocolate', ch.id, ch.chocolate_no, tw);
  end if;
  update chocolates set status = 'consumed', current_weight = 0 where id = ch.id;
  insert into piece_events(piece_type, piece_id, piece_no, event_type, at, from_status, to_status, weight, batch_id, cycle_id, site_id, note, person_id, ref_table, ref_id)
  values ('chocolate', ch.id, ch.chocolate_no, 'separated', p_at, 'at_laser', 'consumed', tw, ch.batch_id, c.id, site, n || ' pieces, each keeps its number', current_person_id(), 'laser_job', jid);
  update cycles set output_type = 'pieces', output_weight = tw where id = c.id;
  update batches set total_pieces = (select count(*) from batch_cells where batch_id = ch.batch_id and held_at_cycle is null) where id = ch.batch_id;
  if c.is_final then   -- after the final cycle the separated pieces are finished diamonds (owner 05-12-2026): ready for final details and issue to owner
    update seeds s set status = 'finished', height = coalesce(o.height, s.height), weight = coalesce(o.weight, s.weight)
      from laser_job_outputs o where o.job_id = jid and o.input_id = i.id and o.role = 'cell_piece' and o.piece_type = 'seed' and o.piece_id = s.id
       and s.id in (select seed_id from batch_cells where batch_id = ch.batch_id and held_at_cycle is null);
    update blocks k set status = 'finished', height = coalesce(o.height, k.height), weight = coalesce(o.weight, k.weight)
      from laser_job_outputs o where o.job_id = jid and o.input_id = i.id and o.role = 'cell_piece' and o.piece_type = 'block' and o.piece_id = k.id
       and k.id in (select block_id from batch_cells where batch_id = ch.batch_id and held_at_cycle is null);
  end if;
  update laser_job_inputs set status = 'received', received_at = p_at, mode = 'separate' where id = i.id;
  perform floor_add_photos(p->'photos', site, 'laser_job', jid, 'laser');
  perform laser_job_totals(jid, p_at);
  return jsonb_build_object('job_id', jid, 'pieces', n - nheld, 'held', nheld, 'weight', tw);
end $$;
revoke all on function laser_receive_separate(jsonb, timestamptz) from public, anon, authenticated;


create or replace function sync_required_permission(p_kind text) returns text language sql immutable as $$
  select case p_kind
    when 'checklist.start' then 'floor.checklist' when 'checklist.step' then 'floor.checklist'
    when 'batch.load' then 'floor.load_batch' when 'cycle.start' then 'floor.start_cycle' when 'cycle.end' then 'floor.end_cycle'
    when 'reading.add' then 'floor.reading' when 'machine.down' then 'floor.machine_status' when 'machine.up' then 'floor.machine_status'
    when 'machine.photos' then 'floor.photos'
    when 'laser.issue' then 'laser.issue' when 'laser.receive_facing' then 'laser.receive' when 'laser.receive_pkt_chocolate' then 'laser.receive'
    when 'laser.receive_pkt_block' then 'laser.receive' when 'laser.receive_separate' then 'laser.receive'
    when 'laser.cancel' then 'laser.supervise' when 'laser.correct' then 'laser.supervise'
    when 'transfer.dept' then 'transfer.dept' when 'utility.add' then 'utility.entry'
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work'
    when 'hold.release' then 'hold.manage'
    when 'final.details' then 'final.record' when 'owner.issue' then 'owner.issue' end $$;

create or replace function sync_apply_core(p_kind text, p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if p_kind = 'utility.add' then return utility_add(p, p_at); end if;
  if p_kind = 'laser.receive_separate' then return laser_receive_separate(p, p_at); end if;
  if p_kind = 'polish.issue' then return polish_issue(p, p_at); end if;
  if p_kind = 'polish.receive' then return polish_receive(p, p_at); end if;
  if p_kind = 'hold.release' then return hold_release(p, p_at); end if;
  if p_kind = 'final.details' then return final_details(p, p_at); end if;
  if p_kind = 'owner.issue' then return owner_issue(p, p_at); end if;
  r := sync_apply_floor(p_kind, p, p_at);
  if p_kind = 'cycle.end' and coalesce((p->>'is_final')::boolean, false) and r ? 'cycle_id' then perform final_pieces_finished((r->>'cycle_id')::uuid); end if;
  return r;
end $$;
revoke all on function sync_apply_core(text, jsonb, timestamptz) from public, anon, authenticated;
