-- 0101 (10-12-2026, prod logs: floor_snapshot ~5 s and 16 statement timeouts a day): batch_now_heights and floor_batch_json look up
-- piece_events by piece_id (+ event_type, newest first) for every cell of every batch. The only index starts with piece_type, so each
-- lookup read most of it (~1.6 ms x cells x batches). Index only: no change to any output.
create index if not exists piece_events_piece_id_type_at_idx on piece_events (piece_id, event_type, at desc);
