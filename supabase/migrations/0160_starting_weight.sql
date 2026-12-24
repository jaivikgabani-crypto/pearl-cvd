-- Always-editable starting weight (PR 2b, owner 24-12-2026): the operator can always enter the Total Starting Weight (ct) when a batch is made
-- or a cycle is started, and the server keeps that figure instead of working out its own over it.
--   batch.load   total_weight (optional) → batches.total_weight, also when every piece has a ct of its own (0157 took it only when one had none)
--   cycle.start  start_weight (optional) → cycles.weight_entering
--   cycle.end    keeps cycles.weight_entering when it is there; null = worked out as before (older phones, blank box, cycles already running)
--   batch_weight_now before cycle 1 = the batch's total (typed, or the sum made at batch.load) less pieces held since, not a new sum of the pieces.
-- The same rule is written out in floor_batch_json and floor_snapshot (a call per row was slow, 0108), and the result sheet's "Initial wt."
-- (batch_result) had its own sum: all three follow, so every screen shows the weight that net weight is worked out from.
-- No new table or column. The ct of single pieces is never touched (size lock, 0125). Functions are patched in place so the rest stays as on live;
-- a text that is not found exactly once stops the whole migration.
create function pg_temp.patch(fn regprocedure, pairs text[]) returns void language plpgsql as $$
declare d text := pg_get_functiondef(fn); i int; n int; todo int := 0;
begin
  for i in 1..array_length(pairs, 1) loop if position(pairs[i][2] in d) = 0 then todo := todo + 1; end if; end loop;
  if todo = 0 then return; end if;   -- already done
  for i in 1..array_length(pairs, 1) loop
    n := (length(d) - length(replace(d, pairs[i][1], ''))) / length(pairs[i][1]);
    if n <> 1 then raise exception '0160 %: text % found % times, expected once', fn, i, n; end if;
    d := replace(d, pairs[i][1], pairs[i][2]);
  end loop;
  execute d;
end $$;

-- a) batch.load: a typed total always counts
select pg_temp.patch('public.floor_batch_load_core(jsonb, timestamptz)', array[
  ['-- 0157: the typed total counts only when some piece has no ct of its own',
   '-- 0160: a typed total always counts (0157: only when some piece had no ct); the pieces keep their own ct'],
  ['if jnum(p, ''total_weight'') > 0 and exists (select 1 from batch_cells where batch_id = bid and start_weight is null) then tw :=',
   'if jnum(p, ''total_weight'') > 0 then tw :=']]);

-- b) cycle.start: the typed weight going in; absent, 0 or less = null, worked out at the end as before
select pg_temp.patch('public.floor_cycle_start_core(jsonb, timestamptz)', array[
  ['start_at, start_entered_at, late_start_reason, start_remark, started_by)',
   'start_at, start_entered_at, late_start_reason, start_remark, started_by, weight_entering)'],
  ['late, nullif(p->>''remark'',''''), current_person_id());',
   'late, nullif(p->>''remark'',''''), current_person_id(),
          case when jnum(p, ''start_weight'') > 0 then nullif(round(jnum(p, ''start_weight''), 3), 0) end);   -- 0160']]);

-- c) cycle.end: a weight already stored for the cycle stays
select pg_temp.patch('public.floor_cycle_end_core(jsonb, timestamptz)', array[
  ['went := case when c.input_type = ''batch'' then batch_weight_now(b.id)',
   'went := coalesce(c.weight_entering, /* 0160: entered at the start */ case when c.input_type = ''batch'' then batch_weight_now(b.id)'],
  ['else (select coalesce(current_weight, weight) from chocolates where id = c.input_chocolate_id) end;',
   'else (select coalesce(current_weight, weight) from chocolates where id = c.input_chocolate_id) end);']]);

-- d) before cycle 1 the batch weighs what was entered when it was made; pieces held since (e.g. at polish) leave with their own ct
select pg_temp.patch('public.batch_weight_now(uuid)', array[
  ['  return coalesce(w, (select sum(start_weight)',
   '  if lc.id is null then   -- 0160
    w := (select nullif(greatest(b.total_weight - coalesce((select sum(start_weight) from batch_cells where batch_id = b.id and held_at_cycle is not null), 0), 0), 0)
            from batches b where b.id = p_batch);
  end if;
  return coalesce(w, (select sum(start_weight)']]);
select pg_temp.patch('public.floor_batch_json(uuid)', array[
  ['(select sum(start_weight) from batch_cells where batch_id = b.id and held_at_cycle is null)), ''loaded_at''',
   '/* 0160 */ case when not exists (select 1 from cycles x where x.batch_id = b.id and x.status = ''completed'' and x.deleted_at is null)
                 then nullif(greatest(b.total_weight - coalesce((select sum(start_weight) from batch_cells where batch_id = b.id and held_at_cycle is not null), 0), 0), 0) end,
               (select sum(start_weight) from batch_cells where batch_id = b.id and held_at_cycle is null)), ''loaded_at''']]);
select pg_temp.patch('public.floor_snapshot()', array[
  ['(select sum(start_weight) from batch_cells where batch_id = c.batch_id and held_at_cycle is null))',
   '/* 0160 */ (select nullif(greatest(b0.total_weight - coalesce((select sum(start_weight) from batch_cells where batch_id = b0.id and held_at_cycle is not null), 0), 0), 0)
                  from batches b0 where b0.id = c.batch_id and not exists (select 1 from cycles x where x.batch_id = b0.id and x.status = ''completed'' and x.deleted_at is null)),
               (select sum(start_weight) from batch_cells where batch_id = c.batch_id and held_at_cycle is null))']]);

-- the result sheet: "Initial wt." = the stored weight going in (the one net weight uses), else worked out as before
select pg_temp.patch('public.batch_result(text)', array[
  ['''initial_wt'', case when c.cycle_no = 1 then', '''initial_wt'', coalesce(nullif(c.weight_entering, 0), /* 0160 */ case when c.cycle_no = 1 then'],
  ['(select weight from chocolates where id = c.input_chocolate_id)) end,', '(select weight from chocolates where id = c.input_chocolate_id)) end),']]);
drop function pg_temp.patch(regprocedure, text[]);
