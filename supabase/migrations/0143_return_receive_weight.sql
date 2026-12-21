-- Polish → Lab hand-off without double entry (owner 21-12-2026): the polish person enters each piece's height after polish once
-- (polish.receive → polish_return handover, pieces carry height). The lab receiver (admin / shift head) accepts with their PIN, seeing the
-- average height, and confirms the total weight (ct) and an optional spot-check note; both are kept on the handover.
-- Re-runnable: add column if not exists + create or replace (handover_confirm as in 0132, plus the two fields).
alter table handovers add column if not exists received_weight numeric(10, 3), add column if not exists received_note text;

create or replace function handover_confirm(p jsonb, p_at timestamptz) returns jsonb language plpgsql security definer set search_path = public as $$
declare h handovers := handover_get(p); me uuid := current_person_id();
  w numeric := nullif(p->>'weight', '')::numeric; note text := nullif(trim(coalesce(p->>'note', '')), '');
begin
  if h.status = 'accepted' then return jsonb_build_object('id', h.id, 'already', true); end if;
  if h.status <> 'pending_receipt' then raise exception 'HANDOVER_IS_% (nothing to accept)', upper(h.status); end if;
  if h.to_person is distinct from me then
    raise exception 'ONLY_RECEIVER_CAN_ACCEPT (% must accept with their own PIN)', (select name from people where id = h.to_person); end if;
  if w is not null and w <= 0 then raise exception 'WEIGHT_MUST_BE_POSITIVE'; end if;
  update handovers set status = 'accepted', done_at = p_at, done_by = me,
    received_weight = coalesce(w, received_weight), received_note = coalesce(left(note, 300), received_note)
    where id = h.id returning * into h;
  perform handover_accepted(h);
  return jsonb_build_object('id', h.id, 'ref_no', h.ref_no, 'status', 'accepted');
end $$;
