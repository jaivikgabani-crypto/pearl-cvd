-- A start weight entered for a cycle wins over the worked-out one (owner 21-12-2026: P1084 cycle 6 = 135.110 ct, the start label
-- still showed 168.74 ct from cycle 5). floor_snapshot 'weight_entering' becomes coalesce(c.weight_entering, <old rule>).
-- Patched in place so the rest of floor_snapshot stays exactly as the live one.
do $$
declare d text := pg_get_functiondef('public.floor_snapshot()'::regprocedure); n text;
begin
  if position('coalesce(c.weight_entering, case when c.input_type' in d) > 0 then return; end if;   -- already done
  n := replace(d, '''weight_entering'', case when c.input_type', '''weight_entering'', coalesce(c.weight_entering, case when c.input_type');
  n := replace(n, 'where id = c.input_chocolate_id) end)', 'where id = c.input_chocolate_id) end))');
  if n = d or (length(n) - length(d)) <> length('coalesce(c.weight_entering, ') + 1 then raise exception 'floor_snapshot weight_entering: pattern not found'; end if;
  execute n;
end $$;
