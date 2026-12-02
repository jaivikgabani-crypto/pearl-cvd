# Progress

## 02-12-2026 · Utilities: chiller, H2 generator, gas bank, RO water, water tank, cylinder change + admin-made forms; Kodllin history imported. DB tests 87, e2e utilities = 11.

## 02-12-2026 · Scanning works on all phones (bundled reader, offline), 📷 scan-many in Laser Issue/Transfer, labels printed at exact 3-dot bars with quiet zones. e2e scan = 5.

## 02-12-2026 · Laser chocolate PKT: cell by cell with a photo each, then review (paste from Excel kept as shortcut). e2e phase 4 = 14.

## 02-12-2026 · Laser block PKT: Remove seed or choose number of parts (2,3,4…); pieces entered one at a time, photo per piece, then review (migration 0018, phase-6). DB tests 77, e2e phase 4 = 12.

## Phase 0 · Kodllin rescue backup — DONE (01-12-2026)
- [x] All Kodllin data (lists + per-record details) downloaded read-only; counts match Kodllin totals
- [x] 12,587 photos (14 GB) downloaded
- [x] Everything in Google Drive "Kodllin Backup 01-12-2026" (sizes verified)
- [ ] Second offline copy on external disk (owner)
- [ ] Final top-up export just before cutover

## Phase 1 · Foundation — BUILT, awaiting deploy + owner OK
- [x] Next.js PWA (manifest, icons, service worker), Tailwind
- [x] Supabase schema: companies, sites, areas, departments, stock locations, people, person_sites, devices, person_sessions, masters, machines, machine models, checklists, settings, number sequences, audit log, sync inbox
- [x] RLS by role + site; audit triggers on every table
- [x] Masters seeded from Kodllin (30 machines, 41 reasons, 27 sizes, 92 moly types, colors, stress, processes, 8-step checklist)
- [x] Device sign-in, person picker, PIN pad (online + offline), first-PIN setup, PIN reset, lockout
- [x] Outbox + sync badge (pending / offline / conflicts / last sync)
- [x] Machine board grouped by site → area (offline copy)
- [x] Admin: people, add machine (code suggestion), devices (server route creates sign-in account)
- [x] Tests: 15 unit (formulas, IDs, outbox, PIN) · 18 database (RLS/PIN/sync) · 11 end-to-end on phone viewport incl. offline
- [x] Pushed to GitHub (jaivikgabani-crypto/pearl-cvd)
- [x] Deployed to Vercel: https://pearl-cvd.vercel.app (Next.js upgraded to 15.5.29 for CVE-2025-66478)
- [x] First office device (Office PC 1) + Admin person created
- [ ] Vercel Deployment Protection: production must be reachable by phones without a Vercel login (owner to change)
- [ ] Install on an Android phone, sign in, switch person by PIN, see 30 machines (owner check)

## Phase 2 · Machine floor core — DONE (owner OK 01-12-2026, live)
- [x] Schema: machine_state + log, checklist runs/steps, batches + cells + molies, cycles + per-cell heights + metrics, readings (PLC-ready), photos; minimal seeds/blocks/chocolates/molies
- [x] Kodllin piece snapshot loaded for loading batches (3,644 seeds, 3,450 blocks, 217 molies); 13 duplicate Kodllin block numbers found (PE19/P00048/B31–B43) → decide in Phase 6
- [x] Server rules on sync: state order, checklist before start, cells 1..n inside round holder, piece in one active batch, seed < holder size, plotting/result photos required, late-start reason, metrics with Kodllin formulas, chocolate CH_ + barcode, batch PEnn/Pnnnnn after P00335
- [x] Screens: live machine board, machine page (actions in order), 8-step checklist with PIN per step, load batch (round grid + piece search + moly stack builder), start cycle, readings (prefilled), end cycle (live µm/h, MKB, net weight), machine photos, mark down/up, sync/conflicts page
- [x] Photos compressed on phone (≤1600 px), queued offline, uploaded to Supabase Storage before their entry syncs
- [x] Admin: edit machine kW/area, rename people
- [x] Tests: 21 unit · 35 database (17 floor cycle + 18 RLS) · Phase 1 e2e 11 · Phase 2 airplane-mode e2e 14 (full cycle offline → syncs, metrics 7.64 µm/h match)
- [x] Owner OK, merged to main (production)

