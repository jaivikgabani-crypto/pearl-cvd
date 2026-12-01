# Pearl CVD — Build Prompt for Claude Code

> Paste this whole file into Claude Code in a **new empty repo**, and put `KODLLIN_STUDY.md` in `docs/`. Build **one phase at a time**. At the end of each phase, stop, show what was built, and wait for my OK.

---

## 0. Who you are and what we're building

You are the lead engineer building **Pearl CVD**, a mobile-first production app for **Pearl Exim / Pearl LGD Pvt Ltd**, a CVD lab-grown diamond factory in Surat running **30 MPCVD reactors (PE01–PE30)**. It replaces **Kodllin** (pearl.kodllin.com), whose contract expired on 18 Nov 2026. Read `docs/KODLLIN_STUDY.md` first. It documents every Kodllin screen, field, ID format and formula, and real counts of the data we must import.

**Goal:** operators on the floor enter run-sheet data, checklists, readings, end-of-cycle heights, laser/seed-removal receives and photos **directly on shared phones, at the moment it happens**. That replaces paper sheets, re-keying into Kodllin and Excel, and 30 WhatsApp groups.

**Users:** Lab (CVD floor operators, supervisors), Laser (in-house and outside party), Polish (in-house), Owner/Admin. Indian factory floor: big touch targets, works on cheap Android phones, English UI with numbers-first entry, IST timezone, DD-MM-YYYY display.

## 1. Fixed decisions (do not change without asking)

- **Stack:** Next.js (App Router, TypeScript) as an installable **PWA**, Tailwind + shadcn/ui, **Supabase** (Postgres, Auth, Storage, RLS, Edge Functions), deployed on **Vercel**.
- **Offline-first:** the floor Wi-Fi drops. Every entry form must work offline. Store records and photos in IndexedDB (Dexie), queue mutations with client UUIDs and timestamps, and sync when online with idempotent upserts. Show a visible sync badge (pending count, last sync). Conflicts go to an admin review list. Never silently drop an entry.
- **Auth on shared phones:** each phone is signed into a *device session* (Supabase account per device or per area). Each person picks their name and enters a **4-digit PIN** to act. Every write records `performed_by` (the person) and `device_id`. PINs are hashed (bcrypt/argon2) and checked server-side, or against an offline-cached hash with a lockout after 5 tries. A PIN sign-off replaces paper signatures.
- **Roles:** `admin`, `supervisor`, `operator`, `laser`, `polish`, `viewer`, enforced with Supabase RLS, not just the UI.
- **History import:** import **all** Kodllin history (Phase 6).
- **Machine readings** are typed now. Design a `readings` table and ingestion endpoint so **PLC integration** can post later without schema changes.
- Real relational rows for every piece. **No JSON blobs for seed lists.** JSONB is allowed only for raw import snapshots and flexible checklist answers.

## 2. Domain model (Postgres)

Use UUID PKs, `created_at/updated_at/created_by/device_id` on all tables, soft delete, and an **audit_log** table (who, what, before/after, when) filled by triggers.

**Masters:** `machines` (code PE01…, capacity_kw, division, status, plc_tag nullable) · `colors` (WHITE, BROWN, YELLOW, PINK, BLACK) · `stress_types` (T0–T4) · `size_bands` (length, width, thickness_min, thickness_max, label like `10/10/1.21-2.00`) · `moly_types` (flat/groove, diameter, thickness, ring_width, button_details) · `recipes` (Interface Run, Main Run, Shut down Run) · `closure_reasons` (41 from Kodllin, + category: planned / machine fault / piece defect / utility / human) · `processes` (v1 active: Growing, Laser Facing, Laser Cutting/PKT; kept inactive for later: Seed & Block Polishing, Border Cut, Acid Boiling, LS Boil, Ultra Sonic, QC, Face cut & Same Ht; keep a `kodllin_name` column for import mapping) · `departments` (Lab, Laser, Polish) · `parties` (suppliers, outside laser party) · `shifts` · `checklist_templates` + `checklist_steps` (the 8-step Machine Cleaning list) · `people` (name, role, department, pin_hash, active).

**Stock & pieces:**
- `purchases` + `purchase_lines` (seed / moly / consumable; party, date, weight ct, pcs, value, location)
- `seeds` (seed_no in Kodllin format `DDMMYY/L/W/band/SCxx/PSnnn_k`, barcode, lot, purchase, size_band, color, stress, weight, L/W/H, status, scrapped)
- `molies` (moly_no like `G/64/4/G/0.5(G40)/0004`, type, status)
- `chocolates` (CH_nnn, barcode, origin_cycle, weight, current weight, L/W/H, color, stress, status)
- `blocks` (`PE18/P00272/B36`, barcode, parent_block, seed, chocolate, part no, size_band, color, stress, weight, L/W/H, grow_count, status)
- **`piece_events`**: the genealogy ledger. One row per movement or measurement of any piece (seed / block / chocolate): event type (purchased, loaded, grown, cut, faced, seed_removed, issued, received, scrapped, polished), from/to location, weight, L/W/H, photo, linked cycle or transaction. Current piece values are derived from this, with an updated cache column.

