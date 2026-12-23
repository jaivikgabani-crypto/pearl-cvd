# Decisions (one line each)

- 2026-12-01 Stack fixed: Next.js 15 (App Router, TS) PWA + Tailwind, Supabase (Mumbai, ap-south-1), Vercel.
- 2026-12-01 Multi-company, multi-site from Phase 1: Masma = Pearl, Sachin = Authentic Diamond Mfg. Sachin created inactive until commissioning.
- 2026-12-01 Sachin reactor code prefix NOT decided yet → `sites.machine_code_prefix` setting (default PE); the add-machine form suggests the next code from it.
- 2026-12-01 Sachin expected 50–60 reactors (unconfirmed) → board grouped site → area, sized for 100+ machines.
- 2026-12-01 Pearl ↔ Authentic movements: both job work and sales will be supported (Phase P).
- 2026-12-01 Identity: phone/PC signs in once as a device (Supabase auth user ↔ `devices`); a person acts after a 4-digit PIN; person-session id sent in `x-person-session` header; RLS uses it for role + site.
- 2026-12-01 PINs: bcrypt via pgcrypto (server) and bcryptjs (offline check against cached hash); 5 wrong → 5-minute lock (server and per phone).
- 2026-12-01 First PIN is set by the person on first use; supervisor/admin can clear it (reset).
- 2026-12-01 Offline sessions are pushed as `person_session.open_offline` with `offline_verified = true` for audit.
- 2026-12-01 Sync: Dexie outbox → `sync_push` RPC, idempotent by client UUID; rejected items stored as `conflict`, never dropped.
- 2026-12-01 Human-readable numbers (batch, chocolate, block, barcodes) assigned server-side via `next_number()`; never on the phone.
- 2026-12-01 Masters seeded from the Kodllin backup (scripts/gen_seed_masters.py); closure-reason categories left empty for the factory to set (not guessed).
- 2026-12-01 Kodllin "division" (1st Floor) mapped to `areas`.
- 2026-12-01 shadcn/ui CLI not used yet (registry not reachable here); plain Tailwind components in the same style. Can switch later.
- 2026-12-01 Migrations applied with scripts/db_apply.mjs through the Supabase Management API; tracked in `public._migrations`.
- 2026-12-01 Hosting: Vercel project pearl-cvd (Node 22), auto-deploys from main; env vars set for production + preview (service key stored as sensitive).
- 2026-12-01 Next.js pinned to 15.5.29 (15.5.4 blocked by Vercel for CVE-2025-66478).
- 2026-12-01 Floor actions are queued on the phone and applied by sync_push → floor_* SQL functions that re-check every rule; the phone shows a local projection (src/lib/floor.ts) until sync.
- 2026-12-01 Checklist/start/end sign-off = PIN checked on the phone against the cached hash (works offline); recorded as pin_verified. Another person (e.g. supervisor) may sign a checklist step.
- 2026-12-01 Start cycle allowed from 'loaded' (cycle 1) or 'available' (next chocolate cycle), only after a completed checklist since the last cycle ended.
- 2026-12-01 Late start: if entered >15 min after the start time, reason required (default "Entered late"); real entry time stored separately.
- 2026-12-01 Grid: n = floor(holder/seed) square grid, cell inside the round holder if its centre is within holder/2; cell numbers = fill order 1..n; removing a cell renumbers.
- 2026-12-01 Run no suggested as PEnn/MONnn-yy (nth run of that machine in the IST month); editable. Kodllin run nos were inconsistent.
- 2026-12-01 Next chocolate cycle: start heights default to previous final heights (editable; Phase 4 facing will supply received heights).
- 2026-12-01 Final chocolate: batch completed, molies freed, seeds/blocks marked consumed (PKT in Phase 4 creates the blocks).
- 2026-12-01 Piece snapshot from Kodllin (Active→available, Scrap→scrapped) is provisional; Phase 6 import replaces states. Number sequences are re-set from the final Kodllin import before go-live.
- 2026-12-01 Purchases are office work and need internet (numbers/barcodes must be final for labels); floor actions stay offline-first.
- 2026-12-01 Seed number format kept from Kodllin: DDMMYY/<size band>/SC01/PS<purchase no>_<k>; purchase no PUR/DDMMYY/nnnn continues at 276.
- 2026-12-01 Moly numbers: <moly type code>/nnnn, counter per type continuing from Kodllin's highest.
- 2026-12-01 Genealogy ledger (piece_events) is filled by triggers, so every code path records history; functions name events precisely via app.event_type (laser, Phase 4).
- 2026-12-01 Only available pieces can be scrapped; reason + supervisor/admin required; undo allowed and recorded.
- 2026-12-01 Labels: Code128, 50×25 mm thermal default; JsBarcode bundled (works offline).
- 2026-12-01 Commits use a neutral author (pearl-cvd@users.noreply.github.com).
- 2026-12-01 Owner chose option B: short piece codes added (seed S+barcode counter e.g. S3684, block B+barcode counter e.g. B3462, chocolate C+CH number e.g. C527); generated in the database, unique, never change; accepted by every search/scan; printed large on labels. All Kodllin long numbers kept unchanged. No check letter (can be added later).
- 2026-12-01 Labels: print CSS hides the app frame and breaks pages only between labels (1 label = 1 page on the TSC TTP-244 Pro, 50×25 mm).
- 2026-12-01 Laser jobs get their own series LJ/nnnn (Kodllin used the shared PMI/nnnn series; kept in history).
- 2026-12-01 Facing: only non-final chocolates (between cycles) and blocks; PKT: only final chocolates and blocks. Issued pieces are 'at_laser' (locked) until received or cancelled.
- 2026-12-01 After chocolate facing, the next cycle's start height for every cell = the faced chocolate height (unless typed per cell).
- 2026-12-01 New block numbers <batch>/Bn and child plates <block>/n use the lowest free n (fills gaps), checked against all existing numbers incl. Kodllin's.
- 2026-12-01 Block has a removable seed when seed_id is set, not yet separated, and it is not a child plate; otherwise only plate slicing.
- 2026-12-01 Grow count is increased when the final cycle ends (Phase 2), not again at PKT receive.
- 2026-12-01 Outside party charge = rate × received input ct (per_ct) or × received pieces (per_piece).
- 2026-12-01 Masma ↔ Sachin transfers moved to the inter-company phase (they need GST challan / job-work documents between Pearl and Authentic).
- 2026-12-01 Owner feedback: tapping a running machine opens the reading screen directly (if the person may add readings); "Readings round" starts at the most overdue machine; "Save & next" moves to the next running machine (oldest reading first).
- 2026-12-01 Reading screen shows Power, Pressure, Moly temp, H2, CH4 first; the rest under "More"; changed values highlighted; reading photos stored (entity 'reading').
- 2026-12-01 Batch layout by height: list available pieces in a height range (lowest first); auto-arrange puts lowest heights in the centre cells and highest at the edge, cell numbers from the centre outward.
- 2026-12-01 Rights model: permissions catalogue + role defaults + per-person overrides (admin only). Defaults: operator = floor work + see laser/stock; laser = laser issue/receive + dept transfer + see stock; supervisor = all except admin; polish = see machines/stock; viewer = see everything incl. reports; admin = all.
- 2026-12-01 Photo uploads never overwrite; "already exists" = uploaded (lost replies on bad Wi-Fi no longer block the queue).
- 2026-12-01 Owner: Kodllin duplicate blocks PE19/P00048/B31–B43 → later (April) records named -2; barcodes/short codes unchanged.
- 2026-12-01 Owner: import merged directly into live tables (safety copy in schema pre_import first).
- 2026-12-01 Owner: parallel run with Kodllin → new-app number ranges P01001 / CH_1001 / barcodes …20001 / PS1001 / moly …0501; numbers already issued kept.
- 2026-12-01 Import: cycles come from Kodllin cycle histories (true times); jobs only give run no / remarks. Running cycles from each machine's current Kodllin job (kodllin_id = 900000000 + job id).
- 2026-12-01 Import: Kodllin End Job records list cells twice (second copy with the start height overwritten); start = lowest recorded height, final = highest final. Records where all cells start = final are not used for recomputation.
- 2026-12-01 Import: Kodllin batch status is unreliable; real state = growing/loaded if it is a machine's current batch, completed if it ran cycles, otherwise never used.
- 2026-12-01 Import: bulk import switches off audit/ledger triggers (app.importing) and records the run in import_runs; piece history comes from Kodllin's own transactions.
- 2026-12-01 Kodllin per-cell heights: Kodllin overwrites them at every End Job and its End Job screen shows only the latest cycle (69 of 303 batches). But it saves the cell heights with every chocolate = that cycle's FINAL heights (98.4 % identical where checked). Import rebuilds starts (cycle 1: loading heights; later: previous chocolate's finals or faced height); keeps the app's figures when they reproduce Kodllin's (134 cycles), else Kodllin's figures (321). All 522 completed cycles now have per-cell heights.
- 2026-12-01 Owner: nightly Kodllin top-up (scripts/kodllin_topup.sh), 01:47 IST, phone notification.
- 2026-12-01 Owner: readings show only Pcs temp, Power, Pressure, Plenum, RP, H2 (rest under More) as tiles with a number pad; saving with nothing changed asks first; end reason is a dropdown (most used first).

