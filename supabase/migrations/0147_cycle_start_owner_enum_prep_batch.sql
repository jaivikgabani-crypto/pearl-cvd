-- 0147 (owner 21-12-2026)
-- 1. CRASH FIX: 0146 floor_cycle_start compared people.role (enum app_role: admin, supervisor, operator, laser, polish, viewer) with
--    'owner' → "invalid input value for enum app_role: "owner"" on every cycle.start. The owner is people.is_owner (role admin):
--    the is_owner test alone keeps the read-only owner out. Patched in place, nothing else in the function changes.
do $$
declare d text := pg_get_functiondef('public.floor_cycle_start(jsonb,timestamptz)'::regprocedure); n text;
begin
  if position('pe.role <> ''owner''' in d) = 0 then return; end if;   -- already done
  n := replace(d, ' and pe.role <> ''owner'';', ';');
  if n = d or position('''owner''' in n) > 0 then raise exception 'floor_cycle_start owner enum: pattern not found'; end if;
  execute n;
end $$;

-- 2. The batch being prepped survives an app close (owner 21-12-2026): floor_snapshot prep.leak_tests carry batch_id (prep.stages
--    already did), so Start cycle re-opens on the batch whose prep steps are signed.
do $$
declare d text := pg_get_functiondef('public.floor_snapshot()'::regprocedure); n text;
begin
  if position('''laps'', t.laps, ''batch_id'', t.batch_id' in d) > 0 then return; end if;   -- already done
  n := replace(d, '''start_torr'', t.start_torr, ''laps'', t.laps, ''at'', t.at,', '''start_torr'', t.start_torr, ''laps'', t.laps, ''batch_id'', t.batch_id, ''at'', t.at,');
  if n = d then raise exception 'floor_snapshot prep leak_tests batch_id: pattern not found'; end if;
  execute n;
end $$;
