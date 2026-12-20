-- Pre-launch polish (owner 20-12-2026). Additive only: one nullable-safe column, four new functions, two kinds registered.
--  · cycle.reopen  — an early shut down (no result yet) is resumed as the SAME cycle: the shut-down segment is kept as a stop
--                    (downtime between segments never counts), shutdown_at is cleared, the operator then does prep + Resume methane.
--  · cycle_feed    — read-only Run Feed data for one cycle: SOP stages (+ signer), leak tests with laps, methane segments, admin overrides.
--  · packet.split  — a partial issue from a packet: the issued pieces take the next letter (-A, -C …), the packet keeps the one after (-B, -D …).
--  · packet_codes  — what a packet's self-decoding code is made of: machine, run, cycle, trial, parent chocolate, split letters.
-- Re-runnable: create or replace / if not exists; the two registrations check before they change a function.

alter table storage_boxes add column if not exists split_seq int not null default 0;

create or replace function cycle_reopen(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c cycles := sop_cycle(p); v_reason text;
begin
  if c.id is null then raise exception 'CYCLE_NOT_FOUND'; end if;
  if c.status <> 'running' then raise exception 'RESULT_ALREADY_MADE (the cycle is closed; load the batch as a new cycle)'; end if;
  if c.shutdown_at is null then return jsonb_build_object('cycle_id', c.id, 'already', true); end if;
  select name into v_reason from closure_reasons where id = c.shutdown_reason_id;
  -- the shut-down segment becomes a stop, so a later shut-down edit never moves it; the reason + remark stay on it
  update cycle_segments set end_reason = 'stop',
         note = concat_ws(' · ', 'Shut down' || coalesce(': ' || v_reason, ''), nullif(trim(c.shutdown_note), ''), 'resumed same cycle (no result)' || coalesce(': ' || nullif(trim(p->>'note'), ''), ''))
   where cycle_id = c.id and end_reason = 'shutdown';
  update cycles set shutdown_at = null, shutdown_reason_id = null, shutdown_note = null, shutdown_by = null where id = c.id;
  return jsonb_build_object('cycle_id', c.id, 'reopened', true, 'was_shutdown_at', c.shutdown_at);
end $$;
revoke all on function cycle_reopen(jsonb, timestamptz) from public, anon, authenticated;

create or replace function cycle_feed(p_cycle uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when c.id is null or not (c.site_id = any(array(select visible_site_ids()))) then null else jsonb_build_object(
    'stages', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'stage', s.stage, 'result', s.result, 'data', s.data, 'note', s.note, 'at', s.at, 'by', pe.name) order by s.at)
      from cycle_stages s left join people pe on pe.id = s.person_id
      where s.deleted_at is null and (s.cycle_id = c.id or (s.cycle_id is null and s.machine_id = c.machine_id and s.at between c.start_at - interval '48 hours' and c.start_at))), '[]'::jsonb),
    'leaks', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'phase', t.phase, 'result', t.result, 'start_torr', t.start_torr, 'end_torr', t.end_torr, 'laps', t.laps,
        'total_s', t.total_s, 'note', t.note, 'at', t.at, 'by', pe.name) order by t.at)
      from cycle_leak_tests t left join people pe on pe.id = t.person_id
      where t.deleted_at is null and (t.cycle_id = c.id or (t.cycle_id is null and t.phase = 'pre' and t.machine_id = c.machine_id and t.at between c.start_at - interval '48 hours' and c.start_at))), '[]'::jsonb),
    'segments', coalesce((select jsonb_agg(jsonb_build_object('seq', g.seq, 'start_at', g.start_at, 'end_at', g.end_at, 'end_reason', g.end_reason, 'note', g.note, 'resume_note', g.resume_note, 'by', pe.name) order by g.seq)
      from cycle_segments g left join people pe on pe.id = g.person_id where g.cycle_id = c.id and g.deleted_at is null), '[]'::jsonb),
    'overrides', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'field', o.field, 'old_value', o.old_value, 'new_value', o.new_value, 'reason', o.reason, 'at', o.at, 'by', pe.name) order by o.at)
      from admin_overrides o left join people pe on pe.id = o.person_id where o.cycle_id = c.id), '[]'::jsonb)) end
  from (select null) x left join cycles c on c.id = p_cycle $$;
revoke all on function cycle_feed(uuid) from public, anon;
grant execute on function cycle_feed(uuid) to authenticated;

