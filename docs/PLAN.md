# Pearl CVD: Detailed Build Plan

**Client:** Pearl Exim / Pearl LGD Pvt Ltd, CVD lab-grown diamond growing
**Today:** 30 MPCVD reactors (PE01–PE30) at **Masma, Surat**
**Planned:** second plant at **Sachin (GIDC), Surat**, run by a separate company, **Authentic Diamond Mfg.**, with its own **growing, laser and polish**
**Replaces:** Kodllin (pearl.kodllin.com). Its server and AMC expired **18 Nov 2026**.
**Inputs:** `BUILD_PROMPT.md` (spec) and `KODLLIN_STUDY.md` (study of the old system)
**Plan date:** 01-12-2026 (updated same day: Sachin company, Sachin laser + polish, Kodllin login confirmed)

---

## 1. Summary

We will build **Pearl CVD**, an offline-first mobile PWA (Next.js + Supabase + Vercel). Operators record every run-sheet entry, checklist, reading, height, laser receive and photo on a shared phone at the moment it happens. It replaces paper sheets, re-keying into Kodllin and Excel, and the 30 WhatsApp groups.

This plan follows `BUILD_PROMPT.md` and changes it in three ways:

1. **Back up Kodllin first (new Phase 0).** The AMC has already expired and the server can go offline at any time. A raw export of every record and photo comes before any app code. Without it, the 3,463 blocks / 3,644 seeds / 1,570 cycles of genealogy could be lost.
2. **Multi-company, multi-site from day one.** Masma (Pearl) and Sachin (Authentic Diamond Mfg.) share one database. Every record carries a `site`, and every piece carries an **owner company** separate from where it physically is. Adding a reactor or a whole plant is then configuration, not development. Retrofitting sites later would mean touching every table, every RLS policy and every report.
3. **Offline-safe numbering.** Several phones work offline at once, so batch, chocolate, block and barcode numbers are assigned **by the server at sync**, never on the phone. Without this, two offline phones would create the same `PE18/P00272/B37`.

Estimated timeline: **about 13 weeks** to replace Kodllin at Masma, then **about 3 more weeks** for polish and the paperwork between the two companies, ready before Sachin starts. A **floor pilot runs in week 5**, so new cycles leave paper early.

---

## 2. Phase 0: Kodllin rescue backup (week 1, starts immediately)

**Why first:** everything later (genealogy, block numbering that continues from old numbers, dashboards with history) depends on Kodllin's data. The data is on a server nobody is paying to keep alive.

**Status:** you confirmed Kodllin login still works. The tool is ready in `kodllin-backup/` (see its README). Run it **this week**.

**What:**
- A local Node script using the Kodllin API (`/apis/api/...`, Bearer token pasted at runtime, never saved to git).
- Pages through **every** endpoint listed in BUILD_PROMPT Phase 6 and saves the **raw JSON exactly as received** to `import/raw/<entity>/<page>.json`.
- Downloads **every photo** (plotting, result, block B(n), seed S(n), machine images) to `import/raw/photos/` with a manifest (URL → file → SHA-256).
- Prints counts and compares them with KODLLIN_STUDY §3.
- Makes 2 copies: an external drive in the office, plus cloud storage (Google Drive or a private Supabase bucket).

**Not in scope yet:** no mapping and no transformation. That is Phase 6, which works from these files, so it no longer needs Kodllin to be alive.

**Done when:** counts match §3 (334 batches, ~1,570 jobs, 526 chocolates, 3,463 blocks, 3,644 seeds, 217 molies, 182 purchases, 1,255 readings, 545 checklists, monitoring logs, 99 image sets), and a photo spot check opens.

**Also do this week:** export each Kodllin report to Excel by hand as a second safety net (Batch & Chocolate History, Stocks, Machine Status History).

---

## 3. Multi-site design (Masma + Sachin)

