-- 0197: the Loading Box (BOX-5) takes separated pieces that are not faced or polished yet (owner 29-12-2026).
-- Only the rule table changes. Unchanged: a whole chocolate goes only into Hold for Laser / Laser Box (box_rule_why), a rejected piece
-- only into the Rejection Box, and a held piece not yet marked OK or REJECT goes into no box. Additive and re-runnable.
-- The app's copy of this table: src/lib/boxRole.ts.
create or replace function public.box_role_takes(p_role text, p_state text) returns boolean language sql immutable as $$
  select case p_role
    when 'hold_laser' then p_state in ('needs_laser', 'rough', 'new')
    when 'laser' then p_state in ('needs_laser', 'rough', 'new')
    when 'ok' then p_state in ('ok', 'rough', 'ready', 'new')
    when 'reject' then p_state = 'reject'
    when 'loading' then p_state in ('ok', 'needs_laser', 'rough', 'ready', 'new')
    else true end $$;