## 02-12-2026 · Laser PKT of a block: remove seed, cut in 2, or many slices (owner)
- A chocolate at PKT is separated into its individual blocks (unchanged).
- A block at PKT is either **Remove seed**: the mother seed the block grew on is cut off and comes back with the **same seed number** it had when loaded, status available, ready for another run; or **Cut in 2** / **Many slices**: the block keeps its number (and its seed, if still attached), every other slice becomes a new child block `<block>/n` (next free n, in the order entered).
- Server: `laser_receive_pkt_block` mode `slice` with `slices[]` (migration 0018); the old `plate` payload still works (= one slice).

## 02-12-2026 · Camera scanning on every phone + labels tuned for fast scanning
- Scanning used only the browser's built-in BarcodeDetector, which iPhones (all iOS browsers), Firefox and some Android browsers do not have → camera never started. Now: built-in reader where it exists, otherwise the zxing WebAssembly reader (`barcode-detector` ponyfill), served from our own site (`/zxing_reader.wasm`, copied at build, cached by the service worker) so it works offline.
- Reader looks only inside the guide box, at full camera resolution, about every 60 ms; continuous autofocus and torch button where the phone allows.
- Laser Issue and Transfer: 📷 Scan keeps the camera open and adds each piece as it is read (duplicates refused); Enter in the box adds an exact code match (USB/Bluetooth scanners).
- Labels: Code 128 bar module = exactly 3 dots of the 203-dpi TSC (0.375 mm), never stretched, 10-module quiet zone each side (~41 mm wide for a 10-digit barcode).
- Test: scripts/e2e_scan.mjs films a printed label with a fake camera and the built-in reader removed.
- Labels (owner 02-12-2026): long piece number removed (it was cut off); scan the label for all details. Barcode 11 mm tall.

