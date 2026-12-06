-- Pearl CVD · slices become new seeds with their history; where every seed came from (owner 06-12-2026). Backward compatible.
--  · a slice cut at the laser from a block (e.g. a seed-run output block) → new seed S<n>, linked to the block and its batch
--  · origin: purchased (from outside) or from the lab (seed removed from a block, or sliced) — lab seeds need facing + polish before cycle 1
alter table seeds add column if not exists origin text, add column if not exists from_block_id uuid references blocks(id),
  add column if not exists from_batch_id uuid references batches(id);
insert into recipes(name, sort_order) select 'Seed Run', 4 where not exists (select 1 from recipes where lower(name) = 'seed run');

create or replace function seed_origin(p_seed uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select case
    when s.origin = 'slice' then jsonb_build_object('lab', true, 'kind', 'slice', 'text', 'Sliced from block ' || coalesce(bl.block_no, '?')
           || coalesce(' · ' || bt.batch_no, '') || coalesce(' (' || (select name from recipes where id = bt.recipe_id) || ')', ''),
           'block_no', bl.block_no, 'batch_no', bt.batch_no)
    when exists (select 1 from laser_job_outputs o where o.piece_type = 'seed' and o.piece_id = s.id and o.role = 'recovered_seed')
      then jsonb_build_object('lab', true, 'kind', 'seed_removal', 'text', 'Seed removed from block ' || coalesce((select ib.block_no from laser_job_outputs o join laser_job_inputs i on i.id = o.input_id
             join blocks ib on ib.id = i.piece_id where o.piece_type = 'seed' and o.piece_id = s.id and o.role = 'recovered_seed' order by o.id desc limit 1), '?'))
    when s.purchase_id is not null then jsonb_build_object('lab', false, 'kind', 'purchased', 'text', 'Purchased · ' || coalesce((select purchase_no from purchases where id = s.purchase_id), ''))
    else jsonb_build_object('lab', false, 'kind', 'other', 'text', null) end
  from seeds s left join blocks bl on bl.id = s.from_block_id left join batches bt on bt.id = s.from_batch_id where s.id = p_seed
$$;
create or replace function seed_origin_text(p_seed uuid) returns text language sql stable security definer set search_path = public as $$
  select case when (o->>'lab')::boolean then o->>'text' end from seed_origin(p_seed) o
$$;
revoke all on function seed_origin(uuid), seed_origin_text(uuid) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.laser_receive_pkt_block_core(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare jid uuid := (p->>'job_id')::uuid; i laser_job_inputs; bl blocks; v_mode text := p->>'mode'; m jsonb := p->'main'; o jsonb := p->'other';
        sl jsonb; x jsonb; tot numeric; cno text; cid uuid; white uuid; t2 uuid; sd seeds; res jsonb; kids jsonb := '[]'::jsonb; sn bigint; sno text; run_b uuid; run_no text;
begin
  -- a block can be cut or have its seed removed in a PKT job, or in a tag job with Slice / Seed Remove ticked (owner 06-12-2026)
  if (select operation from laser_jobs where id = jid) not in ('pkt','facing') then raise exception 'NOT_A_LASER_JOB'; end if;
  i := laser_input(jid, (p->>'input_id')::uuid);
  if i.piece_type <> 'block' then raise exception 'INPUT_IS_NOT_A_BLOCK'; end if;
  select * into bl from blocks where id = i.piece_id for update;
  select id into white from colors where code = 'WHITE'; select id into t2 from stress_types where code = 'T2';
  if v_mode = 'plate' then v_mode := 'slice'; sl := jsonb_build_array(o);
  elsif v_mode = 'slice' then sl := coalesce(p->'slices', case when o is not null then jsonb_build_array(o) end, '[]'::jsonb);
  elsif v_mode = 'seed_removal' then sl := '[]'::jsonb;
  else raise exception 'MODE_MUST_BE_SEED_REMOVAL_OR_SLICE'; end if;

  if jnum(m,'weight') is null then raise exception 'WEIGHT_REQUIRED (block %)', bl.block_no; end if;
  if v_mode = 'seed_removal' and jnum(o,'weight') is null then raise exception 'BOTH_WEIGHTS_REQUIRED'; end if;
  if v_mode = 'slice' then
    if jsonb_array_length(sl) < 1 then raise exception 'AT_LEAST_ONE_SLICE_REQUIRED'; end if;
    if exists (select 1 from jsonb_array_elements(sl) e where jnum(e.value,'weight') is null or jnum(e.value,'weight') <= 0) then raise exception 'WEIGHT_REQUIRED (every slice)'; end if;
  end if;
  tot := jnum(m,'weight') + case when v_mode = 'seed_removal' then jnum(o,'weight') else (select sum(jnum(e.value,'weight')) from jsonb_array_elements(sl) e) end;
  if tot > i.issue_weight then raise exception 'OUTPUT_WEIGHT_MORE_THAN_INPUT (% > %)', tot, i.issue_weight; end if;
  if v_mode = 'seed_removal' and (bl.seed_id is null or bl.seed_separated or bl.parent_block_id is not null) then
    raise exception 'NO_SEED_ATTACHED_TO_THIS_BLOCK (use slicing)'; end if;

  -- the block keeps its number with its new size
  perform app_event(case v_mode when 'seed_removal' then 'seed_removed' else 'sliced' end);
  update blocks set weight = jnum(m,'weight'), length = coalesce(jnum(m,'length'), length), width = coalesce(jnum(m,'width'), width),
         height = coalesce(jnum(m,'height'), height), size_band_id = coalesce(nullif(m->>'size_band_id','')::uuid, band_for_height(jnum(m,'height')), size_band_id),
         color_id = coalesce(nullif(m->>'color_id','')::uuid, color_id, white), stress_id = coalesce(nullif(m->>'stress_id','')::uuid, stress_id, t2),
         seed_separated = seed_separated or v_mode = 'seed_removal', status = 'available'
   where id = bl.id;
  insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight, length, width, height, photo_id)
  values (jid, i.id, 'same_piece', 'block', bl.id, bl.block_no, jnum(m,'weight'), jnum(m,'length'), jnum(m,'width'), jnum(m,'height'), nullif(m->>'photo_id','')::uuid);

  if v_mode = 'seed_removal' then
    -- the mother seed is separated: same seed number as when it was loaded, available for the next run
    select * into sd from seeds where id = bl.seed_id for update;
    perform app_event('seed_recovered');
    update seeds set weight = jnum(o,'weight'), length = coalesce(jnum(o,'length'), length), width = coalesce(jnum(o,'width'), width),
           height = coalesce(jnum(o,'height'), height), size_band_id = coalesce(nullif(o->>'size_band_id','')::uuid, band_for_height(jnum(o,'height')), size_band_id),
           color_id = coalesce(nullif(o->>'color_id','')::uuid, white), stress_id = coalesce(nullif(o->>'stress_id','')::uuid, t2), status = 'available'
     where id = sd.id;
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight, length, width, height, photo_id)
    values (jid, i.id, 'recovered_seed', 'seed', sd.id, sd.seed_no, jnum(o,'weight'), jnum(o,'length'), jnum(o,'width'), jnum(o,'height'), nullif(o->>'photo_id','')::uuid);
    res := jsonb_build_object('block_no', bl.block_no, 'seed_no', sd.seed_no);
  else
    -- every other slice → a NEW SEED S<n> (owner 06-12-2026), with where it came from: the block and its (seed run) batch
    select bc.batch_id, bt.batch_no into run_b, run_no from batch_cells bc join batches bt on bt.id = bc.batch_id
     where bc.block_id = bl.id order by bt.loaded_at desc nulls last limit 1;
    if run_b is null and bl.chocolate_id is not null then
      select bt.id, bt.batch_no into run_b, run_no from chocolates ch join batches bt on bt.id = ch.batch_id where ch.id = bl.chocolate_id;
    end if;
    for x in select value from jsonb_array_elements(sl) loop
      sn := next_number('barcode_seed'); sno := 'S' || sn;
      perform app_event('sliced');
      perform set_config('app.event_note', 'Sliced from block ' || bl.block_no || coalesce(' · ' || run_no, ''), true);
      insert into seeds(seed_no, barcode, short_code, site_id, size_band_id, color_id, stress_id, weight, length, width, height, status, origin, from_block_id, from_batch_id)
      values (sno, '1' || lpad(sn::text, 9, '0'), sno, bl.site_id,
              coalesce(nullif(x->>'size_band_id','')::uuid, band_for_height(jnum(x,'height'))), coalesce(nullif(x->>'color_id','')::uuid, bl.color_id, white),
              coalesce(nullif(x->>'stress_id','')::uuid, t2), jnum(x,'weight'), jnum(x,'length'), jnum(x,'width'), jnum(x,'height'), 'available', 'slice', bl.id, run_b)
      returning id into cid;
      perform set_config('app.event_note', '', true);
      insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight, length, width, height, photo_id)
      values (jid, i.id, 'child_plate', 'seed', cid, sno, jnum(x,'weight'), jnum(x,'length'), jnum(x,'width'), jnum(x,'height'), nullif(x->>'photo_id','')::uuid);
      kids := kids || to_jsonb(sno);
    end loop;
    res := jsonb_build_object('block_no', bl.block_no, 'child_no', kids->>0, 'children', kids, 'new_seeds', kids);
  end if;
  perform app_event(null);
  update laser_job_inputs set status = 'received', received_at = p_at, mode = v_mode where id = i.id;
  perform floor_add_photos(p->'photos', bl.site_id, 'laser_job', jid, 'laser');
  perform laser_job_totals(jid, p_at);
  return res || jsonb_build_object('job_id', jid, 'loss', i.issue_weight - tot);
end $function$
;

CREATE OR REPLACE FUNCTION public.floor_pieces()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'seeds', coalesce((select jsonb_agg(jsonb_build_array(s.id, s.seed_no, s.barcode, s.weight, s.length, s.width, s.height, seed_origin_text(s.id)))
                       from seeds s where s.status = 'available' and s.site_id = any(array(select visible_site_ids()))), '[]'::jsonb),
    'blocks', coalesce((select jsonb_agg(jsonb_build_array(b.id, b.block_no, b.barcode, b.weight, b.length, b.width, b.height))
                        from blocks b where b.status = 'available' and b.site_id = any(array(select visible_site_ids()))), '[]'::jsonb))
$function$
;

-- piece page: a seed shows where it came from
create or replace function piece_history_v2(p_query text) returns jsonb language sql stable security definer set search_path = public as $$
  select case when r->>'type' = 'seed' then jsonb_set(r, '{piece,origin}', coalesce(seed_origin((r->'piece'->>'id')::uuid), 'null'::jsonb)) else r end
  from (select piece_history_core(short_code_to_query(p_query)) r) x
$$;
