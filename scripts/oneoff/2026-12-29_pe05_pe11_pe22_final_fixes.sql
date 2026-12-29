-- One-off, 29-12-2026 (owner). PE22 NOV03-26 (P1059): C1 end 180.155 ct, PKT-35 -> Cycle 2 sheet 139.050 ct / 3.08 mm; C2 not started.
-- PE05 P1015 C6 times and PJ/0034 + PJ/0035 / S20425-S20455 were already done in 2026-12-29_pe05_timing_and_pe11_polish_close.sql: only asserted here.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  b uuid := '733e91c0-0028-460d-9c02-105f64b5cc6f'; c1 uuid := 'a1c8fae4-a4a1-42b9-bf19-026ae5c2ef8f'; pkt uuid := '38bb153e-114f-4a92-98d0-53fcdf7e99f6'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; t timestamptz := now(); q text; snap text; snap2 text; n int;
  nt text := 'CUTOVER_BACKLOG: Updated to Cycle 2 sheet 139.050 ct / 3.08 mm (MSV, M-1, No Belt, moly 4mm Flat 80Ø / 4.0/0.5(35), H2 500 sccm, 01 pc in stock).';
begin
  set local lock_timeout = '10s';
  -- everything that must not move
  q := format($q$select concat_ws('|', (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x where id<>%3$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where box_id is distinct from %2$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x where id<>%2$L), (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from readings x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_job_inputs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_segments x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from checklist_runs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_continuations x where batch_id<>%1$L))$q$, b, pkt, c1);
  execute q into snap;

  -- PE05 P1015 C6 and PE11 / PE26 DEC02-26: as asked already
  if (select string_agg(concat_ws('/',s.seq,s.start_at at time zone 'Asia/Kolkata',s.end_at at time zone 'Asia/Kolkata'),',' order by s.seq) from cycle_segments s join cycles c on c.id=s.cycle_id where c.id='aa64d318-19f2-4902-89a9-5effe564ecb7' and c.status='running' and c.start_at='2026-12-27 05:50+05:30' and s.deleted_at is null)
     is distinct from '1/2026-12-27 05:50:00/2026-12-27 08:07:00,2/2026-12-28 00:04:00' then raise exception 'PE05 C6 times'; end if;
  if (select count(*) from polish_jobs where job_no in ('PJ/0034','PJ/0035') and status='received' and notes like '%31 seeds confirmed loaded into PE11 P1171 C1%')<>2 or (select count(*) from seeds where seed_no between 'S20425' and 'S20455' and status='consumed' and weight is null)<>31
     or (select count(*) from laser_jobs j join laser_job_inputs i on i.job_id=j.id join blocks k on k.id=i.piece_id where j.job_no='LJ/0050' and j.status='partly_received' and i.status='pending' and k.block_no between 'B23286' and 'B23300')<>15 then raise exception 'PJ/0034, PJ/0035 or LJ/0050'; end if;

  -- PE22 guards
  if not exists (select 1 from cycles where id=c1 and batch_id=b and cycle_no=1 and status='completed' and start_at='2026-11-22 19:15+05:30' and end_at='2026-12-03 08:36+05:30' and run_hours=252.6 and weight_entering=33.895 and avg_batch_height=0.67 and avg_growth=3.38 and net_height=2.71 and net_weight=146.26 and output_weight=150.52)
     or (select count(*) from cycles where batch_id=b)<>1 or exists (select 1 from batch_continuations where batch_id=b) then raise exception 'P1059 changed'; end if;
  if (select count(*) from batch_cells c join blocks k on k.id=c.block_id join weighed_lot_pieces l on l.piece_id=k.id and l.is_current where c.batch_id=b and c.held_at_cycle is null and c.deleted_at is null and k.box_id=pkt and k.status='in_batch')<>34 or (select count(*)<>34 or round(avg(height),3)<>3.179 from blocks where box_id=pkt) then raise exception 'PKT-35 changed'; end if;

  perform set_config('app.lot_moves','on',true);   -- the piece weights are set below, not rescaled from the cycle
  update cycles set output_weight=180.155, avg_growth_rate=10.75, end_remark=concat_ws(' · ',end_remark,'CUTOVER_BACKLOG: end weight set to the sheet''s 180.155 ct (was 150.520 ct after separation, LJ/0051), 10.75 um/h') where id=c1;
  perform set_config('app.event_note',nt,true);
  with p as (select k.id, c.cell_no, round(l.part*139.050/sum(l.part) over (),4) w, round(k.height*3.08/avg(k.height) over (),3) h from batch_cells c join blocks k on k.id=c.block_id join weighed_lot_pieces l on l.piece_id=k.id and l.is_current where c.batch_id=b),
       f as (select id, w+case when cell_no=1 then 139.050-sum(w) over () else 0 end w, h+case when cell_no=1 then 34*3.08-sum(h) over () else 0 end h from p)
  update blocks k set weight=f.w, height=f.h, size_band_id=coalesce(band_for_height(f.h),k.size_band_id) from f where k.id=f.id;
  get diagnostics n = row_count; if n<>34 then raise exception 'rows %', n; end if;
  perform set_config('app.event_note','',true);
  insert into batch_continuations(id,batch_id,after_cycle,total_weight,heights,hold,photos,at,person_id,created_by,updated_by)
  select gen_random_uuid(),b,1,139.050,jsonb_object_agg(c.cell_no::text,k.height),'[]','[]',t,deena,deena,deena from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=b;
  update storage_boxes set note=concat_ws(' · ',note,nt) where id=pkt;
  update batches set notes=concat_ws(' | ',notes,nt) where id=b;

  -- checks before commit
  if batch_weight_now(b) is distinct from 139.050 or (select count(*)<>34 or avg(value::numeric)<>3.08 from jsonb_each_text(batch_now_heights(b))) or (floor_batch_json(b)->>'cycles_done')::int<>1 then raise exception 'CHECK app view'; end if;
  if (select count(*)<>34 or sum(weight)<>139.050 or avg(height)<>3.08 or bool_or(status<>'in_batch') or min(weight)<1 or max(weight)>5 from blocks where box_id=pkt) then raise exception 'CHECK pieces'; end if;
  if (select count(*) from cycles where batch_id=b)<>1 or (select output_weight from cycles where id=c1)<>180.155 then raise exception 'CHECK cycle'; end if;
  execute q into snap2; if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
end $$;
commit;
