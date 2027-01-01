-- One-off, 30-12-2026 (owner): PKT-58 (10 blocks, 232.240 ct) is back from polish PJ/0037, but its blocks still said in_batch
-- from PE08/P00157, which is finished, so no new batch could pick them. Only their status changes.
-- Run first as a dry run: the same block with a raise exception as its last line.
begin isolation level repeatable read;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare pkt uuid := '6c05ef6d-afbc-73b7-b2a5-7962b179507e'; q text; snap text; snap2 text; n int;
begin
  set local lock_timeout = '10s';
  q := format($q$select concat_ws('|', (select md5(string_agg((case when box_id=%1$L then to_jsonb(x)-'status'-'updated_at'-'updated_by' else to_jsonb(x) end)::text,'' order by id)) from blocks x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from storage_boxes x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x))$q$, pkt);
  execute q into snap;
  if exists (select 1 from blocks where box_id=pkt and piece_busy('block',id) is not null) then raise exception 'a block is in use'; end if;
  perform set_config('app.event_note','Back from polish PJ/0037, its batch PE08/P00157 is finished: in stock again (owner 30-12)',true);
  update blocks set status = 'available'
  where box_id = pkt and status = 'in_batch' and block_no between 'B23823' and 'B23832';
  get diagnostics n = row_count; if n<>10 then raise exception 'rows %, not 10', n; end if;
  perform set_config('app.event_note','',true);
  if (select count(*)<>10 or bool_or(status<>'available') from blocks where box_id=pkt) or (select ct from pieces_ct(array(select id from blocks where box_id=pkt))) is distinct from 232.240 then raise exception 'CHECK PKT-58'; end if;
  execute q into snap2; if snap is distinct from snap2 then raise exception 'CHECK something else changed: % -> %', snap, snap2; end if;
end $$;
commit;