### 3.1 New masters
| Table | Purpose |
|---|---|
| `companies` | **Pearl Exim / Pearl LGD Pvt Ltd** and **Authentic Diamond Mfg.** (legal name, GSTIN, PAN, address, challan/invoice number series per financial year, logo for printouts) |
| `sites` | `MASMA` → Pearl, `SACHIN` → Authentic Diamond Mfg. (code, name, address, company_id, timezone, active, go_live_date) |
| `areas` | halls/bays/rows within a site (e.g. Masma Hall A, Sachin Hall 1). Used to group machine tiles. |
| `stock_locations` | vault/cabinet per site and department: Masma-Lab, Masma-Laser, Masma-Polish, **Sachin-Lab, Sachin-Laser, Sachin-Polish**. Every piece's current location points here. |
| `devices` | each phone or tablet: site, area, label ("Masma Hall A phone 2"), last_seen, app version |

### 3.2 `site_id` goes on
machines, people (home site plus `person_sites` for staff who work at both), devices, stock_locations, purchases, batches, cycles, laser_jobs, dept_transfers, monitoring_forms/entries, checklist_runs, readings, machine_state(+log), cylinders. Pieces (seeds/blocks/chocolates) get their site from their **current location**, so moving a piece between sites is just a transfer.

**Ownership vs location:** each piece also has `owner_company_id`. A Pearl chocolate sent to Sachin for laser or polish as **job work** stays Pearl's stock while it sits at Sachin. A piece **sold** to Authentic changes owner. Stock reports can be run "by owner" (for accounts) or "by location" (for the floor).

### 3.3 Machine codes for Sachin (decision needed)
| Option | Example | Pros | Cons |
|---|---|---|---|
| **A. Continue the PE series (recommended)** | PE31, PE32… at Sachin | `PEnn/Pnnnnn` batch numbers, run nos and reports work unchanged; one global series, no clashes | The code alone doesn't show the site (the app shows a site badge) |
| B. Site prefix | SA01… at Sachin | Site is visible in the code | Every ID generator, parser and import mapper gets a second format; batch nos `SA01/P…` |

Whichever option is chosen, the **batch `Pnnnnn` sequence, chocolate `CH_nnn` and barcodes stay single global sequences**, so a piece can move between plants without being renumbered.

### 3.4 Inter-company, inter-site transfer (new; not in Kodllin)
Since Sachin is a different company, every movement between Masma and Sachin crosses a company boundary, so it needs proper paperwork, not just a department transfer.
- `site_transfers` + `site_transfer_lines`: from site/company → to site/company, **movement type**, document no (per-company, per-financial-year series), vehicle/person, gate-out time, pieces with weight, ct, pcs and value.
- **Movement types:**
  - **Job work out / job work return.** For example, a Pearl chocolate goes to Sachin laser and the blocks come back. Owner stays Pearl. The return is matched line by line against the outward challan, and pending job work shows ageing.
  - **Sale / purchase between the companies.** Owner changes. The value is taken from the line rate.
  - **Stock transfer** (only if your CA says it applies).
- State **In transit**: pieces are locked (no loading, no issuing).
- Receive at the other site: scan each piece and re-weigh. Show the weight difference, and flag any piece over tolerance or missing.
- Printable **delivery challan / job-work challan PDF** under the sending company's name and GSTIN, with fields for an **e-way bill no**. Which document and which value limit apply is for your CA to confirm. The app only records and prints it; it does not file anything with GST.
- Pending reports: job work sent and not returned, laser loss on job work, material in transit.