## Phase 3 · Pieces & stock — DONE (owner OK 01-12-2026, live)
- [x] Purchases (seed / moly / consumable) by supervisor/admin; numbers continue Kodllin: PUR/DDMMYY/0276, PS276, seeds DDMMYY/L/W/band/SC01/PS276_k, barcodes 1xxxxxxxxx, molies <type code>/nnnn per type
- [x] Seed entry: rows with defaults WHITE/T2, size band auto from height (family 10/15/20), paste from Excel
- [x] piece_events ledger written by database triggers on every seed/block/chocolate change; 7,094 starting rows for the Kodllin snapshot
- [x] Scrap / undo scrap (supervisor/admin, reason required, recorded in history)
- [x] Stock screens: totals, seeds by size band, molies by type, lists with search/status/size/paging, purchases
- [x] Barcode labels (Code128): 50×25 mm thermal or A4 3-across
- [x] Scan: camera barcode reader or typed number → piece page with links, batches, cycles, photos, full history
- [x] Navigation for everyone: Machines · Scan · Stock (+ Admin)
- [x] Tests: 21 unit · 46 database · e2e Phase 1 (11), Phase 2 (14), Phase 3 (10)
- [x] Owner OK, merged to main; label print fix (no blank labels) and short codes S/B/C live

## Phase 4 · Laser & transfers — DONE (owner OK 01-12-2026, live)
- [x] Laser jobs LJ/nnnn: issue (facing or cutting/PKT) to in-house operator or outside party (challan, rate per ct/piece, gate-out/in, charge); pieces locked at laser
- [x] Receive FACING: same piece back, new weight/L/W/H, live loss; faced chocolate height becomes every cell's start height for the next cycle; chocolate at laser cannot start a cycle
- [x] Receive PKT chocolate → blocks: one row per grid cell; seed cell → new block <batch>/Bn (lowest free n, fills gaps, continues Kodllin numbers), block cell → same number; broken bits as scrap rows; chocolate consumed
- [x] Receive PKT block: seed removal (seed back to available seeds, re-banded) or plate slicing (child <block>/n, parent link); defaults WHITE/T2/size from height
- [x] Rules: output ≤ input (refused), L/W growth warned; supervisor cancel + correct (audited); every step in the piece history ledger
- [x] Pending-at-laser list with ageing and alert after the configured hours; laser loss report by operation / operator-party / piece type (+ CSV)
- [x] Fast entry: Excel paste in cell order, CSV template, photos auto-matched by name B (n) / S (n)
- [x] Department transfers DT/nnnn (piece location, ledger 'transferred'); Admin → Parties (outside laser/polish parties, suppliers)
- [x] Works offline (phone-made job/input ids; numbers given at sync)
- [x] Tests: 26 unit · 65 database (incl. 19 laser: the real PE20 family end to end) · e2e Phase 1 (11), 2 (14), 3 (11), 4 (10)
- [x] Owner feedback (01-12-2026): one-tap readings (tap a running machine → reading screen), readings round with "Save & next", photos inside the machine, End cycle on the reading screen
- [x] Batch by height: height range filter, tick pieces, auto-arrange (lowest in centre, highest at edge, numbered from centre), heights shown/shaded in the grid
- [x] Per-person rights: predefined per role, admin switches single rights per person (Admin → People → Rights); enforced in the database on every synced action and office read
- [x] Help page with plain steps per task (shows only tasks the person may do)
- [x] Fixed: stuck photo upload could block later entries on a phone
- [x] Tests: 28 unit · 75 database (incl. 10 permissions) · e2e Phase 1–4 + feedback test (14)
- [x] Owner OK, merged to main (incl. owner feedback + photo fix)
- [→] Masma ↔ Sachin transfers moved to the inter-company phase (with GST challans / job work)

## Phase 6 · Kodllin history import — RUN on the live database (01-12-2026), app view on branch `phase-6`
- [x] Fresh Kodllin download (data) + End Job records (per-cell heights; Kodllin returns them for 69 recent cycles)
- [x] Owner decisions: April duplicate blocks → "-2"; merge directly; parallel run with Kodllin (new app numbers from P01001 / CH_1001 / S20001 / B20001 / PS1001)
- [x] Imported: 182 purchases, 3,644 seeds, 3,463 blocks (13 renamed -2), 530 chocolates, 337 batches with 8,733 grid cells, 528 cycles (522 completed = every Kodllin cycle-history row + cycles running now), 1,255 readings, 547 checklists, 29,984 piece history entries
- [x] Cycles built from Kodllin's cycle histories (real times; Kodllin jobs are often typed in later as backlog); metrics recomputed where per-cell heights exist, Kodllin's stored figures kept otherwise
- [x] Spot check: 10/10 random batches match cells + chocolates; 16/17 cycle growth rates identical (1 small difference listed); PE20/P00072/B64 → B64/2 → B64/2/1 family with links and history
- [x] Rules: new-app-touched pieces never overwritten; per machine, Kodllin records after the machine's first new-app use are compared, not imported; clashes get a K suffix (0 so far); 72 pre-batch Kodllin jobs kept as raw records
- [x] Machine board mirrors Kodllin for machines not yet run in the new app
- [x] Monitoring logs, laser/receive transactions, machine images, shutdowns kept as raw records for the reports phase
- [x] Safety copy of all affected tables before the first import (schema pre_import)
- [x] Admin → Import tab: last run counts + every difference / skipped record
- [ ] Photos from Kodllin (14 GB): waiting for owner decision on storage
- [ ] Daily top-up runs during the parallel period (script is re-runnable)
