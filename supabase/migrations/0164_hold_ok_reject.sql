-- 0164 (owner 24-12-2026): "when pieces are held from a batch there are two possibilities: either it is OK or it is REJECT."
--  · The choice is the start of the hold reason ("REJECT · crack"), so every hold path (cycle start, continue batch, laser, polish) and
--    entries still waiting on a phone go on as they are. batch_cells.hold_decision reads it from there; null = not decided yet.
--  · hold.decide sets or corrects it from the Hold pieces screen (one piece or several of a batch).
--  · box_board and piece_label_info give it to the labels.
alter table batch_cells add column if not exists hold_decision text generated always as (
  upper(substring(lower(hold_reason) from '^\s*(reject|ok)(?![a-z0-9])'))) stored;

-- OK / REJECT of a piece that is on hold now, else null
create or replace function hold_tag(p_piece uuid) returns text language sql stable security definer set search_path = public as $$
  select bc.hold_decision from batch_cells bc join batches b on b.id = bc.batch_id
   where (bc.block_id = p_piece or bc.seed_id = p_piece) and bc.held_at_cycle is not null and bc.released_at is null and b.deleted_at is null
     and b.site_id = any(array(select visible_site_ids()))
   order by bc.held_at_cycle desc limit 1 $$;

create or replace function hold_decide(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare d text := upper(coalesce(p->>'decision', '')); x text; bc batch_cells; r text; n int := 0;
begin
  if d not in ('OK', 'REJECT') then raise exception 'BAD_DECISION (OK or REJECT)'; end if;
  if jsonb_typeof(p->'cell_ids') is distinct from 'array' or jsonb_array_length(p->'cell_ids') = 0 then raise exception 'NO_PIECES'; end if;
  for x in select value from jsonb_array_elements_text(p->'cell_ids') order by 1 loop
    bc := hold_cell(jsonb_build_object('cell_id', x));   -- known, of this site and on hold; locks it
    if bc.released_at is not null then raise exception 'NOT_ON_HOLD (piece % has left the hold box)', bc.cell_no; end if;
    continue when bc.hold_decision = d;   -- sent twice
    r := nullif(trim(regexp_replace(coalesce(bc.hold_reason, ''), '^\s*(reject|ok)(?![a-z0-9])[\s·:,-]*', '', 'i')), '');
    update batch_cells set hold_reason = d || coalesce(' · ' || r, '') where id = bc.id;
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, batch_id, site_id, note, person_id, ref_table, ref_id)
    select bc.piece_type, coalesce(bc.seed_id, bc.block_id), coalesce((select seed_no from seeds where id = bc.seed_id), (select block_no from blocks where id = bc.block_id)),
           'hold_decided', p_at, b.id, b.site_id, 'On hold: ' || coalesce(bc.hold_decision || ' → ', '') || d, current_person_id(), 'batch_cells', bc.id
      from batches b where b.id = bc.batch_id;
    n := n + 1;
  end loop;
  return jsonb_build_object('decision', d, 'pieces', n);
end $$;

create or replace function public._m0164_patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if position(p_old in d) = 0 then raise exception '0164: % not patched (text not found: %)', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;
select _m0164_patch('public.sync_apply_core(text, jsonb, timestamptz)', 'hold.decide',
  $o$  if p_kind = 'hold.release' then return hold_release(p, p_at); end if;$o$,
  $n$  if p_kind = 'hold.release' then return hold_release(p, p_at); end if;
  if p_kind = 'hold.decide' then return hold_decide(p, p_at); end if;$n$);
select _m0164_patch('public.hold_box()', 'hold_decision', $o$'reason', bc.hold_reason,$o$, $n$'reason', bc.hold_reason, 'decision', bc.hold_decision,$n$);
select _m0164_patch('public.piece_label_info(text[])', 'hold_tag',
  $o$jsonb_build_object('machine', m.code, 'run', c.run_no)$o$,
  $n$jsonb_build_object('machine', m.code, 'run', c.run_no, 'hold', (select hold_tag(h.id) from hit h where h.key = cyc.key and h.t <> 'chocolate' limit 1))$n$);
drop function public._m0164_patch(regprocedure, text, text, text);

create or replace function box_board() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'box_no', b.box_no, 'name', b.name, 'location', l.name, 'location_id', b.location_id, 'note', b.note,
    'purpose', b.purpose, 'auto_fill', b.auto_fill, 'in_box_id', b.in_box_id, 'created_at', b.created_at, 'in_box_no', (select x.box_no from storage_boxes x where x.id = b.in_box_id),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'no', c.chocolate_no, 'code', c.short_code, 'weight', coalesce(c.current_weight, c.weight),
        'pcs', c.total_pieces, 'height', c.height, 'color', (select code from colors where id = c.color_id),
        'run', y.run_no, 'machine', (select code from machines where id = y.machine_id), 'ended', y.end_at, 'final', coalesce(y.is_final, false),
        'misfit', box_misfit(b, c.id)) order by c.chocolate_no)
      from chocolates c left join cycles y on y.id = c.origin_cycle_id where c.box_id = b.id), '[]'::jsonb)
      || coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'type', 'block', 'no', k.block_no, 'code', k.short_code, 'weight', k.weight,
        'pcs', 1, 'height', k.height, 'color', (select code from colors where id = k.color_id), 'status', k.status,
        'run', batch_ident(bc.batch_id), 'machine', (select m.code from batches bt join machines m on m.id = bt.ident_machine_id where bt.id = bc.batch_id),
        'hold', hold_tag(k.id), 'cell', bc.cell_no, 'length', k.length, 'width', k.width) order by bc.cell_no nulls last, k.block_no)
      from blocks k left join lateral (select x.batch_id, x.cell_no from batch_cells x where x.block_id = k.id order by x.created_at desc limit 1) bc on true
      where k.box_id = b.id), '[]'::jsonb),
    'seeds', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'type', 'seed', 'no', s.seed_no, 'code', s.short_code, 'weight', s.weight,
        'pcs', 1, 'hold', hold_tag(s.id), 'height', s.height, 'color', (select code from colors where id = s.color_id), 'length', s.length, 'width', s.width) order by s.short_code)
      from seeds s where s.box_id = b.id and s.deleted_at is null), '[]'::jsonb))
    order by b.purpose = 'packet', length(b.box_no), b.box_no), '[]'::jsonb)
  from storage_boxes b left join stock_locations l on l.id = b.location_id
  where b.active and b.site_id = any(array(select visible_site_ids()))
$$;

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
    when 'polish.issue' then 'polish.work' when 'polish.receive' then 'polish.work' when 'polish.send' then 'polish.work' when 'polish.resend' then 'polish.work' when 'polish.cancel' then 'polish.supervise'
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
    when 'result.edit' then 'admin.manage' when 'final.approve' then '*' when 'final.keep' then '*' end $function$;

-- called through sync_apply only
revoke all on function hold_decide(jsonb, timestamptz), hold_tag(uuid) from public;
do $$ begin if exists (select 1 from pg_roles where rolname = 'authenticated') then
  revoke all on function hold_decide(jsonb, timestamptz) from authenticated;
  grant execute on function hold_tag(uuid) to authenticated; end if; end $$;
