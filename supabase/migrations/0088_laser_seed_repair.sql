-- 0088 Seeds in laser jobs for repair (owner 09-12-2026): a seed can go to the laser for facing / rework only.
-- Issue, receive (facing: weight / size back) and cancel handle seeds; cutting / PKT stay blocks and chocolates.
alter table laser_job_inputs drop constraint laser_job_inputs_piece_type_check;
alter table laser_job_inputs add constraint laser_job_inputs_piece_type_check check (piece_type in ('chocolate', 'block', 'seed'));

CREATE OR REPLACE FUNCTION public.laser_issue_core(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare jid uuid := (p->>'job_id')::uuid; op text := p->>'operation'; site uuid := (current_device()).site_id; it jsonb; n int := 0;
        ch chocolates; bl blocks; sd seeds; final boolean; tw numeric := 0; jno text;
begin
  if exists (select 1 from laser_jobs where id = jid) then return (select jsonb_build_object('job_id', id, 'job_no', job_no) from laser_jobs where id = jid); end if;
  if op not in ('facing','pkt') then raise exception 'BAD_OPERATION'; end if;
  if nullif(p->>'person_id','') is null and nullif(p->>'party_id','') is null then raise exception 'ISSUE_TO_REQUIRED'; end if;
  jno := 'LJ/' || lpad(next_number('laser_job')::text, 4, '0');
  insert into laser_jobs(id, job_no, site_id, operation, issued_to_person, issued_to_party, issued_by, issued_at, challan_no, rate_basis, rate, gate_out_at, notes)
  values (jid, jno, site, op, nullif(p->>'person_id','')::uuid, nullif(p->>'party_id','')::uuid, current_person_id(), p_at,
          nullif(p->>'challan_no',''), nullif(p->>'rate_basis',''), jnum(p,'rate'), nullif(p->>'gate_out_at','')::timestamptz, nullif(p->>'notes',''));
  perform app_event('issued');
  for it in select value from jsonb_array_elements(coalesce(p->'pieces','[]'::jsonb)) loop
    n := n + 1;
    if it->>'piece_type' = 'chocolate' then
      select * into ch from chocolates where id = (it->>'piece_id')::uuid for update;
      if ch.id is null or ch.site_id <> site then raise exception 'UNKNOWN_CHOCOLATE'; end if;
      if ch.status <> 'available' then raise exception 'NOT_AVAILABLE % (is %)', ch.chocolate_no, ch.status; end if;
      final := coalesce((select is_final from cycles where id = ch.origin_cycle_id), false);
      if op = 'pkt' and not final then raise exception 'ONLY_FINAL_CHOCOLATES_GO_TO_PKT (%)', ch.chocolate_no; end if;
      -- a final chocolate may also go to Separate / Remove DLC (owner 05-12-2026): its pieces keep their numbers and become finished pieces
      insert into laser_job_inputs(id, job_id, piece_type, piece_id, piece_no, issue_weight, issue_length, issue_width, issue_height)
      values (coalesce(nullif(it->>'input_id','')::uuid, gen_random_uuid()), jid, 'chocolate', ch.id, ch.chocolate_no, coalesce(ch.current_weight, ch.weight), ch.length, ch.width, ch.height);
      update chocolates set status = 'at_laser' where id = ch.id;
      tw := tw + coalesce(ch.current_weight, ch.weight, 0);
    elsif it->>'piece_type' = 'block' then
      select * into bl from blocks where id = (it->>'piece_id')::uuid for update;
      if bl.id is null or bl.site_id <> site then raise exception 'UNKNOWN_BLOCK'; end if;
      if bl.status <> 'available' then raise exception 'NOT_AVAILABLE % (is %)', bl.block_no, bl.status; end if;
      insert into laser_job_inputs(id, job_id, piece_type, piece_id, piece_no, issue_weight, issue_length, issue_width, issue_height)
      values (coalesce(nullif(it->>'input_id','')::uuid, gen_random_uuid()), jid, 'block', bl.id, bl.block_no, bl.weight, bl.length, bl.width, bl.height);
      update blocks set status = 'at_laser' where id = bl.id;
      tw := tw + coalesce(bl.weight, 0);
    elsif it->>'piece_type' = 'seed' then
      -- a seed for repair (owner 09-12-2026): facing / rework only
      if op <> 'facing' then raise exception 'SEEDS_GO_TO_FACING_ONLY'; end if;
      select * into sd from seeds where id = (it->>'piece_id')::uuid for update;
      if sd.id is null or sd.site_id <> site then raise exception 'UNKNOWN_SEED'; end if;
      if sd.status <> 'available' then raise exception 'NOT_AVAILABLE % (is %)', sd.seed_no, sd.status; end if;
      insert into laser_job_inputs(id, job_id, piece_type, piece_id, piece_no, issue_weight, issue_length, issue_width, issue_height)
      values (coalesce(nullif(it->>'input_id','')::uuid, gen_random_uuid()), jid, 'seed', sd.id, sd.seed_no, sd.weight, sd.length, sd.width, sd.height);
      update seeds set status = 'at_laser' where id = sd.id;
      tw := tw + coalesce(sd.weight, 0);
    else raise exception 'BAD_PIECE_TYPE'; end if;
  end loop;
  perform app_event(null);
  if n = 0 then raise exception 'NO_PIECES'; end if;
  update laser_jobs set input_weight = tw where id = jid;
  return jsonb_build_object('job_id', jid, 'job_no', jno);
end $function$;

CREATE OR REPLACE FUNCTION public.laser_receive_facing_core(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare jid uuid := (p->>'job_id')::uuid; r jsonb; i laser_job_inputs; w numeric; warn text[] := '{}';
begin
  if (select operation from laser_jobs where id = jid) <> 'facing' then raise exception 'NOT_A_FACING_JOB'; end if;
  for r in select value from jsonb_array_elements(coalesce(p->'rows','[]'::jsonb)) loop
    i := laser_input(jid, (r->>'input_id')::uuid);
    w := jnum(r,'weight');
    if w is null or w <= 0 then raise exception 'WEIGHT_REQUIRED %', i.piece_no; end if;
    if w > i.issue_weight then raise exception 'WEIGHT_CANNOT_GROW % (% > %)', i.piece_no, w, i.issue_weight; end if;
    if jnum(r,'length') > i.issue_length or jnum(r,'width') > i.issue_width then warn := warn || (i.piece_no || ' L/W grew'); end if;
    perform app_event('faced');
    if i.piece_type = 'chocolate' then
      update chocolates set current_weight = w, length = coalesce(jnum(r,'length'), length), width = coalesce(jnum(r,'width'), width),
             height = coalesce(jnum(r,'height'), height), status = 'available' where id = i.piece_id;
    elsif i.piece_type = 'seed' then
      update seeds set weight = w, length = coalesce(jnum(r,'length'), length), width = coalesce(jnum(r,'width'), width),
             height = coalesce(jnum(r,'height'), height), status = 'available' where id = i.piece_id;
    else
      update blocks set weight = w, length = coalesce(jnum(r,'length'), length), width = coalesce(jnum(r,'width'), width),
             height = coalesce(jnum(r,'height'), height), size_band_id = coalesce(band_for_height(jnum(r,'height')), size_band_id), status = 'available'
       where id = i.piece_id;
    end if;
    perform app_event(null);
    insert into laser_job_outputs(job_id, input_id, role, piece_type, piece_id, piece_no, weight, length, width, height, photo_id)
    values (jid, i.id, 'same_piece', i.piece_type, i.piece_id, i.piece_no, w, jnum(r,'length'), jnum(r,'width'), jnum(r,'height'), nullif(r->>'photo_id','')::uuid);
    update laser_job_inputs set status = 'received', received_at = p_at, mode = 'facing' where id = i.id;
  end loop;
  perform floor_add_photos(p->'photos', (select site_id from laser_jobs where id = jid), 'laser_job', jid, 'laser');
  perform laser_job_totals(jid, p_at);
  return jsonb_build_object('job_id', jid, 'warnings', to_jsonb(warn));
end $function$;

CREATE OR REPLACE FUNCTION public.laser_cancel(p jsonb, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare jid uuid := (p->>'job_id')::uuid; i laser_job_inputs; n int := 0;
begin
  if not can('laser.supervise') then raise exception 'ONLY_SUPERVISOR_CAN_CANCEL'; end if;
  if nullif(p->>'reason','') is null then raise exception 'REASON_REQUIRED'; end if;
  perform app_event('laser_cancelled');
  for i in select * from laser_job_inputs where job_id = jid and status = 'pending' for update loop
    if i.piece_type = 'chocolate' then update chocolates set status = 'available' where id = i.piece_id and status = 'at_laser';
    elsif i.piece_type = 'seed' then update seeds set status = 'available' where id = i.piece_id and status = 'at_laser';
    else update blocks set status = 'available' where id = i.piece_id and status = 'at_laser'; end if;
    update laser_job_inputs set status = 'cancelled' where id = i.id; n := n + 1;
  end loop;
  perform app_event(null);
  if n = 0 then raise exception 'NOTHING_PENDING_TO_CANCEL'; end if;
  update laser_jobs set status = case when exists (select 1 from laser_job_inputs where job_id = jid and status = 'received') then 'received' else 'cancelled' end,
         cancel_reason = p->>'reason' where id = jid;
  perform laser_back_to_batch(jid);
  return jsonb_build_object('cancelled', n);
end $function$;
