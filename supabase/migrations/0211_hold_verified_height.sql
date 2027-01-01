-- 0211: Hold Workbench (01-01-2027). Deenanath measures the height of every OK piece at stage 2, and a verified packet is named
-- with its run and cycle. hold.audit takes pieces[].height (mm, OK pieces only); a phone that sends none changes nothing.
-- Additive and safe to run twice. Rollback: supabase/rollback/0211_rollback.sql.
set lock_timeout = '10s';

create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0211: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

alter table public.hold_handover_pieces add column if not exists final_height numeric check (final_height > 0 and final_height <= 100);

-- the verified height is written with the verdict, once, and is then kept like it
select pg_temp.patch('public.hold_record_keep()', 'final_height', $q$o->'final_why' is distinct from n->'final_why')$q$,
  $q$o->'final_why' is distinct from n->'final_why' or o->'final_height' is distinct from n->'final_height')$q$);

select pg_temp.patch('public.hold_audit(jsonb, timestamptz)', 'hh numeric;', $q$batch_ text;$q$, $q$batch_ text; hh numeric;$q$);
select pg_temp.patch('public.hold_audit(jsonb, timestamptz)', '/* 0211 height */',
  $q$update hold_handover_pieces set final = tag, final_why = why where handover_id = h.id and cell_id = x.cell_id;$q$,
  $q$/* 0211 height */ hh := case when tag = 'OK' then round(nullif(v->>'height', '')::numeric, 3) end;
    if hh is not null and (hh <= 0 or hh > 100) then raise exception 'BAD_HEIGHT (% : the height is in mm)', x.piece_no; end if;
    update hold_handover_pieces set final = tag, final_why = why, final_height = hh where handover_id = h.id and cell_id = x.cell_id;
    if hh is not null then
      if x.piece_type = 'block' then update blocks set height = hh where id = x.piece_id; else update seeds set height = hh where id = x.piece_id; end if;
    end if;$q$);
select pg_temp.patch('public.hold_audit(jsonb, timestamptz)', 'ref_id, height)',
  $q$note, person_id, ref_table, ref_id)
    values (x.piece_type, x.piece_id, x.piece_no, 'hold_verified'$q$,
  $q$note, person_id, ref_table, ref_id, height)
    values (x.piece_type, x.piece_id, x.piece_no, 'hold_verified'$q$);
select pg_temp.patch('public.hold_audit(jsonb, timestamptz)', 'who, ''hold_handovers'', h.id, hh)',
  $q$who, 'hold_handovers', h.id);
    if tag <> x.proposed$q$,
  $q$who, 'hold_handovers', h.id, hh);
    if tag <> x.proposed$q$);
-- the packet's name carries the cycle when its pieces come from one run and one cycle
select pg_temp.patch('public.hold_audit(jsonb, timestamptz)', '/* 0211 cycle */',
  $q$else nb || ' batches' end || ' (' || cardinality(ids) || ' pcs)';$q$,
  $q$else nb || ' batches' end
      /* 0211 cycle */ || coalesce((select ' C' || max((q.ran->>'cycle')::int) from hold_handover_pieces q where q.handover_id = h.id and q.final = tag
           having nb = 1 and count(distinct coalesce(q.ran->>'cycle', '-')) = 1), '')
      || ' (' || cardinality(ids) || ' pcs)';$q$);

-- the verified height is the piece's latest one, wherever a held piece shows its height
select pg_temp.patch('public.cell_latest_height(uuid)', 'hold_verified', $q$('held','polished','separated')$q$, $q$('held','polished','separated','hold_verified')$q$);
select pg_temp.patch('public.hold_custody()', 'final_height', $q$'final_why', x.final_why, 'height', x.height,$q$, $q$'final_why', x.final_why, 'final_height', x.final_height, 'height', x.height,$q$);
