-- Owner decision 01-12-2026: Kodllin and the new app run in parallel for a while.
-- So the new app takes its new numbers from a separate high range and never clashes with Kodllin's series.
--   batches P01001…, chocolates CH_1001…, seed barcodes 1000020001… (S20001), block barcodes 3000020001… (B20001),
--   chocolate barcodes 5000020001…, purchases PUR/…/1001 (PS1001), molies <type>/0501… per type.
-- Numbers already given by the new app (e.g. P00336, PS276, S3684) stay as they are.
update number_sequences set last_value = greatest(last_value, 1000)  where scope = '' and kind in ('batch_no', 'chocolate_no', 'purchase_no');
update number_sequences set last_value = greatest(last_value, 20000) where scope = '' and kind in ('barcode_seed', 'barcode_block', 'barcode_chocolate');
update number_sequences set last_value = greatest(last_value, 500)   where kind = 'moly_no';
insert into settings(key, value) values ('number_ranges', '{"new_app_from": {"batch": 1001, "chocolate": 1001, "seed_barcode": 20001, "block_barcode": 20001, "purchase": 1001, "moly": 501}, "reason": "parallel run with Kodllin"}')
on conflict (key) do update set value = excluded.value;
