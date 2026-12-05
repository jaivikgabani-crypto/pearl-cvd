-- Pearl CVD · a final chocolate may go to the normal laser route (Separate, Remove DLC, Facing), not only PKT (owner 05-12-2026).
-- laser_issue_core is the 0013 laser_issue (renamed in 0024); only the rule that sent final chocolates to PKT is removed.
create or replace function laser_issue_core(p jsonb, p_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
declare jid uuid := (p->>'job_id')::uuid; op text := p->>'operation'; site uuid := (current_device()).site_id; it jsonb; n int := 0;
        ch chocolates; bl blocks; final boolean; tw numeric := 0; jno text;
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
    else raise exception 'BAD_PIECE_TYPE'; end if;
  end loop;
  perform app_event(null);
  if n = 0 then raise exception 'NO_PIECES'; end if;
  update laser_jobs set input_weight = tw where id = jid;
  return jsonb_build_object('job_id', jid, 'job_no', jno);
end $$;
revoke all on function laser_issue_core(jsonb, timestamptz) from public, anon, authenticated;