### 3.5 Access and RLS
- `admin`/owner: all sites and both companies. `supervisor`, `operator`, `laser`: their sites only (`person_sites`). `viewer`: as assigned.
- Each RLS policy checks both role and site: `site_id = ANY(current_person_sites())`.
- A device is bound to one site. Its person list shows only that site's people.
- Optional `company_viewer` (e.g. Authentic's accountant): sees only their company's documents and stock.

### 3.6 Dashboards across sites
Every report and dashboard gets a site filter (All / Masma / Sachin) and a company filter, plus a **site comparison** view: growth µm/h, MKB, ct per reactor-day, utilisation %, downtime and failure Pareto, side by side.

### 3.7 Adding reactors without code
An admin **"Add machine" wizard**: site, area, code (auto-suggests next PE), capacity kW (6/12/other), division, manufacturer, service no, commissioning date, optional PLC tag. The machine appears on the board in state `prep_needed`, with its own checklist and readings form. The "30 tiles" layout becomes a **grouped board (site → area)** that scales to 100+ tiles, with a compact view for tablets and TVs.

### 3.8 Sachin has its own growing, laser and polish
- Sachin has all three departments, so it runs **laser jobs and polishing locally**. Pieces only cross to Masma when management decides to.
- Laser jobs, laser operators, outside laser parties and the **pending-at-laser** list are per site.
- **Polish is now in v1** (Kodllin's polish modules sat unused). It moves from "Phase 8 later" to a **Polish phase before Sachin goes live** (see §6).
- Utilities may be separate (own chiller, H2 generator, RO set), and recipes, checklist steps and reactor models may differ. Monitoring forms, checklist templates and recipes are **per site**, copied from Masma's when a site is set up. Reading range limits are **per machine model**.

### 3.9 Polishing module (needed for Sachin, usable at Masma)
Built on the generic `process_jobs` table (same issue → receive shape as laser):
- Processes: Seed & Block Polishing, Border Cut, Face cut & Same Ht, Acid Boiling, LS Boil, Ultra Sonic, QC. Each is switched on per site.
- Issue: scan blocks → polisher (in-house) or outside party → PIN. Receive: weight, L/W/H, shape/cut notes, photo, rejects/broken.
- Loss per process, polisher and party; pending-at-polish ageing; QC pass/fail with reason.
- Genealogy carries on: seed → batch → chocolate → block → **polished piece**.

---

## 4. Architecture

| Layer | Choice | Notes |
|---|---|---|
| App | Next.js App Router, TypeScript, PWA | Installable on Android, works fully offline |
| UI | Tailwind + shadcn/ui | 48 px+ targets, numeric keypads, DD-MM-YYYY, IST |
| Local store | Dexie (IndexedDB) | Master cache, outbox queue, photo blobs |
| Backend | Supabase Postgres + Auth + Storage + Edge Functions | Region **ap-south-1 (Mumbai)** for low latency |
| Hosting | Vercel | Preview deploy per branch |
| Barcodes | Camera scanning (ZXing/`BarcodeDetector`) + optional Bluetooth HID scanner | Label printer: TSC/Zebra 2" thermal, Code128 |
| Exports | Excel (SheetJS) and PDF (server-side) | Reports, challans, labels |
| Environments | `dev` → `staging` → `prod` Supabase projects | Training sandbox = staging with demo data |

### 4.1 Offline sync protocol
1. Every mutation is written to the Dexie **outbox** with `client_id` (UUID v7), `device_id`, `person_id`, `device_time` and `payload`.
2. The sync worker pushes in order to an Edge Function `sync/push`. It upserts by `client_id` (idempotent), validates the business rules again on the server, and returns server IDs and **assigned numbers**.
3. The worker pulls deltas for the device's site since `last_pulled_at` (masters, machine state, stock that's available to load).
4. Photos upload separately: compressed on the phone to about 1600 px / ~250 KB, retried until done, then linked.
5. If the server rejects an entry (rule broken, piece already used by another phone), it goes to the **Sync conflicts** list for a supervisor. It is never dropped. The phone shows it in red.
6. Sync badge: pending count, last sync time, failed count. A pending count with "last sync > 30 min" shows a warning.

### 4.2 Offline numbering
- Offline, a new batch/chocolate/block shows a **provisional label** (`PE05/P…⏳`). The real number is assigned in one Postgres function under a row lock at sync (`next_batch_no()`, `next_block_suffix(batch)` filling gaps, `next_child_suffix(block)`, `next_barcode(kind)`).
- Barcode labels print only after the number is final. This matches the factory, where labels are printed in the office.
- Sequences start **after the highest imported Kodllin number** (set in Phase 6, checked by a test).

### 4.3 Time capture
- Store `start_at` / `end_at` (when it actually happened), `entered_at` (device), `received_at` (server).
- If the device clock is more than 5 min off from the server, the phone warns. That stops the hour-fudging Kodllin needed.
- A late entry needs a late reason (default "Entered late").

### 4.4 Data safety
- Supabase PITR (point-in-time recovery) on prod, plus a nightly `pg_dump` to a second storage location.
- Soft delete everywhere. `audit_log` triggers on every table. Edits after sign-off need a supervisor PIN.
- Monthly restore drill into staging.

### 4.5 Capacity
| | Today (Masma) | With Sachin (estimate 60–80 reactors) |
|---|---|---|
| Cycles/year | ~1,500 | ~3,500 |
| Readings/year (hourly typed) | low today | 100k–500k (PLC later: millions, so partition `readings` by month) |
| Photos/year | ~20k | ~50k × 250 KB ≈ 12 GB |
| Concurrent devices | ~10 | ~25 |
All of this fits Supabase Pro comfortably. Budget roughly USD 50–100/month for Supabase Pro + Vercel Pro + storage (check current pricing).

---

## 5. Data model (BUILD_PROMPT §2, plus the additions)

The BUILD_PROMPT §2 tables stay as they are. Additions:
- **Sites:** `sites`, `areas`, `stock_locations`, `devices`, `person_sites`, `site_transfers(+lines)`
- **Machine models:** `machine_models` (manufacturer, kW, reading ranges), linked from `machines`
- **Numbering:** `number_sequences` (kind, scope, last_value), used only by server functions
- **Sync:** `sync_inbox` (client_id unique, status, error), `sync_conflicts`
- **Alerts:** `alert_rules` (reading overdue h, laser pending h, cycle over h, state stuck) + `alerts`
- **Import:** `kodllin_id` + `import_batch_id` on every imported table, `import_raw` (JSONB snapshot), `import_mismatches`
- **Readings:** partitioned by month, `source` manual/plc, unique `(machine_id, taken_at, source)`, so a PLC can post later with no schema change

Rules that stay fixed: relational rows for every piece; JSONB only for raw snapshots and flexible checklist answers; current piece values derived from the `piece_events` ledger plus a cache column.

---

## 6. Delivery plan and timeline

| Wk | Phase | Main deliverables | Done when |
|---|---|---|---|
| 1 | **0 Rescue** | Raw Kodllin JSON + photo backup, 2 copies | Counts match KODLLIN_STUDY §3 |
| 1–2 | **1 Foundation** | Repo, PWA, 3 Supabase envs, masters incl. **sites/areas/devices**, people + PIN, roles + site RLS, audit triggers, outbox skeleton, sync badge, add-machine wizard | Install on Android, sign in a device, switch person by PIN, see 30 machines grouped under Masma; RLS tests pass |
| 3–5 | **2 Floor core** | machine_state + log, 8-step checklist, batch + circular grid + moly builder, start cycle, readings keypad, end cycle + formulas + photos, machine board, server numbering | Full cycle in airplane mode syncs correctly; formula fixture (1.60 / 209.55 / 8.51 → 7.64 / 18.80) passes; two offline phones never clash on numbers |
| **5** | **Pilot** | 3–5 Masma reactors run new cycles on the app, with paper kept alongside | One week with no lost entries; operator feedback fixed |
| 6–7 | **3 Pieces & stock** | Purchases, seed/moly numbering, barcode labels, piece_events, stock screens, scrap, scan-to-history, **site transfers** | Purchase → label → load → scan history works; a Masma→Sachin transfer locks and receives pieces |
| 8–9 | **4 Laser & transfers** | Facing (chocolate/block), PKT Mode A and B, B(n)/child numbering, locking, pending-at-laser ageing, loss, outside party + challan, Excel paste + photo matching, dept transfers | PE20 / CH_140 / B64 family (KODLLIN_STUDY §6A) runs end to end with every number and parent link matching |
| 10–11 | **6 Kodllin import** (moved before dashboards) | Mapper from Phase 0 raw files, unpack serialized `seed_details`, photos to Storage, recompute metrics, mismatch report, set sequences | Counts match; 10 batches match screen by screen; new numbers continue after the old ones |
| 11–12 | **5 Dashboards & reports** | §4.12 dashboard with site filter + comparison, all §4.15 reports + Excel/PDF, utilities forms per site, overdue alerts | Owner reviews the dashboard on real imported history |
| 13 | **7 Parallel run & cutover** | All 30 reactors on the app, daily diff vs paper (Kodllin entry stops if its server is gone), training sandbox, go-live | Diff clean for 5 straight days; owner signs off |
| 14–16 | **P Polish + inter-company** | `process_jobs` polishing/boiling/QC (§3.9), job-work and sale challans between Pearl and Authentic, challan PDFs, pending job-work report | A Pearl chocolate goes job work → Sachin laser → blocks return → Sachin polish, with matching challans and correct owner at every step |
| Before Sachin commissioning | **S Sachin onboarding** | Create Authentic company + Sachin site, areas, machines (wizard), Sachin laser + polish departments, utilities forms, checklist copy, devices, people; Wi-Fi survey; training | First Sachin cycle, laser job and polish job run on day one |
| Later | **8** | PLC ingestion endpoint, WhatsApp/push alerts, AI reading of handwritten sheets | — |

**Why import comes before dashboards:** a dashboard with no history can't be checked. Reviewing it on real data finds formula and report mistakes before cutover.

**Each phase ends** with a demo, tests passing, `docs/PROGRESS.md` and `docs/DECISIONS.md` updated, and your OK before the next phase starts (as in BUILD_PROMPT §5/§6).

---

## 7. Floor rollout (hardware and people)

| Item | Masma (30 reactors) | Sachin (each later block) |
|---|---|---|
| Shared Android phones (4 GB RAM+, Android 11+, rugged case) | 1 per ~5 reactors = **6**, +1 supervisor, +1 laser = **8** | Same ratio |
| Office tablet/TV for the machine board | 1 | 1 |
| Thermal label printer (2", Code128) | 1 (office) | 1 |
| Bluetooth barcode scanner (optional, faster than the camera) | 2 | 2 |
| Wi-Fi | Survey dead spots near reactors (RF shielding); the app works offline anyway | Plan access points before the reactors arrive |

**Training:** a 30-minute session per shift on the sandbox. A laminated 1-page card per screen (start, reading, end, laser receive). One "app champion" per shift.

**PINs:** each operator sets a PIN on first use. The supervisor can reset. Paper signatures (Gopal, Deena's star) are replaced by PIN sign-off.

---

## 8. Testing

- **Unit:** formulas (fixture above plus edge cases: zero heights, a single cell, cycles under 1 h), ID generators (gap filling, child suffixes, continuing after import), size-band selection from height.
- **Sync:** two simulated offline devices hitting the same piece and the same batch numbering; replaying the outbox twice gives no duplicates; a photo arriving before its record.
- **RLS:** each role × each site can read and write only what it should (pgTAP).
- **E2E (Playwright, mobile viewport):** full cycle offline → online; laser PKT Mode A and B; site transfer.
- **Import:** metric recompute against Kodllin's stored values; must stay within ±0.01 or land on the mismatch report.

---

## 9. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Kodllin server shuts down before the export | History and genealogy lost | **Phase 0 this week**; manual Excel exports as backup |
| Interim gap (Kodllin gone, app not ready) | Back to paper only | Pilot in week 5; paper sheets stay the legal record until cutover; import later back-fills |
| Number clashes from offline phones | Duplicate block/batch IDs | Server-side numbering (§4.2) + tests |
| Poor floor Wi-Fi | Entries stuck | Offline-first, sync badge, the board shows the "oldest unsynced" age |
| Operators resist / slow entry | Data gaps | 15-second reading form, prefilled values, champions, card guides |
| Sachin rules differ (recipes, utilities) | Rework | Per-site templates and per-model ranges from Phase 1 |
| Kodllin serialized data is messy | Import errors | Mismatch report; nothing is silently "fixed"; you review |
| Photo storage grows | Cost | Compression on the phone, lifecycle rule to archive originals after 12 months |

---

## 10. Decisions

**Settled (01-12-2026):**
- Sachin is run by **Authentic Diamond Mfg.**, a separate company → multi-company design (§3.1, §3.4).
- Sachin has its **own laser and polish** → per-site laser; polish moves into v1 (§3.8–3.9).
- Kodllin login works → Phase 0 backup runs this week with `kodllin-backup/`.

**Still open:**
1. **Sachin machine codes:** continue **PE31+** (recommended) or a new prefix?
2. **Movement between Pearl and Authentic:** job work, sale, or both? Check with your CA which document (delivery challan / tax invoice) and e-way bill rule applies.
3. **Sachin timeline and size:** how many reactors, which kW, expected commissioning month?
4. **Device model:** one Supabase account per phone or per area? (Per phone recommended.)
5. **Outside laser/polish parties:** rate basis (per ct or per piece) and challan format.
6. **Shared people:** will any supervisors or laser operators work at both plants? (Handled by `person_sites`, but PINs and payroll reports depend on it.)

---

## 11. Text to add to BUILD_PROMPT.md

Paste this as a new **§1A** so Claude Code builds multi-site and offline-safe numbering from Phase 1:

```markdown
## 1A. Multi-site and numbering (added 01-12-2026)

- Pearl (Pearl Exim / Pearl LGD Pvt Ltd) runs 30 reactors at **Masma, Surat**. A second plant at **Sachin, Surat**
  is run by a separate company, **Authentic Diamond Mfg.**, with its own growing, laser and polish.
- Add `companies` (GSTIN, per-FY document series). Each site belongs to a company. Each piece has
  `owner_company_id` separate from its current stock_location (job work keeps the owner; a sale changes it).
  Build multi-site from Phase 1: `sites`, `areas`, `stock_locations`, `devices`, `person_sites`,
  and `site_id` on machines, people, purchases, batches, cycles, laser jobs, transfers,
  monitoring, checklists, readings and machine_state. Pieces take their site from their current stock_location.
- RLS checks role AND site. Admin sees all sites; everyone else sees only their assigned sites.
  Each device is bound to one site.
- Machine board is grouped by site → area and must scale to 100+ machines. Admins add machines
  through an "Add machine" wizard (no code change). Sachin machine codes: [PE31+ | other — fill in].
- Batch P-sequence, CH_nnn, block suffixes and barcodes are single global sequences across sites.
- **All human-readable numbers and barcodes are assigned server-side at sync** by Postgres
  functions under a row lock. Offline records show a provisional label. Labels print only after sync.
  Sequences start after the highest imported Kodllin number.
- Add `site_transfers` (+lines): movement type (job work out/return, sale), per-company challan no,
  from/to site+company, e-way bill no field, in-transit lock, re-weigh on receive, weight-difference
  flags, job-work return matching, printable challan PDF under the sending company.
- Laser and polish departments exist per site. Polish (process_jobs: polishing, boiling, QC) is in v1,
  built in a Polish phase after Phase 7 and before Sachin goes live.
- Checklist templates, monitoring forms and recipes are per site. Reading ranges are per machine model.
- Every dashboard and report has a site filter and a site-comparison view.
- Phase 0 (before Phase 1): raw Kodllin backup script (all JSON + photos to import/raw/, counts
  checked against KODLLIN_STUDY §3). Phase 6 import reads from these files, not the live server.
  Phase 6 runs before Phase 5.
```
