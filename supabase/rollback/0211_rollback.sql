-- Rollback for 0211_hold_verified_height.sql: the four functions as they were after 0210. Run by hand, in one transaction.
-- The column hold_handover_pieces.final_height stays (unused); heights already saved on pieces and events stay.
set lock_timeout = '10s';
CREATE OR REPLACE FUNCTION public.hold_audit(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare hid uuid := nullif(p->>'handover_id', '')::uuid; h hold_handovers; who uuid := current_person_id(); me people; x hold_handover_pieces; bc batch_cells; v jsonb; tag text; why text; old_why text;
  role text; vault uuid; pk uuid; ct numeric; ids uuid[]; ks uuid[]; ss uuid[]; cells uuid[]; nm text; packs jsonb := '[]'; left_in uuid[]; changed int := 0; okbox text := coalesce(nullif(p->>'ok_box', ''), 'ok');
  at_ timestamptz := least(p_at, now()); bx storage_boxes; sole uuid; nb int; batch_ text;
begin
  select * into me from people where id = who and active and deleted_at is null;
  if me.id is null or not (coalesce(me.is_owner, false) or me.role = 'admin') then
    raise exception 'ADMIN_ONLY (only an Admin or the Owner verifies a held lot, signed in as themselves)'; end if;
  select * into h from hold_handovers where id = hid for update;
  if h.id is null or h.site_id <> all(array(select visible_site_ids())) then raise exception 'UNKNOWN_HANDOVER'; end if;
  if h.status = 'verified' then return jsonb_build_object('handover_id', h.id, 'packets', h.packets, 'already', true); end if;
  if h.status = 'cancelled' then raise exception 'HANDOVER_CANCELLED (it was taken back: hand the pieces over again)'; end if;
  if okbox not in ('ok', 'loading') then raise exception 'BAD_BOX (OK Box or Loading Box)'; end if;
  -- every piece handed over gets an answer, and nothing else
  if jsonb_typeof(p->'pieces') is distinct from 'array'
     or (select count(*) from jsonb_array_elements(p->'pieces')) <> (select count(*) from hold_handover_pieces where handover_id = h.id)
     or exists (select 1 from hold_handover_pieces q where q.handover_id = h.id and not exists (select 1 from jsonb_array_elements(p->'pieces') e
          where e->>'cell_id' = q.cell_id::text and upper(e->>'tag') in ('OK', 'REJECT'))) then
    raise exception 'PIECES_DO_NOT_MATCH (mark every handed-over piece OK or REJECT)'; end if;
  perform set_config('app.hold_audit', 'on', true);
  for x in select * from hold_handover_pieces where handover_id = h.id order by cell_id loop
    select e into v from jsonb_array_elements(p->'pieces') e where e->>'cell_id' = x.cell_id::text limit 1;
    tag := upper(v->>'tag'); why := nullif(trim(v->>'why'), '');
    select * into bc from batch_cells where id = x.cell_id for update;
    if bc.held_at_cycle is null or bc.released_at is not null or bc.deleted_at is not null then raise exception 'NOT_ON_HOLD (% has left the hold box)', x.piece_no; end if;
    old_why := nullif(trim(regexp_replace(coalesce(bc.hold_reason, ''), '^\s*(reject|ok)(?![a-z0-9])[\s·:,-]*', '', 'i')), '');
    update batch_cells set hold_reason = tag || coalesce(' · ' || coalesce(why, old_why), '') where id = bc.id;
    update hold_handover_pieces set final = tag, final_why = why where handover_id = h.id and cell_id = x.cell_id;
    insert into piece_events(piece_type, piece_id, piece_no, event_type, at, batch_id, site_id, note, person_id, ref_table, ref_id)
    values (x.piece_type, x.piece_id, x.piece_no, 'hold_verified', at_, x.batch_id, h.site_id,
            'Verified: ' || case when tag = x.proposed then tag else x.proposed || ' → ' || tag end || coalesce(' · ' || why, ''), who, 'hold_handovers', h.id);
    if tag <> x.proposed then changed := changed + 1; end if;
  end loop;

  -- one packet per group, in its vault box
  left_in := array(select distinct coalesce(k.box_id, s.box_id) from hold_handover_pieces q left join blocks k on k.id = q.piece_id left join seeds s on s.id = q.piece_id
                    join storage_boxes b on b.id = coalesce(k.box_id, s.box_id) and b.purpose = 'packet' where q.handover_id = h.id);
  foreach tag in array array['OK', 'REJECT'] loop
    select array_agg(piece_id), array_agg(piece_id) filter (where piece_type = 'block'), array_agg(piece_id) filter (where piece_type = 'seed'), array_agg(cell_id), count(distinct batch_id), min(batch_id::text)
      into ids, ks, ss, cells, nb, batch_ from hold_handover_pieces where handover_id = h.id and final = tag;
    ct := nullif(greatest(round(jnum(p, lower(tag) || '_ct'), 3), 0), 0);
    if ids is null then
      if ct is not null then raise exception 'WEIGHT_WITHOUT_PIECES (no % piece, so no % weight)', tag, tag; end if;
      continue; end if;
    if ct is null then raise exception 'WEIGHT_REQUIRED (weigh the % pieces together)', tag; end if;
    role := case when tag = 'REJECT' then 'reject' else okbox end; vault := vault_box(h.site_id, role);
    if vault is null then raise exception 'NO_VAULT_BOX (no % box is set up)', role; end if;
    nm := tag || ' · ' || case when nb = 1 then coalesce(batch_ident(batch_::uuid), (select batch_no from batches where id = batch_::uuid)) else nb || ' batches' end || ' (' || cardinality(ids) || ' pcs)';
    -- the pieces are one whole packet already (and nothing else is in it): it stays, with its number
    select case when count(distinct coalesce(z.box_id::text, '-')) = 1 then (array_agg(z.box_id))[1] end into sole
      from (select box_id from blocks where id = any(ids) union all select box_id from seeds where id = any(ids)) z;
    if sole is not null and exists (select 1 from storage_boxes where id = sole and purpose = 'packet' and active)
       and not exists (select 1 from blocks where box_id = sole and deleted_at is null and id <> all(ids))
       and not exists (select 1 from seeds where box_id = sole and deleted_at is null and id <> all(ids)) then
      pk := sole; update storage_boxes set name = nm where id = pk;
    else
      pk := coalesce(nullif(p->>(lower(tag) || '_packet_id'), '')::uuid, gen_random_uuid());
      if exists (select 1 from storage_boxes where id = pk) then raise exception 'BOX_ID_TAKEN'; end if;
      perform box_create(jsonb_build_object('box_id', pk, 'purpose', 'packet', 'site_id', h.site_id, 'name', nm, 'block_ids', coalesce(to_jsonb(ks), '[]'), 'seed_ids', coalesce(to_jsonb(ss), '[]')), at_);
    end if;
    perform weigh_lot('hold', md5(h.id::text || tag)::uuid, h.site_id, at_, ct, ids);
    if (select in_box_id from storage_boxes where id = pk) is distinct from vault then perform box_edit(jsonb_build_object('box_id', pk, 'in_box_id', vault), at_); end if;
    if (select count(*) from (select id from blocks where box_id = pk and id = any(ids) union all select id from seeds where box_id = pk and id = any(ids)) z) <> cardinality(ids) then
      raise exception 'PIECES_STRANDED (not every % piece reached its packet)', tag; end if;
    select * into bx from storage_boxes where id = vault;
    insert into box_placements(lot_kind, lot_id, box_id, site_id, confirmed_by, device_id) values ('packet', pk, vault, h.site_id, who, (current_device()).id)
      on conflict (lot_kind, lot_id) where lot_kind <> 'held' do update set box_id = excluded.box_id, confirmed_by = excluded.confirmed_by, confirmed_at = now(), device_id = excluded.device_id;
    insert into box_placements(lot_kind, lot_id, box_id, site_id, confirmed_by, device_id, held_at)
    select 'held', c.id, vault, h.site_id, who, (current_device()).id, greatest(now(), at_, (select max(e.at) from piece_events e where e.piece_id = coalesce(c.seed_id, c.block_id) and e.event_type = 'held'))
      from batch_cells c where c.id = any(cells);
    update hold_handover_pieces set packet_id = pk where handover_id = h.id and final = tag;
    packs := packs || jsonb_build_object('tag', tag, 'box_id', pk, 'box_no', (select box_no from storage_boxes where id = pk), 'name', nm, 'pcs', cardinality(ids), 'ct', ct,
      'vault_no', bx.box_no, 'vault_role', role, 'vault_name', bx.name);
  end loop;

  update hold_handovers set status = 'verified', verified_by = who, verified_at = at_, verify_note = nullif(trim(p->>'note'), ''), packets = packs,
    ok_ct = (select (e->>'ct')::numeric from jsonb_array_elements(packs) e where e->>'tag' = 'OK'), reject_ct = (select (e->>'ct')::numeric from jsonb_array_elements(packs) e where e->>'tag' = 'REJECT')
   where id = h.id;
  perform set_config('app.hold_audit', '', true);
  return jsonb_build_object('handover_id', h.id, 'packets', packs, 'changed', changed,
    -- older packets that lost pieces: their label is out of date
    'left', coalesce((select jsonb_agg(b.box_no order by b.box_no) from storage_boxes b where b.id = any(left_in) and not exists (select 1 from jsonb_array_elements(packs) e where e->>'box_id' = b.id::text)), '[]'));
end $function$

;
CREATE OR REPLACE FUNCTION public.hold_record_keep()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare o jsonb := to_jsonb(old); n jsonb;
begin
  if tg_op = 'DELETE' then raise exception 'HOLD_RECORD_IS_KEPT'; end if;
  n := to_jsonb(new);
  if tg_table_name = 'hold_handovers' then
    if o->>'status' <> 'pending' then raise exception 'HOLD_RECORD_IS_KEPT (this handover is closed)'; end if;
    if exists (select 1 from unnest(array['id', 'site_id', 'proposed_by', 'proposed_at', 'proposed_ct', 'note', 'device_id']) k where o->k is distinct from n->k) then raise exception 'STAGE_1_IS_KEPT'; end if;
  else
    if exists (select 1 from unnest(array['handover_id', 'cell_id', 'batch_id', 'piece_type', 'piece_id', 'piece_no', 'cell_no', 'proposed', 'proposed_why', 'box_before', 'ran', 'height']) k where o->k is distinct from n->k) then raise exception 'STAGE_1_IS_KEPT'; end if;
    if o->>'final' is not null and (o->'final' is distinct from n->'final' or o->'final_why' is distinct from n->'final_why') then raise exception 'HOLD_RECORD_IS_KEPT (this piece is verified)'; end if;
  end if;
  return new;
end $function$

;
CREATE OR REPLACE FUNCTION public.cell_latest_height(p_cell uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
    (select e.height from piece_events e join batch_cells bc on bc.id = p_cell
      where e.piece_id = coalesce(bc.seed_id, bc.block_id) and e.batch_id = bc.batch_id and e.event_type in ('held','polished','separated') and e.height is not null
      order by e.at desc limit 1),
    (select ch.final_height from cycle_cell_heights ch join cycles c on c.id = ch.cycle_id where ch.cell_id = p_cell and ch.final_height is not null order by c.cycle_no desc limit 1),
    (select start_height from batch_cells where id = p_cell))
$function$

;
CREATE OR REPLACE FUNCTION public.hold_custody()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me people;
begin
  select * into me from people where id = current_person_id() and active and deleted_at is null;
  if me.id is null or not (coalesce(me.is_owner, false) or me.role = 'admin' or can('floor.start_cycle')) then raise exception 'NOT_ALLOWED: hold handover'; end if;
  return jsonb_build_object(
    'free', coalesce((select jsonb_agg(jsonb_build_object('cell_id', bc.id, 'piece_id', coalesce(bc.seed_id, bc.block_id), 'piece_type', bc.piece_type, 'piece_no', coalesce(s.seed_no, k.block_no),
        'batch_id', b.id, 'batch_no', b.batch_no, 'cell_no', bc.cell_no, 'height', cell_latest_height(bc.id), 'weight', coalesce(bc.held_ct, k.weight, s.weight),
        'decision', bc.hold_decision, 'reason', bc.hold_reason, 'ran', hold_ran(bc.id), 'packet_no', (select box_no from storage_boxes where id = coalesce(k.box_id, s.box_id) and purpose = 'packet'))
        order by b.batch_no, bc.cell_no)
      from batch_cells bc join batches b on b.id = bc.batch_id and b.deleted_at is null left join blocks k on k.id = bc.block_id left join seeds s on s.id = bc.seed_id
     where bc.held_at_cycle is not null and bc.released_at is null and bc.deleted_at is null and b.site_id = any(array(select visible_site_ids()))
       and (k.status in ('available', 'in_batch', 'finished') or s.status in ('available', 'in_batch')) and coalesce(k.deleted_at, s.deleted_at) is null
       and not piece_at_work(coalesce(bc.seed_id, bc.block_id)) and not hold_pending(coalesce(bc.seed_id, bc.block_id)) and not hold_audited(bc.id)), '[]'::jsonb),
    'handovers', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'status', h.status, 'proposed_at', h.proposed_at, 'proposed_by_id', h.proposed_by,
        'proposed_by', (select name from people where id = h.proposed_by), 'proposed_ct', h.proposed_ct, 'note', h.note,
        'verified_at', h.verified_at, 'verified_by', (select name from people where id = h.verified_by), 'ok_ct', h.ok_ct, 'reject_ct', h.reject_ct, 'verify_note', h.verify_note, 'packets', h.packets,
        'cancelled_at', h.cancelled_at, 'cancelled_by', (select name from people where id = h.cancelled_by), 'cancel_reason', h.cancel_reason,
        'pieces', (select jsonb_agg(jsonb_build_object('cell_id', x.cell_id, 'piece_no', x.piece_no, 'piece_type', x.piece_type, 'batch_no', b.batch_no, 'cell_no', x.cell_no,
            'proposed', x.proposed, 'proposed_why', x.proposed_why, 'final', x.final, 'final_why', x.final_why, 'height', x.height, 'ran', x.ran,
            'packet_no', (select box_no from storage_boxes where id = x.packet_id)) order by b.batch_no, x.cell_no)
          from hold_handover_pieces x join batches b on b.id = x.batch_id where x.handover_id = h.id))
        order by (h.status = 'pending') desc, h.proposed_at desc)
      from (select * from hold_handovers where site_id = any(array(select visible_site_ids()))
             order by (status = 'pending') desc, proposed_at desc limit 60) h), '[]'::jsonb));
end $function$

;
