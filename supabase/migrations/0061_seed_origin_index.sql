-- Pearl CVD · fast seed origin lookups for the layout piece list (owner 06-12-2026)
create index if not exists laser_job_outputs_seed_piece_idx on laser_job_outputs (piece_id) where piece_type = 'seed';
