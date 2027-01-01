-- One-off, 29-12-2026 (owner): PE13 DEC02-26 (P1155), PKT-54 -> the Cycle 2 Main Sheet: 55.455 ct / 1.49 mm (was 55.730 / 1.56).
-- C1 is not touched: as-grown 59.700 ct is on CH_1122, cycles.output_weight 55.730 is the weight after separation (LJ/0066).
-- C2 is not started. The 3-5-5-5-3 grid is noted only: which piece goes where is set in the app when C2 starts.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  b uuid := 'c9d61a38-5d95-4c7d-b41a-b58f9679e2b9'; pkt uuid := '074821d9-986f-3df7-54c5-ca9b5638cb40'; deena uuid := '125e995b-e3e8-4f56-877c-fc230383d452'; t timestamptz := now(); q text; snap text; snap2 text; n int;
  nt text := 'CUTOVER_BACKLOG: Updated PKT-54 from 55.730 ct / 1.56 mm to Cycle 2 sheet 55.455 ct / 1.49 mm. Sheet: MSV, S-1, H2 500 sccm, Crack + Incl. Already, moly 5mm Flat 80Ø / 4.0/0.5(42) 60Ø.';
begin
  set local lock_timeout = '10s';
  -- everything that must not move, C1 of this batch included
  q := format($q$select concat_ws('|', (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where box_id is distinct from %2$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x where id<>%2$L), (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from readings x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_continuations x where batch_id<>%1$L))$q$, b, pkt);
  execute q into snap;
  -- guards
  if not exists (select 1 from cycles c join chocolates h on h.id=c.output_chocolate_id where c.batch_id=b and c.cycle_no=1 and c.status='completed' and c.start_at='2026-12-25 06:50+05:30' and c.end_at='2026-12-28 16:20+05:30' and c.run_hours=81.5 and c.weight_entering=23.845 and c.avg_batch_height=0.57 and c.avg_growth=1.56 and c.net_height=0.99 and h.weight=59.700)
     or (select count(*) from cycles where batch_id=b)<>1 or (select recipe_id from batches where id=b) is distinct from 'f09ef71a-e3ba-4c1d-ad80-db0d526e5bbe' then raise exception 'C1 / recipe is not as on the sheet'; end if;
  if batch_weight_now(b) is distinct from 55.730 or exists (select 1 from batch_continuations where batch_id=b) then raise exception 'PKT-54 changed already'; end if;
  if (select count(*) from batch_cells c join blocks k on k.id=c.block_id join weighed_lot_pieces l on l.piece_id=k.id and l.is_current where c.batch_id=b and c.held_at_cycle is null and c.deleted_at is null and k.box_id=pkt and k.status='in_batch' and k.height=1.56)<>21 or (select count(*) from blocks where box_id=pkt)<>21 then raise exception 'pieces changed'; end if;

  perform set_config('app.event_note',nt,true);
  with p as (select k.id, c.cell_no, round(l.part*55.455/sum(l.part) over (),4) w from batch_cells c join blocks k on k.id=c.block_id join weighed_lot_pieces l on l.piece_id=k.id and l.is_current where c.batch_id=b),
       f as (select id, w + case when cell_no=21 then 55.455-sum(w) over () else 0 end w from p)
  update blocks k set weight=f.w, height=1.49, size_band_id=coalesce(band_for_height(1.49),k.size_band_id) from f where k.id=f.id;
  get diagnostics n = row_count; if n<>21 then raise exception 'rows %', n; end if;
  perform set_config('app.event_note','',true);
  insert into batch_continuations(id,batch_id,after_cycle,total_weight,heights,hold,photos,at,person_id,created_by,updated_by)
  values (gen_random_uuid(),b,1,55.455,(select jsonb_object_agg(g::text,1.49) from generate_series(1,21) g),'[]','[]',t,deena,deena,deena);
  update storage_boxes set note=concat_ws(' · ',note,nt) where id=pkt;
  update batches set notes=concat_ws(' | ',notes,nt||' C2 grid on the sheet 3-5-5-5-3 (21 pcs).') where id=b;

  -- checks before commit
  if batch_weight_now(b) is distinct from 55.455 or (select count(*)<>21 or min(value::numeric)<>1.49 or max(value::numeric)<>1.49 from jsonb_each_text(batch_now_heights(b))) or (floor_batch_json(b)->>'cycles_done')::int<>1 then raise exception 'CHECK app view'; end if;
  if (select count(*)<>21 or sum(weight)<>55.455 or avg(height)<>1.49 or bool_or(status<>'in_batch') or max(weight)-min(weight)>1 from blocks where box_id=pkt) then raise exception 'CHECK pieces'; end if;
  if exists (select 1 from cycles where batch_id=b and cycle_no>1) then raise exception 'CHECK C2 started'; end if;
  execute q into snap2; if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
end $$;
commit;
