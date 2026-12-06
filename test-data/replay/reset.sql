-- Back to a clean DB (master data kept): every transactional table emptied, machines idle, number sequences as after the migrations.
-- LOCAL replay database only.
truncate audit_log, sync_inbox, person_sessions, devices, checklist_run_steps, checklist_runs, machine_state_log,
  readings, photos, piece_events, cycle_cell_heights, cycles, batch_cells, batch_molies, batches,
  laser_job_outputs, laser_job_inputs, laser_jobs, polish_job_pieces, polish_jobs, owner_issue_pieces, owner_issues,
  dept_transfer_lines, dept_transfers, purchase_lines, purchases, chocolates, blocks, seeds, molies,
  utility_readings, import_mismatches, import_raw, import_runs cascade;
update machine_state set state = 'prep_needed', batch_id = null, cycle_id = null, checklist_run_id = null, down_reason = null,
  since = '2026-05-01T00:00:00+05:30', updated_at = '2026-05-01T00:00:00+05:30';
delete from number_sequences where kind not in ('batch_no','chocolate_no','purchase_no','barcode_block','barcode_chocolate','barcode_seed');
update number_sequences set last_value = case when kind like 'barcode_%' then 20000 else 1000 end;
update people set pin_failed_count = 0, pin_locked_until = null;
delete from auth.users where email like 'replay-%@test.pearl.local' or email like 'probe%';
