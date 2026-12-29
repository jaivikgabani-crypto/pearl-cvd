-- 0195: box_board() says when a block or seed last came out of a cycle ('ended'; chocolates have had it since 0085), for the Physical Check rows.
-- Read only: one function and two new fields. Safe to run twice.
create or replace function pg_temp.patch(p_fn text, p_mark text, p_old text, p_new text) returns void language plpgsql as $f$
declare src text := pg_get_functiondef(p_fn::regprocedure);
begin
  if src like '%' || p_mark || '%' then return; end if;
  if (length(src) - length(replace(src, p_old, ''))) / length(p_old) <> 1 then raise exception '0195: text not found exactly once in % (%)', p_fn, p_mark; end if;
  execute replace(src, p_old, p_new);
end $f$;

-- A piece grew in the finished cycles of its batches, from the one it was added at to the one before it was held (held_at_cycle = the first
-- cycle without it). Never loaded itself: a block takes the chocolate it was separated from, a seed the block it was sliced from, as of then.
create or replace function public.piece_ended(p_id uuid, p_upto timestamptz default null) returns timestamptz
language sql stable security definer set search_path = public as $$
  with own as (
    select max(c.end_at) at from (select batch_id, added_at_cycle, held_at_cycle from batch_cells where block_id = p_id and deleted_at is null
                                  union all select batch_id, added_at_cycle, held_at_cycle from batch_cells where seed_id = p_id and deleted_at is null) x
      join cycles c on c.batch_id = x.batch_id and c.status = 'completed' and c.deleted_at is null
       and c.cycle_no >= x.added_at_cycle and (x.held_at_cycle is null or c.cycle_no < x.held_at_cycle)
     where p_upto is null or c.end_at <= p_upto)
  select coalesce((select at from own),
    (select y.end_at from blocks k join chocolates ch on ch.id = k.chocolate_id join cycles y on y.id = ch.origin_cycle_id where k.id = p_id),
    (select piece_ended(s.from_block_id, s.created_at) from seeds s where s.id = p_id and s.from_block_id is not null))
$$;
revoke all on function public.piece_ended(uuid, timestamptz) from public;
do $$ declare r text; begin   -- only box_board() (security definer) calls it
  foreach r in array array['anon', 'authenticated', 'anonymous'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function public.piece_ended(uuid, timestamptz) from %I', r); end if;
  end loop;
end $$;

select pg_temp.patch('public.box_board()', '/* 0195 block */', $q$/* 0190 block */ 'state', bs.state,$q$, $q$/* 0190 block */ 'state', bs.state, /* 0195 block */ 'ended', piece_ended(k.id),$q$);
select pg_temp.patch('public.box_board()', '/* 0195 seed */', $q$/* 0190 seed */ 'state', bs.state,$q$, $q$/* 0190 seed */ 'state', bs.state, /* 0195 seed */ 'ended', piece_ended(s.id),$q$);