-- partial issue from a packet: expect_seq makes a retry harmless (only the first send moves the letters on)
create or replace function packet_split(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b storage_boxes; v_expect int := coalesce((p->>'expect_seq')::int, -1);
begin
  select * into b from storage_boxes where id = (p->>'box_id')::uuid;
  if b.id is null then raise exception 'UNKNOWN_BOX'; end if;
  if b.purpose <> 'packet' then raise exception 'NOT_A_PACKET %', b.box_no; end if;
  if b.split_seq = v_expect then update storage_boxes set split_seq = split_seq + 1 where id = b.id returning * into b;
  else return jsonb_build_object('box_id', b.id, 'split_seq', b.split_seq, 'already', true); end if;
  return jsonb_build_object('box_id', b.id, 'box_no', b.box_no, 'split_seq', b.split_seq);
end $$;
revoke all on function packet_split(jsonb, timestamptz) from public, anon, authenticated;

-- what the code PK · PE04-DEC01 · C2-B is made of, per packet (the blocks inside now, else the ones that were in it last)
create or replace function packet_codes(p_ids uuid[]) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(sb.id::text, jsonb_build_object('box_no', sb.box_no, 'split_seq', sb.split_seq, 'name', sb.name,
      'machine', o.machine, 'run', o.run, 'cycle', o.cycle_no, 'trial', coalesce(o.is_trial, false), 'chocolate', o.chocolate)), '{}'::jsonb)
  from storage_boxes sb
  left join lateral (
    select mm.code machine, bt.ident_run run, cy.cycle_no, bt.is_trial, coalesce(ch.short_code, ch.chocolate_no) chocolate
      from blocks k left join chocolates ch on ch.id = k.chocolate_id left join cycles cy on cy.id = ch.origin_cycle_id
      left join batches bt on bt.id = coalesce(ch.batch_id, cy.batch_id) left join machines mm on mm.id = coalesce(bt.ident_machine_id, cy.machine_id)
     where (k.box_id = sb.id or (k.last_box_id = sb.id and not exists (select 1 from blocks z where z.box_id = sb.id))) and k.deleted_at is null
     group by mm.code, bt.ident_run, cy.cycle_no, bt.is_trial, ch.short_code, ch.chocolate_no order by count(*) desc limit 1) o on true
  where sb.id = any(p_ids) and sb.site_id = any(array(select visible_site_ids())) $$;
revoke all on function packet_codes(uuid[]) from public, anon;
grant execute on function packet_codes(uuid[]) to authenticated;

-- the latest cycle RESULT photo of batches / chocolates (owner 20-12-2026: /batches cards and laser job cards show the lot as it came out)
create or replace function result_thumbs(p_batches uuid[] default '{}', p_chocolates uuid[] default '{}') returns jsonb
language sql stable security definer set search_path = public as $$
  with k as (
    select b.id, b.id as batch_id from batches b where b.id = any(coalesce(p_batches, '{}')) and b.site_id = any(array(select visible_site_ids()))
    union all
    select c.id, c.batch_id from chocolates c where c.id = any(coalesce(p_chocolates, '{}')) and c.site_id = any(array(select visible_site_ids())))
  select coalesce(jsonb_object_agg(x.id::text, jsonb_build_object('path', x.storage_path, 'cycle_no', x.cycle_no, 'taken_at', x.taken_at)), '{}'::jsonb)
  from (select distinct on (k.id) k.id, ph.storage_path, cy.cycle_no, ph.taken_at
          from k join cycles cy on cy.batch_id = k.batch_id and cy.deleted_at is null
          join photos ph on ph.entity_type = 'cycle' and ph.entity_id = cy.id and ph.kind = 'result' and ph.deleted_at is null
         order by k.id, cy.cycle_no desc, ph.taken_at asc) x $$;
revoke all on function result_thumbs(uuid[], uuid[]) from public, anon;
grant execute on function result_thumbs(uuid[], uuid[]) to authenticated;

-- the rest of these two functions is as live; only the lines below are added
do $$ declare d text; n text; begin
  d := pg_get_functiondef('sync_required_permission(text)'::regprocedure);
  if position('cycle.reopen' in d) = 0 then
    n := replace(d, 'when ''cycle.resume'' then ''floor.end_cycle''', 'when ''cycle.resume'' then ''floor.end_cycle'' when ''cycle.reopen'' then ''floor.end_cycle'' when ''packet.split'' then ''stock.view''');
    if n = d then raise exception 'sync_required_permission: cycle.resume line not found'; end if; execute n; end if;

  d := pg_get_functiondef('sync_apply_core(text, jsonb, timestamptz)'::regprocedure);
  if position('cycle.reopen' in d) = 0 then
    n := replace(d, '  if p_kind = ''cycle.resume'' then return cycle_resume(p, p_at); end if;',
      '  if p_kind = ''cycle.resume'' then return cycle_resume(p, p_at); end if;' || chr(10)
      || '  if p_kind = ''cycle.reopen'' then return cycle_reopen(p, p_at); end if;' || chr(10)
      || '  if p_kind = ''packet.split'' then return packet_split(p, p_at); end if;');
    if n = d then raise exception 'sync_apply_core: cycle.resume line not found'; end if; execute n; end if;
end $$;
