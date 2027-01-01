-- One-off, 30-12-2026 (owner, 11:33 IST): PE22 NOV03-26 (P1059) C2 runs with 33 pcs, B21511 (cell 34) is held in stock.
-- C2 was started in the app on 30-12 11:25 IST with all 34. 139.050 ct / 3.08 mm stay the C2 totals, now of the 33 (29-12 they were spread over 34).
-- B21511 goes back to its measured 1.320 mm (LJ/0051) and has no weight of its own (never weighed alone). C2 times and readings are not touched.
-- Repeatable read: readings saved on the floor while this runs do not trip the "nothing else changed" check.
begin isolation level repeatable read;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  b uuid := '733e91c0-0028-460d-9c02-105f64b5cc6f'; c2 uuid := '9b1a9be5-e7fd-4ea2-84c0-782fe9d01a87'; pkt uuid := '38bb153e-114f-4a92-98d0-53fcdf7e99f6'; hb uuid := '98f9a6e8-04b6-442d-85b8-9edc70768270'; hc uuid := '9ce16697-b6c6-4959-bef4-4912b0aa9b9d';
  ids uuid[]; q text; snap text; snap2 text; n int;
  nt text := 'CUTOVER_BACKLOG: Held per C2 sheet remark ''01 pc in stock'' (user confirmed 30-12); remaining 33 pcs active in C2.';
begin
  set local lock_timeout = '10s';
  select array_agg(block_id) into ids from batch_cells where batch_id=b;
  -- everything that must not move (of C2 only the remark may change)
  q := format($q$select concat_ws('|', (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>%1$L), (select md5(string_agg((case when id=%3$L then to_jsonb(x)-'start_remark'-'updated_at'-'updated_by' else to_jsonb(x) end)::text,'' order by id)) from cycles x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where id<>%4$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x where id<>all(%5$L::uuid[])), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x where id<>%2$L), (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from readings x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_segments x), (select md5(string_agg(to_jsonb(x)::text,'' order by cycle_id,cell_id)) from cycle_cell_heights x where cycle_id<>%3$L),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_continuations x where batch_id<>%1$L))$q$, b, pkt, c2, hc, ids);
  execute q into snap;

  -- guards
  if (select string_agg(cycle_no||status,',' order by cycle_no) from cycles where batch_id=b) is distinct from '1completed,2running' or (select weight_entering from cycles where id=c2)<>139.05 or (select cycle_id from machine_state where batch_id=b) is distinct from c2 then raise exception 'C2 is not running as read'; end if;
  if (select count(*) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=b and c.deleted_at is null and c.held_at_cycle is null and k.status='in_batch' and k.box_id is null)<>34 or (select sum(weight) from blocks where id=any(ids))<>139.05 then raise exception 'pieces changed'; end if;
  if not exists (select 1 from blocks k join batch_cells c on c.block_id=k.id where k.id=hb and c.id=hc and k.block_no='B21511' and k.height=1.279) or (select min(height) from blocks where id=any(ids) and id<>hb)<3 then raise exception 'B21511 is not the outlier'; end if;
  if (select count(*) from cycle_cell_heights where cycle_id=c2 and final_height is null)<>34 or not exists (select 1 from storage_boxes where id=pkt and box_no='PKT-35' and active) or exists (select 1 from blocks where box_id=pkt) then raise exception 'C2 heights or PKT-35 changed'; end if;

  -- 1. B21511 held from C2, back in PKT-35
  update batch_cells set held_at_cycle=2, hold_reason=nt where id=hc;
  delete from cycle_cell_heights where cycle_id=c2 and cell_id=hc;
  perform set_config('app.event_note',nt,true);
  update blocks set height=1.320, weight=null, size_band_id=coalesce(band_for_height(1.32),size_band_id), box_id=pkt where id=hb;
  -- 2. the 33 active pieces: the same totals, 139.050 ct / 3.08 mm
  perform set_config('app.event_note','CUTOVER_BACKLOG: C2 sheet 139.050 ct / 3.08 mm is for the 33 active pcs (B21511 held)',true);
  with p as (select k.id, c.cell_no, round(k.weight*139.050/sum(k.weight) over (),4) w, round(k.height*3.08/avg(k.height) over (),3) h from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=b and c.id<>hc),
       f as (select id, w+case when cell_no=1 then 139.050-sum(w) over () else 0 end w, h+case when cell_no=1 then 33*3.08-sum(h) over () else 0 end h from p)
  update blocks k set weight=f.w, height=f.h, size_band_id=coalesce(band_for_height(f.h),k.size_band_id) from f where k.id=f.id;
  get diagnostics n = row_count; if n<>33 then raise exception 'rows %', n; end if;
  perform set_config('app.event_note','',true);
  update cycle_cell_heights h set start_height=round(k.height,2) from batch_cells c join blocks k on k.id=c.block_id where h.cycle_id=c2 and h.cell_id=c.id;
  update batch_continuations set heights=(select jsonb_object_agg(c.cell_no::text,k.height) from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=b and c.id<>hc), hold=jsonb_build_array(jsonb_build_object('cell_no',34,'reason',nt)) where batch_id=b and after_cycle=1 and deleted_at is null;
  update batches set total_pieces=33, notes=concat_ws(' | ',notes,nt||' Held: B21511.') where id=b;
  update cycles set start_remark=concat_ws(' · ',start_remark,nt||' Held: B21511.') where id=c2;
  update storage_boxes set note=concat_ws(' · ',note,'33 pcs in C2 on PE22; B21511 stays here. '||nt) where id=pkt;

  -- checks before commit
  if (select count(*) filter (where c.held_at_cycle is null)<>33 or count(*) filter (where c.held_at_cycle=2 and k.block_no='B21511')<>1 or sum(k.weight) filter (where c.held_at_cycle is null)<>139.050 or avg(k.height) filter (where c.held_at_cycle is null)<>3.08 from batch_cells c join blocks k on k.id=c.block_id where c.batch_id=b and c.deleted_at is null) then raise exception 'CHECK pieces'; end if;
  if (select count(*)<>33 or round(avg(start_height),2)<>3.08 from cycle_cell_heights where cycle_id=c2) or (select count(*)<>33 or avg(value::numeric)<>3.08 from jsonb_each_text(batch_now_heights(b))) then raise exception 'CHECK heights'; end if;
  if batch_weight_now(b) is distinct from 139.050 or (floor_batch_json(b)->>'weight_now')::numeric is distinct from 139.050 or (floor_batch_json(b)->>'total_pieces')::int<>33 or jsonb_array_length(floor_batch_json(b)->'cells')<>33 then raise exception 'CHECK app view'; end if;
  if (select string_agg(block_no,',') from blocks where box_id=pkt) is distinct from 'B21511' then raise exception 'CHECK PKT-35'; end if;
  execute q into snap2; if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
end $$;
commit;
