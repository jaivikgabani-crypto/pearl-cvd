-- 0195 (owner 29-12-2026): an Admin (never the owner) corrects a Pause or Resume methane time before the Result is saved, the same way
-- as the shut-down time (0189): admin_override kind 'pause_at' / 'resume_at' with a segment number, a reason, the old and new value in
-- admin_overrides, and a before / after row in audit_log (cycle_segments has no audit trigger of its own). The hours follow by themselves
-- (they are summed from the segments).
--  · a pause is the end of a methane segment that ended by 'stop'; its resume is the start of the next segment
--  · order kept: segment start < pause < resume < the end of the resumed stretch (next pause, shut down or now); never in the future
--  · the shut-down edit may no longer go before a pause (it was only checked against the last resume)
-- Functions and one check constraint; no table or row changes. Safe to run again. Run it before the app of this PR.
set local lock_timeout = '10s';

alter table public.admin_overrides drop constraint if exists admin_overrides_kind_check;
alter table public.admin_overrides add constraint admin_overrides_kind_check check (kind in ('start_at', 'shutdown_at', 'skip_step', 'backlog', 'polish_unfaced', 'handover_receipt', 'result_edit', 'final_approval', 'laser_entry', 'polish_entry', 'fix_pieces', 'fix_moly', 'fix_batch_name', 'fix_batch_moly', 'fix_cycle_no', 'cancel_start', 'cancel_batch', 'cancel_laser', 'cancel_polish', 'pause_at', 'resume_at'));

-- only called by admin_override (which has already checked the role and the reason)
create or replace function public.admin_pause_edit(p_cycle uuid, p_kind text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c cycles; seg cycle_segments; nx cycle_segments; v_new timestamptz := nullif(p->>'value', '')::timestamptz; v_old timestamptz; touched uuid; was jsonb;
begin
  select * into c from cycles where id = p_cycle for update;   -- two edits of one run go one after the other
  if c.id is null then raise exception 'CYCLE_NOT_FOUND'; end if;
  if c.status <> 'running' then raise exception 'RESULT_SAVED (the result is saved: the pause and resume times are closed)'; end if;
  select * into seg from cycle_segments where cycle_id = c.id and seq = (p->>'segment')::int and end_reason = 'stop' and end_at is not null and deleted_at is null;
  if seg.id is null then raise exception 'PAUSE_NOT_FOUND'; end if;
  select * into nx from cycle_segments where cycle_id = c.id and seq > seg.seq and deleted_at is null order by seq limit 1;
  if v_new is null then raise exception 'TIME_REQUIRED'; end if;
  if v_new > now() then raise exception 'TIME_IN_FUTURE'; end if;
  if p_kind = 'pause_at' then
    v_old := seg.end_at;
    if v_new <= seg.start_at then raise exception 'PAUSE_BEFORE_START (the pause must be after methane was started or resumed)'; end if;
    if nx.id is not null and v_new >= nx.start_at then raise exception 'PAUSE_AFTER_RESUME (the pause must be before methane was resumed)'; end if;
    if c.shutdown_at is not null and v_new >= c.shutdown_at then raise exception 'PAUSE_AFTER_SHUTDOWN'; end if;
    touched := seg.id; was := to_jsonb(seg);
    update cycle_segments set end_at = v_new where id = seg.id;
  else
    if nx.id is null then raise exception 'NOT_RESUMED (methane was not resumed after this pause)'; end if;
    v_old := nx.start_at;
    if v_new <= seg.end_at then raise exception 'RESUME_BEFORE_PAUSE (the resume must be after the pause)'; end if;
    if nx.end_at is not null and v_new >= nx.end_at then raise exception 'RESUME_AFTER_END (the resume must be before the next pause or the shut down)'; end if;
    if c.shutdown_at is not null and v_new >= c.shutdown_at then raise exception 'RESUME_AFTER_SHUTDOWN'; end if;
    touched := nx.id; was := to_jsonb(nx);
    update cycle_segments set start_at = v_new where id = nx.id;
  end if;
  insert into audit_log(table_name, row_id, action, person_id, device_id, before, after)
  select 'cycle_segments', s.id, 'UPDATE', current_person_id(), (current_device()).id, was, to_jsonb(s) || jsonb_build_object('reason', trim(p->>'reason'))
    from cycle_segments s where s.id = touched;
  return jsonb_build_object('old', v_old, 'new', v_new, 'field', case p_kind when 'pause_at' then 'pause:' else 'resume:' end || seg.seq);
end $$;
revoke all on function public.admin_pause_edit(uuid, text, jsonb) from public, anon, authenticated;

create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0195: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch('public.admin_override(jsonb, timestamptz)', '/* 0195 */', $q$  elsif v_kind not in ('skip_step', 'backlog') then raise exception 'BAD_OVERRIDE_KIND';$q$,
$q$  elsif v_kind in ('pause_at', 'resume_at') then   /* 0195 */
    v_old := admin_pause_edit(c.id, v_kind, p);
    p := p || jsonb_build_object('field', v_old->>'field'); v_new := (v_old->>'new')::timestamptz; v_old := v_old->'old';
  elsif v_kind not in ('skip_step', 'backlog') then raise exception 'BAD_OVERRIDE_KIND';$q$);

select pg_temp.patch('public.admin_override(jsonb, timestamptz)', 'SHUTDOWN_BEFORE_PAUSE', $q$    update cycles set shutdown_at = v_new where id = c.id;$q$,
$q$    if exists (select 1 from cycle_segments g where g.cycle_id = c.id and g.deleted_at is null and g.end_reason = 'stop' and g.end_at >= v_new) then raise exception 'SHUTDOWN_BEFORE_PAUSE (it must be after the last pause)'; end if;
    update cycles set shutdown_at = v_new where id = c.id;$q$);

select pg_temp.patch('public.floor_snapshot()', '''segment_edits''', $q$'shutdown_note', c.shutdown_note, $q$,
$q$'shutdown_note', c.shutdown_note, 'segment_edits', (select coalesce(jsonb_agg(jsonb_build_object('field', o.field, 'at', o.new_value, 'by', pe.name) order by o.at), '[]'::jsonb) from admin_overrides o left join people pe on pe.id = o.person_id where o.cycle_id = c.id and o.kind in ('pause_at', 'resume_at')), $q$);
