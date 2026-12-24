-- 24-12-2026 (owner): BOX-4 "OK box" barcode scan: 128 scanned pieces + 7 image-only seeds = 135 pcs, 572.436 ct, as PKT-22..PKT-34 in BOX-4.
--  · scan columns 11 and 14 are one packet (PKT-32), with seeds PS113_3 and PS113_20
--  · the 7 image seeds were already in the app with the same ct and size: nothing inserted
--  · 32 pieces back to 'available' with a history line: 23 consumed, B42 (old PMI/0168), 8 out of idle batches PE01/P01001 (10 -> 8 pcs) and PE13/P00321 (37 -> 31 pcs)
--    Their cells get held_at_cycle = 2 + released_at, as a piece pulled at the next cycle: C1 keeps its record and a next cycle does not take them.
--  · ct and sizes are not changed. Cycles, chocolates, laser / polish jobs, BOX-3 (PKT-17..20) and PKT-21 untouched. Runs as Deenanath.
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true),
       set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  okb uuid := '716a367c-f125-4178-bdfa-7c5556f2d787'; b1 uuid := '00c117a9-8a7d-40fa-b5aa-3578e4e6f62b'; b2 uuid := 'e5ce71f4-2650-4a1c-b641-ba2ef48745e7';
  base text := 'CUTOVER_BACKLOG: physically scanned in BOX-4 OK box 24-12-26'; site uuid; q record; r jsonb; n int; bad text;
  blk text; sds text; bxs text; cho text; cyc text; bat text; cel text; las text; lin text; pol text; pop text;