## 02-12-2026 · Utilities readings (owner: "chiller readings, H2 generator readings and other readings are not there")
- Kodllin Monitoring forms rebuilt as data-driven forms (`utility_forms` fields list; per-unit forms pick the unit): Chiller ×3 (set point, tank temp, amps, FLA, EXV, SSH, DSH, ST, DT, SST, SCT, EA, CA, alarm, running state), H2 generator (LG-220, RS-209, PT-307, PT-312, flow, TE-218, TDS in/out, alarm), Gas bank (10 cylinders as "pressure/value" pairs like Kodllin's 200/6.8, CDA bank + 3 lines), RO water, Water tank ×5, Gas cylinder change.
- Entry = same big tiles + number pad as machine readings, chips for yes/no and choices, last values prefilled, "nothing changed" warning, Save & next unit, photo + remark; offline (outbox `utility.add`), right `utility.entry` (operator, supervisor).
- Due reminder per form (every_hours; chiller/H2/gas 12 h; RO, tank, cylinder none). History table per form with CSV.
- Admin → Utilities: add any new reading form (fields, units, reminder) — e.g. compressor, UPS, DG.
- Kodllin history imported (`kodllin_id` per form) and topped up nightly.

## 02-12-2026 · Reading screen = the paper Running Sheet (owner photo)
- Tiles in sheet order and layout: Temp · Power (W, not kW — sheet and Kodllin write 5950) · RP, then Chamber Pr. Set | Act., Plenum Pr. Set | Act. New columns readings.chamber_set / plenum_set; the old chamber / plenum columns are the actual values (migration 0021). H2, mTorr and the rest under "More".
- "Next" on the pad steps Temp → Power → RP → Chamber Act. → Plenum Act.; Set values are prefilled and skipped (tap to change).
- Running hrs shown as on the sheet (244:32). "Now · change time": a reading copied from the sheet later keeps the sheet's time (later clock time = yesterday), never before the cycle start or in the future; stored with source 'from_sheet'.
- Sheet columns not needed in the app: Running Hrs (calculated), Sign (the PIN person is recorded). R. No: to confirm with the owner.
- Fixed: phone outbox could send entries made in the same millisecond out of order (strictly increasing stamp).

## 02-12-2026 · Main sheet header (owner photo of the sheet filled before a batch)
- Already covered: M/c, Run no, Cycle, Start date & time, Recipe, Moly details (moly + stacking), Total pcs, Remark, layout with cell heights, and the 8 sign-offs (Window cleaned … Final approved after recipe start) = cleaning checklist.
- Added: batch Seed make (default = supplier of the batch's seeds), Treatment time (Side DLC / All separate is a laser process — chosen in Laser → Issue, not at loading; owner); cycle start Microscope checked by; checklist Pre leak rate value; cycle end Post leak rate ("Closed run & approved by" = the PIN signer). Migration 0022 (wrappers around the floor functions).
- Initial Hg / Initial SW (cycle 1) and Re-growth Hg / R.SW (later cycles) are shown on Start cycle, worked out from the cell heights and weights — not typed.

## 02-12-2026 · Result sheet (owner photo of the "Result Data" sheet + final-height drawing)
- /result?q=<batch no or chocolate> (links on the machine page and piece page): one column per run (Main run, Re growth 1…), rows as on the paper: start/close date & time with who, top moly, moly dia/height, initial wt, avg initial / final / growth Hg, total run hrs (hh:mm), growth rate, final wt, total / run pcs, result (end reason + chocolate). Printable A4 landscape.
- Final-height drawing per run on the batch grid with I.H, F.H, G.H, G.R, T.W, T.H — like the paper.
- Nothing typed: worked out from cycles, cell heights, chocolates (also for all Kodllin history). Re-growth initial wt = chocolate after laser facing, else the previous run's chocolate (Kodllin's stored "weight entering" equals the run's final weight, so it is not used). Run no falls back to Kodllin's job no.
- Hold pcs / Add pcs: not tracked yet (asked owner).

## 02-12-2026 · Lab ↔ Laser register (owner photo of the register book)
- Book columns: Date & time · Lot no & total pcs · Process · Laser (takes) · Lab (hands over) · Laser (returns) · Lab (receives, date & time, part of a lot possible).
- Issue now takes the process(es) as chips: Separate, Side DLC, Facing, Final (several allowed; "Fusing" written in the book = Facing), and TWO PINs: the laser operator taking it + the lab person handing over (outside party: lab PIN only). Receive takes TWO PINs: the laser person returning + the lab person receiving.
- Laser → Register tab shows the book from these signatures (lot = run no + pcs of the chocolate, or the block no), with "2 of 3 back" for part returns; printable. Migration 0024 (wrappers; laser_jobs.processes/taken_by, laser_job_inputs.returned_by/received_by).

## 02-12-2026 · Owner answers + floor rules
- R. No on the running sheet = run no → shown on the reading screen (from the cycle).
- (F) / (L) on the layout drawing = Front / Lower, for exact placement on the moly → marked on the batch grid, the re-growth grid and the result drawing (L above, F below, like the paper).
- Hold pcs / Add pcs: before a re-growth, tap a piece to hold it (Defect / Not suited — out of this and later runs), tap a free spot to add a seed/block (next cell number). Result sheet shows Hold / Add per run. Migration 0025 (batch_cells.held_at_cycle, hold_reason, added_at_cycle; snapshot hides held cells).
- While running only the sheet values + H2 can be entered (gas recipe is set in the machine): running readings show Temp, Power, RP, Chamber/Plenum Set+Act., H2; pre-process keeps mTorr, moly temp/H, pcs, size. Server trigger drops CH4/O2/N2/Ar/pcs/size on running readings.
- PC / desktop (Windows/Mac/Linux, even with a touch screen): barcode gun, no camera button — phones/tablets = Android, iPhone, iPad; a device without a camera falls back to gun mode; Enter in a scan box adds/opens the exact code. Phones/tablets keep the camera.
- Fixed: right after an entry synced, an older board snapshot could hide it for a moment (a second checklist was started → rejected steps). Entries sent after a snapshot was requested are now kept on top of it (floor and laser).

## 02-12-2026 · Carat search + label printing
- Blocks, seeds, chocolates can be searched by carat: a number with a dot ("6.9", "6.94", "6.94 ct") matches weights starting with it (3 decimals). Stock (server weight_match, migration 0026), laser Issue / Transfer, batch-loading picker. Numbers without a dot stay codes / numbers / barcodes.
- Blank labels in multi-label prints: Chrome gives exactly one 50×25 mm page per label (tested 1/2/7/25 labels → same number of pages, scripts/e2e_labels.mjs). Each label now prints 24 mm high inside the 25 mm page (no spill-over if the driver rounds) and the print bar shows the dialog settings. Remaining cause is the TSC driver stock size / gap calibration.

## 02-12-2026 · Device keyboard only (owner: "no software separate keyboard")
- The on-screen PIN keypad and the reading/utility number pad are removed. PIN = one box with the device keyboard (phone number keyboard via inputmode=numeric, PC keyboard); the digits are never drawn (transparent text, 4 dots show the count), continues by itself after 4 digits; Esc cancels.
- Reading and utility tiles are real inputs (ValueTile): tap selects the old value so typing replaces it; Enter / "Next" on the keyboard moves to the next value (Set values skipped); change ▲/▼ shown as before. Gas "200/6.8" fields use the normal keyboard (needs "/").

## 02-12-2026 · Every save is confirmed with PIN (owner)
- usePinGate(): machine reading, pre-process, utility reading, load batch, machine photos, mark machine down / back up, dept transfer, laser job cancel, purchase, scrap / undo scrap now ask the signed-in person's PIN before saving (checked offline against the cached PIN hash, like the existing PIN steps). Checklist steps, start/end cycle and laser issue/receive already had PIN signatures.
- Admin screens (people, machines, rights, forms) stay on the admin's sign-in.

## 02-12-2026 · Growing batches + batch history (owner)
- Machines → "Growing batches" tab: every machine's batch (running first, then between cycles) with run no, cycle, start, running hrs (hh:mm), pcs, last reading and a Result link — from the board data, works offline.
- Machine page → "Batch history": that machine's batches newest first (also Kodllin history) with dates, pcs, cycles, hours, average growth rate, last chocolate + end reason; each opens the Result sheet (machine_history, migration 0027).
- Fixed: batches mirrored from Kodllin can have no cell list → treated as empty (the new list crashed on them).

## 02-12-2026 · Simpler screens (owner: the sheets were only to explain how runs are handled today; the UI must be easy, not cluttered)
- Result: one run at a time (tabs Main run / Re growth n) with 4 key numbers (growth rate, growth mm, run time, weight) and a short summary; moly/seed/recipe/microscope/leak rate under "More details"; the full paper-style table only when printing; final-height drawing kept; plotting photo preview.
- Laser register: one simple card per job (process, lot, → laser by…, ← back to… with time, "at laser" / "2 of 3 back").
- Growing batches: one line per machine ("Growing now" / "Between cycles"), search box, plotting photo thumbnail (tap = full screen).
- Load batch: deposition, diagonal, seed make, treatment time under "More details (optional)". Start cycle: start time, photo, one-line pieces summary; run no / microscope / remark under "More details". End cycle: post leak rate under "More details".
- Search boxes: short placeholders ("Search", "Scan or search"). Typed carat search removed → Stock carat from–to filter (stock_search_filtered, migration 0030) next to status and size.
- Machine page and Result show the cycle's plotting photo (plot_photos, migration 0029).
- Purchase button renamed "+ Add seeds / moly" (Stock).

## 02-12-2026 · Label 50 × 30 mm with QR (owner)
- Label: ONE code only (owner): a 26 mm QR (ECC M, ~0.7 mm modules) holding PEARL|barcode|piece no|ct|L×W×H mm — the most accurate and fastest for phone cameras (any angle, error correction) and 2D guns; the short code, carats and size as text. 1D-only guns cannot read it. Print page 50 × 30 mm (label drawn 29 mm high).
- Any scan (camera, gun into any box) of the QR is turned into the barcode (normalizeScan), so it opens / adds the same piece.

## 02-12-2026 · Stock filters + purchase blocks (owner)
- Stock: the "available seeds by size band" and "molies by type" summaries are removed. One "Filters" button opens a clean panel: status, size, carat / length / width / height from–to, colour (seeds/blocks), moly type (moly). Active filters show as chips (✕ to remove, Clear all). Server: stock_search_f with a filter object (migration 0032).
- Purchases: "+ Purchase seeds / blocks / moly" on Stock; the purchase screen starts with four big choices (Seeds, Blocks, Moly, Other items). Blocks are entered like seeds and numbered <purchase code>/B<n> with block barcodes and size from height (migration 0031); labels print after saving.
- Fixed (owner's office PC): some barcode guns type the QR separator "|" as "~" (keyboard layout) → any separator after PEARL is accepted; the piece page also cleans the query.

## 23-12-2026 · Focus area while the phone keyboard is up
- Owner approved after an audit: every entry form shows a slim bar on the keyboard (machine / lot, box, last value, ← Next / Done); not on search, scan, PIN and filter boxes. Final heights keep their own bar.
- The box being filled sits in the middle of the free part with its label and hint; the top bar, step rail, sticky Save and bottom bar step aside and return when the keyboard closes (also with Android Back, where the box keeps the focus).
- After the person scrolls by hand the page is not pulled back. The page behind a sheet never moves (16-12-2026 rule kept).