**Growing:**
- `batches` (batch_no `PEnn/Pnnnnn`, machine, recipe, start type batch/chocolate, deposition_area_pct, layout_diagonal_mm, no_of_moly, moly_stacking_text like `75*4 & 64*4*0.5(G35)`, moly ids, grid seed_size & holder_size, notes, plotting photo, status: draft / loaded / growing / completed / cancelled)
- `batch_cells` (batch, cell_no, row, col, piece_type seed/block, piece id, start weight, start L/W/H)
- `cycles` (cycle_no, batch, machine, run_no like `PE01/SEP01-26`, input type batch/chocolate, input chocolate, start_at, end_at, late_start_reason, start remark, end reason, end remark, started_by, ended_by, result photo, output chocolate, is_final, **computed metrics** stored at close: run_hours, avg_batch_height, avg_growth, net_height, avg/max/min growth_rate, max_seed_size, mkb_pct, weight_entering, net_weight)
- `cycle_cell_heights` (cycle, cell, start_height, final_height)
- `machine_state` (machine, state: prep_needed / cleaning / available / loaded / operational / down, current batch/cycle, since). Every change is logged to `machine_state_log` (that log powers downtime and status reports).
- `checklist_runs` + `checklist_run_steps` (step done, remark, done_by via PIN, time)
- `readings` (machine, cycle, record_type pre_process/hourly/plc, taken_at, moly_h, moly_temp, m_torr, total_pcs, size, power, ref_power, chamber, plenum, h2, ch4, o2, n2, ar, temp, remark, source manual/plc)
- `machine_photos` (front, left top/bottom, right top/bottom, back top)

**Laser & transfers:** see **§2A**. Tables: `laser_jobs` (job no, operation, issued_to: in-house operator or outside party, issued_by, issued_at, received_at, status issued/partly_received/received/cancelled, charge for outside party) + `laser_job_inputs` (piece, issue weight + L/W/H) + `laser_job_outputs` (input line, output piece (existing or newly created), output role: same_piece / new_block / existing_block / recovered_seed / child_plate / scrap, weight, L/W/H, color, stress, size_band, photo). Plus `dept_transfers` (pieces moved between managers/departments, no processing). Keep a generic `process_jobs` table with the same shape for polishing, boiling and QC later (Phase 8).

**Utilities monitoring:** a generic `monitoring_forms` (form definition in JSON: fields, units, ranges) + `monitoring_entries`, seeded with Chiller, Hydrogen Generator, Gas, RO water, Tank, Pump & Filters, plus gas cylinder refills. Out-of-range values are highlighted.

## 2A. Laser process: exact workflow (verified from 1,546 Kodllin transactions)

Pearl uses **two laser operations**. Build exactly these, with these names in the UI, and map them to the old Kodllin names on import:

### Operation 1: LASER FACING (Kodllin "Laser Cutting")
One piece in, **the same piece** out with a new weight and height (L/W may shrink slightly). Its number never changes.
- **Chocolate facing between cycles:** a chocolate after End Cycle (not final) → facing → back to the machine for the next cycle. The received height becomes the start height for the next cycle.
- **Block facing before a batch:** a block → facing to target height → available to load into a new batch.

Screen: pick the piece(s) by scan or search → issue to an operator or party. On receive, for each piece enter weight, L, W, H and an optional photo. Show the loss in ct and % live.

### Operation 2: LASER CUTTING / PKT (Kodllin "Laser Cutting Pkt")
One piece in, **several pieces** out. Two modes:

**Mode A, Chocolate → Blocks** (final chocolate):
- The receive screen loads **one row per grid cell** of that chocolate's batch, in cell order.
- A cell that held a **seed** creates a **new block** `<batch_no>/Bn`. Use the next free n for that batch, filling gaps. The seed stays linked as "attached".
- A cell that held a **block** gives back **the same block number** with new grown dims (grow count +1).
- Per row: Cts, L, W, H, photo **B(n)**, and a scrap/broken flag. Allow extra rows for broken bits.
- On save, the chocolate is closed (consumed). The app shows chocolate weight in vs total blocks out (laser loss).

