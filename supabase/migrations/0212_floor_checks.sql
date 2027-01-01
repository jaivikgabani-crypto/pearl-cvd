-- 0212: audit fixes (01-01-2027). Patches live functions in place; additive and safe to run twice.
--  · net height: with no final height it was 0 − start (negative); now empty. A chocolate weight must be above 0, a height 0–100 mm.
--  · laser loss report: the chosen days are India days (a job issued before 05:30 IST fell on the day before).
--  · cylinders received back: never below 0 or above 200 on a line.
--  · utility readings: Day is 08:00–20:00 IST, the factory's shift (0148), not 09:00–21:00.
--  · laser / polish efficiency: only the sites this person may see.
-- Rollback: supabase/rollback/0212_rollback.sql.
set lock_timeout = '10s';

create or replace function pg_temp.patch(p_fn regprocedure, p_mark text, p_old text, p_new text, p_times int default 1) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_mark in d) > 0 then return; end if;   -- already patched
  if (length(d) - length(replace(d, p_old, ''))) <> p_times * length(p_old) then raise exception '0212: % not patched (text not found % times: %)', p_fn, p_times, left(p_old, 90); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch('public.floor_cycle_end_core(jsonb, timestamptz)', '/* 0212 net */', $q$net := coalesce(ag, 0) - coalesce(abh, 0);$q$,
  $q$/* 0212 net */ net := case when ag is not null then ag - coalesce(abh, 0) end;$q$);
select pg_temp.patch('public.floor_cycle_end_core(jsonb, timestamptz)', 'BAD_CHOCOLATE_WEIGHT',
  $q$then raise exception 'CHOCOLATE_WEIGHT_REQUIRED'; end if;$q$,
  $q$then raise exception 'CHOCOLATE_WEIGHT_REQUIRED'; end if;
  if not pieces and not (jnum(ch,'weight') > 0) then raise exception 'BAD_CHOCOLATE_WEIGHT (the chocolate weight must be above 0)'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce(p->'heights','[]'::jsonb)) x where jnum(x,'final') < 0 or jnum(x,'final') > 100) then
    raise exception 'BAD_HEIGHT (a final height is outside 0–100 mm)'; end if;$q$);

select pg_temp.patch('public.laser_loss_report_core(date, date)', 'Asia/Kolkata', $q$j.issued_at::date$q$, $q$(j.issued_at at time zone 'Asia/Kolkata')::date$q$, 2);

select pg_temp.patch('public.cylinder_receive(jsonb, timestamptz)', 'BAD_BACK_QTY',
  $q$update cylinder_refill_lines set back_qty$q$,
  $q$if exists (select 1 from jsonb_each_text(coalesce(p->'back', '{}'::jsonb)) x where x.value::int < 0 or x.value::int > 200) then
    raise exception 'BAD_BACK_QTY (cylinders back on one line: 0 to 200)'; end if;
  update cylinder_refill_lines set back_qty$q$);

select pg_temp.patch('public.utility_add(jsonb, timestamptz)', 'h >= 8 and h < 20', $q$h >= 9 and h < 21$q$, $q$h >= 8 and h < 20$q$);

select pg_temp.patch('public.station_efficiency(text, integer)', 'j.site_id = any', $q$where j.deleted_at is null and j.status <> 'cancelled' and (j.issued_at >= since$q$,
  $q$where j.site_id = any(array(select visible_site_ids())) and j.deleted_at is null and j.status <> 'cancelled' and (j.issued_at >= since$q$, 2);
