-- 26-12-2026: PE26 DEC04-26 (9 pcs, 3-3-3) made ready for Cycle 1, as P1156 / P1157; the 19:06 IST chamber load moves to it from P1134 (owner request). CUTOVER_BACKLOG.
--  · status 'loaded', machine_id null + ident PE26 / DEC04-26 (the start puts it on the machine). No cycle; PE26 stays available
--  · bulk weight only (81.930 ct on the batch), no weight or L x W per piece. Seed size 18 is implied: 81.930 ct at 1.6389 mm over 9 pcs = 17.8 mm square (3-3-3 needs 77.1 mm, fits 80)
--  · moly as text only: the sheet has no moly numbers, the operator picks them at Start cycle
--  · P1134's batch, pieces and completed cycle untouched; no new recipe
begin;
select set_config('request.jwt.claims', json_build_object('sub','8061ee82-a95b-48d1-b8a6-3cbd55c522fe','role','authenticated')::text, true), set_config('app.sync_person_id', '125e995b-e3e8-4f56-877c-fc230383d452', true);

do $$
declare
  site uuid := 'd7e2bd39-c3d7-4583-8adc-58d747fc59e6'; pe26 uuid := '2b1daeda-7438-421d-9123-0186b3dfa190'; p1134 uuid := '00a6c28f-b26a-4c86-83ce-719fcfb1afe3'; stg uuid := '696f2cd3-89fa-444d-9d7a-3d8046618633';
  ht numeric[] := array[1.65,1.67,1.66, 1.57,1.57,1.74, 1.73,1.52,1.64];
  bid uuid := gen_random_uuid(); bno text; sid uuid; sn bigint; i int; q text; snap text; snap2 text;
begin
  q := format($q$select concat_ws('|',
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batches x where id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from batch_cells x where batch_id<>%1$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycles x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from seeds x where id not in (select seed_id from batch_cells where batch_id=%1$L)), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from blocks x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from chocolates x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by machine_id)) from machine_state x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from recipes x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from molies x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from laser_jobs x), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from polish_jobs x),
    (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_stages x where id<>%2$L), (select md5(string_agg(to_jsonb(x)::text,'' order by id)) from cycle_leak_tests x))$q$, bid, stg);
  execute q into snap;

  -- guards
  if (select sum(x) from unnest(ht) x)<>14.75 then raise exception 'heights do not add up to 14.75'; end if;
  if (run_name_taken('DEC04-26',pe26,site,null)).id is not null then raise exception 'PE26 DEC04-26 already exists'; end if;
  if (select state::text from machine_state where machine_id=pe26)<>'available' or exists (select 1 from cycles where machine_id=pe26 and status='running' and deleted_at is null) then raise exception 'PE26 is not available'; end if;
  if (select name from recipes where id='0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc') is distinct from 'Main Run' then raise exception 'Main Run'; end if;
  if not exists (select 1 from cycle_stages where id=stg and batch_id=p1134 and machine_id=pe26 and stage='chamber_load' and cycle_id is null and deleted_at is null) then raise exception 'chamber load changed'; end if;

  bno := 'P'||next_number('batch_no');
  insert into batches(id,batch_no,machine_id,site_id,recipe_id,start_type,seed_size,holder_size,no_of_moly,moly_stacking_text,seed_make,layout,notes,total_pieces,total_weight,loaded_at,status,ident_machine_id,ident_run,former_nos)
  values (bid,bno,null,site,'0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc','batch',18,80,2,'5mm Flat 80Ø + 4.0/0.5(48) 60Ø','MSV','{"rows":[3,3,3],"size":18}'::jsonb,
    'CUTOVER_BACKLOG: Seed growing; Source PE-14-Oct-01-26 (not in DB) — 9 pcs (2 of the 9 pcs each consist of 2 smaller sub-pieces; raw 4-3-4 grid readings: R1 1.66+1.65 pair, 1.65, 1.67; R2 1.57, 1.57, 1.74; R3 1.66+1.62 pair, 1.73, 1.52; sheet avg 1.64 mm); Sheet recipe G.G. (H2 500 sccm, using default Main Run); Microscope sd. · Size 18 mm is implied from the bulk weight, not measured',
    9,81.930,now(),'loaded',pe26,'DEC04-26','[]'::jsonb);
  for i in 1..9 loop
    sn := next_number('barcode_seed'); sid := gen_random_uuid();
    perform set_config('app.event_note','CUTOVER_BACKLOG: loaded into '||bno||' (PE26 DEC04-26) cell '||i||case i when 3 then ' · split pair 1.66 + 1.65' when 9 then ' · split pair 1.66 + 1.62' else '' end,true);
    insert into seeds(id,seed_no,barcode,lot_no,site_id,height,status) values (sid,'S'||sn,'1'||lpad(sn::text,9,'0'),'PE14/OCT01-26',site,ht[i],'in_batch');
    insert into batch_cells(batch_id,cell_no,row,col,x_mm,y_mm,piece_type,seed_id,start_height,added_at_cycle)
    values (bid,i,(i-1)/3+1,(i-1)%3+1,((i-1)%3-1)*18.5,((i-1)/3-1)*18.5,'seed',sid,ht[i],1);
  end loop;
  perform set_config('app.event_note','',true);
  update cycle_stages set batch_id=bid where id=stg;

  -- checks before commit
  if not exists (select 1 from batches where id=bid and status='loaded' and recipe_id='0cd1ca90-92ca-42ba-85fc-e37a63b8ecbc' and total_pieces=9) or (run_name_taken('DEC04-26',pe26,site,null)).id is distinct from bid then raise exception 'batch'; end if;
  if exists (select 1 from cycles where batch_id=bid) then raise exception 'has a cycle'; end if;
  if (select count(*)<>9 or sum(c.start_height)<>14.75 or sum(s.height)<>14.75 from batch_cells c join seeds s on s.id=c.seed_id where c.batch_id=bid and s.status='in_batch') then raise exception 'pieces'; end if;
  if batch_weight_now(bid) is distinct from 81.930 then raise exception 'weight reads %', batch_weight_now(bid); end if;
  if (select batch_id from cycle_stages where id=stg)<>bid then raise exception 'chamber load'; end if;
  execute q into snap2;
  if snap is distinct from snap2 then raise exception 'something else changed: % -> %', snap, snap2; end if;
end $$;
commit;