begin
  create temp table pk_box(no int, id uuid, lab text, pcs int, ct numeric) on commit drop;
  insert into pk_box values
    (22, 'b6db6344-87c7-4a46-8fa3-3f850f1ad648'::uuid, '1', 5, 18.370),
    (23, '6dc846cb-9f14-46a5-8595-fe024a12a65d'::uuid, '2', 4, 7.470),
    (24, '4bce5bca-676b-4b0d-9106-93af6a32ed1e'::uuid, '3', 1, 6.380),
    (25, '74af43ff-03b3-44fb-b07c-921b1257c89c'::uuid, '4', 10, 217.390),
    (26, 'e28cb98b-b574-4ba0-aa69-1e2e0d8ce9ab'::uuid, '5', 16, 16.150),
    (27, '7edb8b0b-253c-41eb-9c05-ca34b411020f'::uuid, '6', 25, 21.820),
    (28, '8484b208-f1ef-47cb-bed5-83696f96fcd7'::uuid, '7', 22, 50.071),
    (29, 'e1100505-1fd0-4242-8d4b-073d8402a3fa'::uuid, '8', 18, 39.805),
    (30, 'cee81101-6921-43d3-a99f-4b0b80f6f4c3'::uuid, '9', 13, 19.370),
    (31, 'b46f9d95-3223-4ae3-a1c3-c7b3c06d7aae'::uuid, '10', 7, 99.050),
    (32, 'e8a95945-3e1b-4160-8a92-c864e383ee9d'::uuid, '11/14', 6, 37.660),
    (33, '63a388f1-3963-493a-a4ea-e182aa51ed27'::uuid, '12', 4, 25.090),
    (34, 'c177bdec-8ffe-4829-aed2-37993cee9b8e'::uuid, '13', 4, 13.810);
  create temp table pk_code(no int, ord int, code text) on commit drop;
  insert into pk_code select v.no, x.o, x.c from (values
    (22, '3000002352,3000001175,1000000162,3000001127,1000000253'),
    (23, 'pe05/p00183/b18/2,pe05/p00183/b14/3,pe05/p00183/b15/2,pe05/p00183/b18/3'),
    (24, '3000001826'),
    (25, '1000000403,1000000396,3000002704,3000002705,3000003472,261125/20/20/3.01-4.00/SC01/PS125_17,271125/20/20/4.01-5.00/SC01/PS126_9,271125/20/20/4.01-5.00/SC01/PS126_10,261125/20/20/3.01-4.00/SC01/PS125_16,261125/20/20/2.01-3.00/SC01/PS123_6'),
    (26, '3000000030,3000000570,3000000571,3000002529,1000000601,3000001130,3000000145,3000002356,3000000141,1000000105,1000000132,1000003152,3000001402,1000000123,1000001207,1000001362'),
    (27, '1000001059,1000000128,3000000878,3000000225,3000000707,3000000856,3000000870,3000000232,3000000715,3000002372,3000000231,3000001815,3000001817,1000003149,1000003151,3000001406,1000001367,1000000130,3000000677,3000001407,3000000142,3000000690,3000000864,1000000136,3000001819'),
    (28, '3000000517,1000001667,1000001671,1000002709,3000003483,3000000528,3000000520,3000000042,3000000040,3000000039,3000000037,3000000038,3000000041,1000000947,3000000518,3000000978,1000001672,3000002444,3000002426,1000001675,3000000714,1000000550'),
    (29, '1000000424,3000000461,3000000456,3000000458,3000000752,3000000757,3000000756,3000000755,1000000185,3000000396,1000002322,1000002323,1000001317,1000001327,3000000862,3000003326,3000003328,3000003330'),
    (30, '1000003346,1000003348,1000003342,1000003328,1000003733,1000003727,1000003728,1000003723,1000003720,1000003721,3000003276,3000003332,3000003323'),
    (31, '1000000384,1000000400,1000000254,1000000255,1000000258,1000000256,1000000257'),
    (32, '3000000635,1000000222,3000000768,1000000217,241125/10/10/4.01-5.00/SC01/PS113_3,241125/10/10/4.01-5.00/SC01/PS113_20'),
    (33, '3000001824,3000001828,3000001825,3000001829'),
    (34, '1000002742,1000001132,1000002741,1000001233')) v(no, l), unnest(string_to_array(v.l, ',')) with ordinality x(c, o);
  create temp table pk_piece on commit drop as
    select c.no, c.ord, c.code, 'block'::text t, k.id, k.short_code sc, k.block_no pno, k.status old, k.weight, k.box_id, k.site_id, k.deleted_at from pk_code c join blocks k on k.barcode = c.code or upper(k.block_no) = upper(c.code)
    union all select c.no, c.ord, c.code, 'seed', s.id, s.short_code, s.seed_no, s.status, s.weight, s.box_id, s.site_id, s.deleted_at from pk_code c join seeds s on s.barcode = c.code or s.seed_no = c.code;

  -- guards
  select site_id into site from storage_boxes where id = okb and box_no = 'BOX-4' and name = 'OK box' and active for update;
  if site is null then raise exception 'BOX-4 not found'; end if;
  if (select last_value from number_sequences where kind = 'packet_no' and scope = '') <> 21 then raise exception 'the next packet is not PKT-22'; end if;
  if (select count(*) from pk_piece) <> 135 or (select count(distinct id) from pk_piece) <> 135 or (select count(distinct code) from pk_code) <> 135 then raise exception 'not 135 different pieces'; end if;
  select string_agg(sc, ', ') into bad from pk_piece where box_id is not null or deleted_at is not null or site_id <> site;
  if bad is not null then raise exception 'in a box, deleted or at another site: %', bad; end if;
  if (select count(*) from pk_piece where old = 'available') <> 103 or (select count(*) from pk_piece where old = 'consumed') <> 23
     or (select string_agg(sc, ',') from pk_piece where old = 'at_laser') is distinct from 'B42'
     or (select string_agg(sc, ',' order by sc) from pk_piece where old = 'in_batch') is distinct from 'B3276,B3323,B3326,B3328,B3330,B3332,B570,B571' then raise exception 'statuses are not as looked up'; end if;
  select string_agg('PKT-' || b.no, ', ') into bad from pk_box b where (select count(*) from pk_piece p where p.no = b.no) <> b.pcs or (select sum(weight) from pk_piece p where p.no = b.no) <> b.ct;
  if bad is not null then raise exception 'pieces or ct differ: %', bad; end if;
  if (select count(*) from seeds s join (values ('PS125_17', 21.320, 18.78, 18.51, 3.55), ('PS126_9', 32.480, 20.04, 19.94, 4.71), ('PS126_10', 33.320, 19.74, 19.64, 4.96), ('PS125_16', 21.970, 18.77, 18.37, 3.66),
        ('PS123_6', 17.120, 18.63, 18.40, 2.94), ('PS113_3', 8.270, 11.03, 10.80, 4.01), ('PS113_20', 7.010, 10.92, 10.67, 4.16)) v(c, w, l, wd, h)
        on split_part(s.seed_no, '/', 6) = v.c and s.weight = v.w and s.length = v.l and s.width = v.wd and s.height = v.h where s.id in (select id from pk_piece)) <> 7 then raise exception 'the 7 image seeds differ from their labels'; end if;
  if (select count(*) from batches where id in (b1, b2) and status = 'growing') <> 2 or exists (select 1 from cycles where batch_id in (b1, b2) and (status = 'running' or cycle_no > 1) and deleted_at is null) then raise exception 'PE01/P01001 or PE13/P00321 is not idle after C1'; end if;
  select string_agg(p.sc, ', ') into bad from pk_piece p where p.old <> 'in_batch' and exists (select 1 from batch_cells c join batches b on b.id = c.batch_id
     where coalesce(c.seed_id, c.block_id) = p.id and c.released_at is null and c.deleted_at is null and b.deleted_at is null and b.status in ('loaded', 'growing'));
  if bad is not null then raise exception 'in a live batch: %', bad; end if;
  select string_agg(p.sc, ', ') into bad from pk_piece p where exists (select 1 from laser_job_inputs i join laser_jobs j on j.id = i.job_id where i.piece_id = p.id and i.status = 'pending' and j.status in ('issued', 'partly_received') and j.deleted_at is null)
     or exists (select 1 from polish_job_pieces i join polish_jobs j on j.id = i.job_id where i.piece_id = p.id and j.status = 'issued' and j.deleted_at is null)
     or exists (select 1 from owner_issue_pieces i join owner_issues o on o.id = i.issue_id where i.piece_id = p.id and o.status = 'issued' and o.deleted_at is null);
  if bad is not null then raise exception 'on an open laser / polish / owner job: %', bad; end if;
  blk := (select md5(string_agg((case when x.id in (select id from pk_piece) then to_jsonb(x) - 'status' - 'box_id' - 'updated_at' - 'updated_by' - 'device_id' else to_jsonb(x) end)::text, '' order by x.id)) from blocks x);
  sds := (select md5(string_agg((case when x.id in (select id from pk_piece) then to_jsonb(x) - 'status' - 'box_id' - 'updated_at' - 'updated_by' - 'device_id' else to_jsonb(x) end)::text, '' order by x.id)) from seeds x);
  bxs := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from storage_boxes x where x.id not in (select id from pk_box));
  cho := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from chocolates x);
  cyc := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x);
  bat := (select md5(string_agg((case when x.id in (b1, b2) then to_jsonb(x) - 'total_pieces' - 'updated_at' - 'updated_by' - 'device_id' else to_jsonb(x) end)::text, '' order by x.id)) from batches x);
  cel := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x where not (x.batch_id in (b1, b2) and x.block_id in (select id from pk_piece)));
  las := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_jobs x);
  lin := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_job_inputs x);
  pol := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from polish_jobs x);
  pop := (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from polish_job_pieces x);

  -- 1. the 32 pieces: out of the 2 idle batches (as pulled at the next cycle, so C1 keeps its record), then back to stock with a history line
  update batch_cells set held_at_cycle = 2, hold_reason = base, released_at = now(), released_to = 'BOX-4 OK box (CUTOVER_BACKLOG 24-12-2026)'
   where batch_id in (b1, b2) and block_id in (select id from pk_piece where old = 'in_batch') and held_at_cycle is null and released_at is null;
  get diagnostics n = row_count; if n <> 8 then raise exception '% of 8 cells released', n; end if;
  update batches b set total_pieces = (select count(*) from batch_cells c where c.batch_id = b.id and c.held_at_cycle is null and c.deleted_at is null) where b.id in (b1, b2);
  for q in select p.*, case p.old when 'consumed' then ' (was consumed)' when 'at_laser' then ' (was at laser, PMI/0168 of 19-01-26)'
                     else (select ' (was in ' || b.batch_no || ', cell ' || c.cell_no || ')' from batch_cells c join batches b on b.id = c.batch_id where c.block_id = p.id and b.id in (b1, b2)) end why
             from pk_piece p where p.old <> 'available' loop
    perform set_config('app.event_note', base || q.why, true);
    if q.t = 'seed' then update seeds set status = 'available' where id = q.id; else update blocks set status = 'available' where id = q.id; end if;
  end loop;
  perform set_config('app.event_note', '', true);

  -- 2. the 13 packets, in BOX-4 (box_create takes blocks only, seeds go in by box_id)
  for q in select b.*, (select coalesce(jsonb_agg(p.id order by p.ord), '[]'::jsonb) from pk_piece p where p.no = b.no and p.t = 'block') blocks,
                  (select count(*) from pk_piece p where p.no = b.no and p.t = 'block') nb, (select count(*) from pk_piece p where p.no = b.no and p.t = 'seed') ns from pk_box b order by b.no loop
    r := box_create(jsonb_build_object('box_id', q.id, 'purpose', 'packet', 'site_id', site, 'block_ids', q.blocks, 'name', 'OK · Pkt ' || q.lab || ' (' || q.pcs || case when q.pcs = 1 then ' pc)' else ' pcs)' end,
           'note', 'CUTOVER_BACKLOG: BOX-4 OK box barcode scan 24-12-26 · ' || q.nb || ' blocks + ' || q.ns || ' seeds · ' || q.ct || ' ct'), now());
    if r->>'box_no' <> 'PKT-' || q.no then raise exception 'expected PKT-%, got %', q.no, r->>'box_no'; end if;
    update seeds set box_id = q.id where id in (select p.id from pk_piece p where p.no = q.no and p.t = 'seed');
    perform box_edit(jsonb_build_object('box_id', q.id, 'in_box_id', okb), now());
  end loop;

  -- checks before commit
  select string_agg('PKT-' || b.no, ', ') into bad from pk_box b
   where (select count(*) from pk_piece p left join blocks k on k.id = p.id left join seeds s on s.id = p.id where p.no = b.no and coalesce(k.box_id, s.box_id) = b.id and coalesce(k.status, s.status) = 'available') <> b.pcs
      or (select count(*) from blocks where box_id = b.id) + (select count(*) from seeds where box_id = b.id) <> b.pcs
      or not exists (select 1 from storage_boxes x where x.id = b.id and x.in_box_id = okb and x.active);
  if bad is not null then raise exception 'packet contents differ: %', bad; end if;
  if (select count(*) from storage_boxes where in_box_id = okb) <> 14 then raise exception 'BOX-4 does not hold 14 packets'; end if;
  if (select count(*) from piece_events e join pk_piece p on p.id = e.piece_id where e.note like base || '%' and p.old <> 'available' and e.to_status = 'available') <> 32 then raise exception 'not 32 history lines'; end if;
  if (select array_agg(total_pieces order by batch_no) from batches where id in (b1, b2)) <> array[8, 31] then raise exception 'batch piece counts differ'; end if;
  if (select md5(string_agg((case when x.id in (select id from pk_piece) then to_jsonb(x) - 'status' - 'box_id' - 'updated_at' - 'updated_by' - 'device_id' else to_jsonb(x) end)::text, '' order by x.id)) from blocks x) is distinct from blk then raise exception 'a block changed'; end if;
  if (select md5(string_agg((case when x.id in (select id from pk_piece) then to_jsonb(x) - 'status' - 'box_id' - 'updated_at' - 'updated_by' - 'device_id' else to_jsonb(x) end)::text, '' order by x.id)) from seeds x) is distinct from sds then raise exception 'a seed changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from storage_boxes x where x.id not in (select id from pk_box)) is distinct from bxs then raise exception 'another box or packet changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from chocolates x) is distinct from cho then raise exception 'a chocolate changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from cycles x) is distinct from cyc then raise exception 'a cycle changed'; end if;
  if (select md5(string_agg((case when x.id in (b1, b2) then to_jsonb(x) - 'total_pieces' - 'updated_at' - 'updated_by' - 'device_id' else to_jsonb(x) end)::text, '' order by x.id)) from batches x) is distinct from bat then raise exception 'a batch changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from batch_cells x where not (x.batch_id in (b1, b2) and x.block_id in (select id from pk_piece))) is distinct from cel then raise exception 'another batch cell changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_jobs x) is distinct from las then raise exception 'a laser job changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from laser_job_inputs x) is distinct from lin then raise exception 'a laser job piece changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from polish_jobs x) is distinct from pol then raise exception 'a polish job changed'; end if;
  if (select md5(string_agg(to_jsonb(x)::text, '' order by x.id)) from polish_job_pieces x) is distinct from pop then raise exception 'a polish job piece changed'; end if;
end $$;
commit;
