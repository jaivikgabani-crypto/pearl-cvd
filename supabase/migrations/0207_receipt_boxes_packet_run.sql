-- 0207 (owner 31-12-2026): three floor fixes. Additive and safe to run twice. No existing row is changed by this file.
-- 3. The pieces of a lot received back carry their id, so the receipt can mark them OK / REJECT.
-- 1. A lot back from the laser is faced ('ready') and could only go to the OK Box or the Loading Box, so Deenanath had to put PKT-53-A in the Loading
--    Box and take it out again. Hold for Laser now takes faced pieces too. The Laser Box stays as it was; the Rejection Box takes REJECT only.
-- 2. A packet of batch pieces (no chocolate) had no run name or cycle: packet_codes read the run from the chocolate alone (PKT-59-A printed bare).
--    It now falls back to pe_packet (the batch the pieces came off), and pe_packet gives that batch's last completed cycle.
-- 3. The pieces of a lot received back carry their id, so the receipt can mark them OK / REJECT.
set local lock_timeout = '10s';

-- the rule table (the app's copy: src/lib/boxRole.ts)
create or replace function public.box_role_takes(p_role text, p_state text) returns boolean language sql immutable as $$
  select case p_role
    when 'hold_laser' then p_state in ('needs_laser', 'rough', 'ready', 'new')
    when 'laser' then p_state in ('needs_laser', 'rough', 'new')
    when 'ok' then p_state in ('ok', 'rough', 'ready', 'new')
    when 'reject' then p_state = 'reject'
    when 'loading' then p_state in ('ok', 'needs_laser', 'rough', 'ready', 'new')
    else true end $$;

create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '0207: % not patched (text not found once: %)', p_fn, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch('public.pe_packet(uuid)', '/* 0207 cycle */', $q$'cycle', y.cyc,$q$,
  $q$'cycle', coalesce(y.cyc, (select max(c.cycle_no) from cycles c where c.batch_id = o.id and c.status = 'completed' and c.deleted_at is null and c.cycle_no > 0)) /* 0207 cycle */,$q$);
select pg_temp.patch('public.packet_codes(uuid[])', '/* 0207 run */', $q$where sb.holds = 'seeds') sd$q$, $q$where sb.holds = 'seeds' or o.machine is null /* 0207 run */) sd$q$);
select pg_temp.patch('public.packet_codes(uuid[])', '/* 0207 cycle */', $q$'cycle', o.cycle_no,$q$, $q$'cycle', coalesce(o.cycle_no, (sd.j->>'cycle')::int) /* 0207 cycle */,$q$);
select pg_temp.patch('public.handover_list_pieces(handovers)', '/* 0207 id */', $q$'no', e->>'no',$q$, $q$'id', e->>'id' /* 0207 id */, 'no', e->>'no',$q$);