**Mode B, Block → Seed removal / plate slicing** (one block at a time, very frequent):
- **Block has a purchased seed attached:** separate the seed. The seed gets a receive (weight, L/W/H, photo **S(n)**) and goes back to **Available Seeds**, size band auto-picked from height. The block gets its new weight/dims and is marked "seed separated".
- **Block has no seed (it's a grown plate or block):** slice a thin bottom plate. This creates a **child block** `<block_no>/1`, `/2`… (next free suffix, parent link). The **parent keeps its number** with reduced height.
- Defaults on every row: color WHITE, stress T2, size band from height (e.g. 1.46 → `10/10/1.21-2.00`). All editable.
- After receive, every output is **available** to load into a new batch or go to facing.

### Laser rules
- An issued piece is **locked** (it can't be loaded, issued again or edited) until it's received or the job is cancelled.
- Output total weight must be ≤ input weight. Warn if L/W grow. Block if weight grows.
- Track **laser loss** (ct and %) per job, per operator/party, per operation, per piece type.
- **Pending at laser** list with ageing (hours since issue). Alert after a configurable limit.
- In-house operator vs **outside laser party**. For outside: challan no, rate (per ct / per piece), charge, gate-out and gate-in time.
- Fast entry: paste rows from Excel/CSV in cell order, download a template, and attach multiple photos auto-matched by name B (1), B (2)… / S (1)…
- Supervisor PIN to cancel or edit a received laser job; everything goes to audit_log.
- Block numbering (`/Bn`, `/n` suffix) must continue from imported Kodllin numbers without clashing.

## 3. Business rules and formulas (must match Kodllin exactly)

```
run_hours        = (end_at − start_at) hours, 2 dp
avg_batch_height = mean(start_height of all cells)
avg_growth       = mean(final_height where > 0)
net_height       = avg_growth − avg_batch_height              (mm)
avg_growth_rate  = net_height × 1000 / run_hours              (µm/h)
max/min rate     = (max/min final_height − avg_batch_height) × 1000 / run_hours
max_seed_size    = max(width of input pieces)
mkb_pct          = net_height × 100 / max_seed_size
weight_entering  = Σ input piece weights (or input chocolate weight)
net_weight       = output chocolate weight − weight_entering   (ct)
```
Write unit tests with this fixture: net_height 1.60, run_hours 209.55, max_seed_size 8.51 → rate 7.64, MKB 18.80.

Other rules:
- A machine can start a cycle only after a completed 8-step cleaning checklist (each step PIN-signed) and from state `available`.
- **Starting** a cycle requires plotting/layout photos; **ending** one requires result photos.
- Batch grid: fill cells in order with no gaps. A piece can't be in two active batches. Seed size < holder size, both 1–200.
- If start is entered later than actual, require a late-start reason (default "Entered late"). Store the real `entered_at` separately from `start_at`.
- Final height per cell ≥ start height (warn, don't block, if lower).
- All laser rules (facing, PKT modes, numbering, defaults, loss) are in §2A. After chocolate facing, the received height becomes each cell's start height for the next cycle.
- ID generators follow Kodllin formats so old and new numbers continue in sequence (batch `PEnn/Pnnnnn`, chocolate `CH_nnn`, block `<batch>/Bn`, barcodes 1xxxxxxxxx seeds / 3xxxxxxxxx blocks / 5xxxxxxxxx chocolates).
- Nothing is hard-deleted after sign-off; edits after close need supervisor PIN and land in audit_log.

## 4. Screens (mobile-first; desktop gets wider tables)

**Floor (phone):**
1. **Home / Machine board:** 30 machine tiles (state color, current run, hours running, last reading age, alert if a reading is overdue). Tap opens the machine.
2. **Machine page:** timeline of the current batch/cycle with big action buttons in order: *Cleaning checklist → Load batch → Start cycle → Pre-process → Add reading → End cycle → Photos*.
3. **Cleaning checklist:** 8 steps, tick + remark + PIN per step.
4. **Create/Load batch:** recipe, moly stack builder (pick molies, auto-generates the stacking text), deposition %, layout diagonal, **visual circular grid**. Tap a cell, then scan a barcode or search the seed/block no. Shows running total weight and pcs. Plotting photo by camera.
5. **Start cycle:** type, run no (auto-suggested), start time (defaults to now), remark, late reason when needed, PIN.
6. **Readings:** a one-screen numeric keypad form, pre-filled with the previous values, so a reading takes about 15 seconds.
7. **End cycle:** reason (searchable, recent first), end time, **per-cell final height grid** (tap cell, type height, next cell auto-focuses), chocolate weight/L/W/H, result photos. Shows live computed rate / MKB / net weight before saving. PIN.
8. **Laser** (see §2A): *Issue* (pick operation: Facing or Cutting/PKT → scan pieces → operator/party → PIN), *Pending at laser* list with ageing, *Receive Facing*, *Receive PKT: Chocolate → Blocks* (row per cell), *Receive PKT: Block → Seed removal / plate*. Camera button per row, B(n)/S(n) naming, Excel paste.
9. **Department transfer** between managers/departments (Lab ↔ Laser ↔ Polish).
10. **Utilities rounds:** pick a form (chiller, H2 gen, gas…) and enter values with range checks.
11. **Scan:** a camera barcode/QR scan opens any piece's full history.

**Office (desktop + phone):**
12. **Dashboard** (priority): growth rate µm/h and carat per machine (per cycle, per week, trend), MKB, net weight, run hours, **closure reasons & failure Pareto**, downtime per machine, cycles in progress, machine utilisation %.
13. **Piece genealogy:** seed → batch → cycles → chocolate → blocks → polish, with all photos.
14. **Stock:** seeds by size band, molies by type, chocolates, blocks; scrap; purchases with label printing (barcode labels).
15. **Reports** (filter + Excel/PDF export): Batch & Chocolate History, Cycle report, Machine status history, Downtime, Shutdown, Stock, Process stock, Transfers, Purchase, Monitoring logs, Cylinder consumption.
16. **Masters & People** (PIN reset, roles), **Audit log**, **Sync conflicts**.

## 5. Delivery plan (one phase per session; stop after each)

**Phase 1: Foundation.** Repo, Next.js PWA, Supabase project, schema migrations for masters + people + machines, RLS, device login + person PIN flow, audit triggers, seed masters from §2, layout shell, offline queue skeleton with a sync badge. *Done when:* I can install the app on Android, sign in a device, switch person by PIN, and see 30 machines.

**Phase 2: Machine floor core.** machine_state + log, cleaning checklist, batch creation with the circular grid and moly stack builder, start cycle, readings, end cycle with formulas and photos (Supabase Storage, client-side compression to about 1600 px), machine board. All of it works offline. *Done when:* a full cycle can be run on a phone in airplane mode and syncs correctly, and the formula tests pass.

**Phase 3: Pieces & stock.** Purchases, seed/moly numbering and barcode labels, piece_events ledger, chocolates/blocks/seeds stock screens, scrap, scan-to-history.

**Phase 4: Laser & transfers (§2A).** Laser Facing (chocolate and block), Laser Cutting/PKT Mode A (chocolate → blocks) and Mode B (seed removal / plate slicing), block and child numbering, piece locking, pending-at-laser ageing, loss tracking, in-house vs outside party, bulk Excel paste + photo matching, department transfers, cancel with supervisor PIN. *Done when:* I can run the real PE20 family from `docs/KODLLIN_STUDY.md` §6A end to end (seed → chocolate → blocks → seed back to stock → plate → regrow → slice) and every number and parent link matches.

**Phase 5: Dashboards, reports & monitoring.** Dashboard of §4.12, reports of §4.15 with exports, utilities monitoring forms, overdue-reading alerts.

**Phase 6: Kodllin history import.** A Node script (run locally by me) that reads Kodllin's API (`/apis/api/...`, Bearer token from my session, pasted at runtime and never committed). It paginates machines, masters, purchases, seeds, molies, batches (+ parse the serialized `seed_details`), jobs (`PMI/…`), batch_process_histories, chocolates, blocks, pre-process/readings, checklists, transactions, monitoring logs and machine images. It saves raw JSON snapshots to `import/raw/`, maps old IDs to new UUIDs (keep `kodllin_id` columns), downloads all photos into Supabase Storage, recomputes metrics and **reports any mismatch** against Kodllin's stored values. It is idempotent and safe to re-run. *Done when:* counts match `docs/KODLLIN_STUDY.md` §3, and spot checks of 10 batches match Kodllin screen by screen.

**Phase 7: Parallel run & cutover.** One week running both systems, a daily diff report, staff training mode (sandbox), then go-live.

**Phase 8 (later):** PLC readings ingestion endpoint, WhatsApp/push alerts for long-running cycles and failures, AI photo reading of handwritten sheets.

## 6. Working rules for you (Claude Code)

- Ask before any irreversible step (deleting data, running the import against production, changing auth).
- Keep `docs/DECISIONS.md` (one line per decision) and `docs/PROGRESS.md` (phase checklist) updated.
- Write tests for formulas, ID generators, the sync queue and RLS policies. Run them before saying a phase is done.
- Never commit secrets. Use `.env.local` + Vercel env vars.
- Keep the UI simple: one primary action per screen, 48 px+ touch targets, numeric keyboards for numbers, auto-advance between height cells.
- When something in Kodllin is unclear, check `docs/KODLLIN_STUDY.md`, then ask me. Don't guess factory rules.
