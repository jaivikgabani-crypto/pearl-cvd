# Kodllin (pearl.kodllin.com) — System Study

Studied 1 Dec 2026 from inside the live app (signed-in session, read-only). Sources: the sidebar menu, the Vue router (182 routes), each screen's compiled code (fields, columns, API calls), and live records pulled through Kodllin's own read-only API. Nothing was saved or changed.

---

## 1. What Kodllin actually is

- **Stack:** Vue 3 + Element Plus on the Metronic admin template. The backend is Laravel/PHP behind the REST API at `https://pearl.kodllin.com/apis/api/*` with a Bearer token (`id_token` in localStorage). Branch = `15` (Surat).
- **It's a generic diamond-ERP template that was bent into a CVD tool.** About half the routes are unused leftovers: Sales, Enquiries, Hold Requests, Orders, Invoices, Selling Platforms, Karigar users, Brokers, Customers, Metronic demo pages, Kapans and Assort.
- **Contract warning shown on every page:** the server and AMC expired **18 Nov 2026**. That makes replacing it urgent.
- **The main design weakness:** a batch's seed list, a job's input seeds and its output pieces are stored as **PHP-serialized JSON strings** (`s:11926:"[{...}]"`). They aren't real rows, so per-piece history, analytics and validation are weak.

## 2. Menu map (what Pearl uses)

| Group | Screens |
|---|---|
| HR Basic | Employee (profile, dept, in/out time, salary, documents) |
| Purchase | Purchase Orders |
| Stock Management | Purchase List (seed/moly/consumable purchase), Moly Stock By Type, Available Moly, Seed Stock By Size, Available Seeds |
| **Growing** | Growing Batches, **Machine Monitor**, Machine Image, Pre Process Data, Machine Readings, Checklist Maintenance, Available Chocolates, Available Blocks |
| Process / Transfer | LPHT process, Boiling process, Polishing process, Polishing QC, **Issue Transaction**, **Receive Transaction** |
| Others | Gas Cylinder Entry |
| Monitoring | Hydrogen Generator, RO-water & Process water, Chiller, Gas, Water Tank, Pump & Filters, Machine Data |
| Reports | Batch & Chocolate History, Monitoring, Stocks, Process, Stock Transfer, Purchase, Packet, History, Comment, Chiller Temp, H2 Generator, Cylinder Consumption, Machine Shut Down, Machine Cylinder Consumption, Machines Down Time, Current Machines Status, Machine Status History |
| Masters (hidden routes) | Process, Check-list, Machine, Chiller, Division, Stress, Rough Type (=Color), Cylinder Type, Consumable, Seed Size, Moly Type, Department, Shift, Reason, Supplier, User Role, ERP User, Branch |

## 3. Live data volumes (records to import)

| Entity | Count |
|---|---|
| Machines | 30 (PE01–PE30, 6 kW / 12 kW) |
| Growing batches | 334 |
| Machine jobs (cycles), `PMI/xxxx` | ≈1,570 |
| Chocolates | 526 |
| Blocks | 3,463 |
| Seeds | 3,644 |
| Moly pieces | 217 |
| Seed purchases | 182 |
| Pre-process + machine readings | 1,255 |
| Cleaning checklists done | 545 |
| Chiller logs / H2 generator / Gas | 1,314 / 544 / 507 |
| Machine image sets | 99 |
| Cylinder refills | 22 |
| Employees | 11 |
| Unused (0–1 records) | LPHT, Boiling, Polishing, Polishing QC, Pump, Tank, RO water |

## 4. Core entities and their real fields

**Machine:** name/code (PE01), manufacturer, capacity (6Kw/12Kw), division, service no. Current-status row (`crstatus`) holds: `cr_status` (1 **Prep Needed**, **Available**, **Operational**), current batch, job type (1 batch / 2 chocolate), job status, start/end time, last checklist, `is_final`, reason, remark, `job_end_by`.

**Growing batch** (`GBI/0331`, batch_no `PE20/P00330`): machine, bunch_type, total seeds, total issue weight, start date/time, operator, deposition area %, layout diagonal mm, no. of moly, **moly stacking details** (e.g. `80*4 F//60*4*0.5 (45)`), recipe (**Interface Run / Main Run / Shut down Run**), moly no/diameter, **circular seed grid** (seed size 1–200, holder size 1–200, cells with row/col/no), notes, plotting photo. Statuses: Not Assigned, Growing In Process, Growing Completed, Growing Cancel. `seed_details` = serialized list of {seed/block id, no, weight, L, W, H, color, stress, image, cell}.

**Machine job / cycle** (`PMI/1504`): run_no (`PE01/SEP01-26`), type Batch or Chocolate, start date/time, **late start reason**, remark, input seeds/chocolate. On **End Job**: cycle no, end date/time, output type (Chocolate), job end by, reason (from 41-item list), remark, result photo, chocolate weight, L/W/H, color, stress, and per-cell **final (growth) height**.

**Cycle history** (`batch_process_histories`, one row per cycle): machine, batch, chocolate, type (Chocolate / Final Chocolate), cycle_no, job start/end, start_by/end_by, reason, remark, moly_no, moly_diameter, seed_length, and the computed metrics below.

**Chocolate** (`CH_527`, barcode `5000000526`): origin job, batch, weight, current weight, L/W/H, color, stress, total seeds, image.

**Block** (`PE18/P00272/B36`, barcode `3000003462`): parent block, seed, chocolate, main/part no, process, size band, color, stress, weight, current weight, L/W/H, image, grow_count, last machine, owner/manager.

**Seed** (`281126/10/10/0.01-1.20/SC01/PS275_3`, barcode `1000003683`): lot no, purchase, size band, color, stress, weight, current weight, L/W/H, image, total_lose, grow_count, scrapped flag.

**Moly** (`G/64/4/G/0.5(G40)/0004`): type Flat/Groove, diameter, thickness, ring width, button details.

**Pre-process / readings** (same table, `record_type` 1 = pre-process, 2 = reading): machine, job, date/time, moly H, moly temp, mTorr, total pcs, size, power, ref power, chamber, plenum, H2, CH4, O2, N2, remark.

**Cleaning checklist** "Machine Cleaning" (8 steps): 01 Window cleaning · 02 Chamber & Stage cleaning · 03 Moly centering · 04 Layout made & approved · 05 Put layout & approved by · 06 Condition checked & approved · 07 Pre leak rate · 08 Final approved & recipe start. Each step is marked done with a remark, plus the operator name.

**Processes (11):** Growing, Laser Cutting, Seed & Block Polishing, Border Cut, Acid Boiling, LS Boil, Ultra Sonic, Quality Check, Face cut & Same Ht, **Laser Cutting Pkt** (receive type 2 = chocolate → blocks), **SEED REMOVE** (receive type 3 = block → seed + block).

**Masters:** Colors WHITE/BROWN/YELLOW/PINK/Black · Stress T0–T4 · Seed size bands `L/W/thickness-range` (e.g. 10/10/0.01-1.20, 10/10/1.21-2.00 … 20/20/7.01-8.00) · 41 closure reasons (Duration Completed, Check Lot Condition, Pcs Crack, Window Crack, UPS Trip, Auto Shut Down, MW Leakage, Chiller-1/2/3 issue, Human Error, …).

## 5. Growth formulas (from the End Job screen's code, checked against live data)

```
run_hours        = (job_end_time − job_start_time) in hours
avg_batch_height = mean(starting height of every cell)
avg_growth       = mean(final height of every cell with a value > 0)
net_height (mm)  = avg_growth − avg_batch_height
avg_growth_rate  = net_height × 1000 / run_hours     (µm/h)
max/min rate     = (max/min final height − avg_batch_height) × 1000 / run_hours
max_seed_size    = max(width of input pieces)
MKB %            = net_height × 100 / max_seed_size
total_chocolate_weight_entering = Σ input seed weights (or the input chocolate weight)
net_weight (ct)  = output chocolate weight − weight entering
```
Check: PE24 cycle 2 → net_height 1.60 mm / 209.55 h = **7.64 µm/h**; MKB = 1.60 × 100 / 8.51 = **18.80**. Both match the stored values.

## 6. Real floor workflow (Kodllin + your practice)

1. **Purchase** seeds or moly (party, weight, pcs, size band, color, stress). Seeds get auto numbers and barcodes, and labels print.
2. **Create growing batch:** pick machine, recipe, moly stack, layout, then fill the circular grid cell by cell (search seed/block no, chronological, no skipped cells) and attach the plotting photo.
3. **Machine Monitor → Cleaning checklist** (8 steps) **→ Start job** (type Batch/Chocolate, run no, start time, late reason "Entered late", remark from the sheet) **→ Pre-process data**.
4. **Readings** during the run (currently mostly not entered).
5. **End job:** cycle no, end time (adjusted so hours match the sheet), reason, per-cell final heights from the handwritten sheet, chocolate weight/L/W/H, result photo → creates the chocolate and a cycle-history row.
6. **Next cycle:** the chocolate goes back in (type Chocolate), usually after **Laser Cutting (facing)**. See §6A.
7. **Final:** Issue to **Laser Cutting Pkt** → chocolate cut into blocks → each block issued to Pkt again for seed removal or plate slicing. The "SEED REMOVE" process exists in the masters but isn't used; seed removal is done under Pkt. See §6A.
8. Onward to polishing, boiling, QC (Issue/Receive transactions, department transfer, approve/withdraw/cancel).
9. Utilities monitoring forms per shift (chiller, H2 generator, gas, etc.) and reports.

## 6A. Laser process: exactly how it's used (checked against 1,546 real transactions)

Only **two** laser processes are actually used. Each one is an **Issue** (to a laser operator) followed by a **Receive**, usually within minutes or hours on the same day. Department Transfer (no process) moves pieces between managers or departments (153 chocolates, 69 blocks).

### Laser Cutting (process 2): FACING. One piece in, the same piece out
The piece keeps its number. Only weight and height (sometimes L/W) change.

| Used on | Count | Real example |
|---|---|---|
| **Chocolate between cycles** (level the top before the next cycle) | 269 | CH_517: issued 140.145 ct, 70×70×3.08 → received 107.32 ct, 70×70×2.92 → back to machine |
| **Block before loading into a new batch** (face to target height) | 19 | PE16/P00297/B1: 6.948 ct, 9.76×9.32×4.58 → 5.58 ct, 9.76×9.32×3.68 → In Batch |
| *(Jan–Feb 2026 only: also used to cut chocolates into blocks; 156 blocks. Replaced by Pkt since then.)* | | |

### Laser Cutting Pkt (process 13): CUTTING. One piece in, several pieces out

**A. Chocolate → Blocks** (161 transactions). The chocolate is cut into one block per grid cell.
- A cell that held a **seed** becomes a **new block** `<batch_no>/Bn`. n is the next free number for that batch, filling any gaps. The seed is still attached to the new block.
- A cell that held a **block** gives back the **same block number** with its new grown dimensions.
- Each block is received with Cts, L, W, H and photo B(n). The chocolate is closed (example: CH_140 was 159.71 ct in → 97.48 ct of blocks out).

**B. Block → Seed removal / slicing** (176 transactions, received one by one):
- **Block grown on a purchased seed:** the original seed is separated and gets its own receive with new dims (e.g. seed 1.33 ct, 11.05×9.53×0.82 → 1.28 ct, 9.30×8.85×0.83). It goes **back to Available Seeds** and can be loaded again. The block is marked "seed separated = Yes" with its new weight.
- **Grown block with no seed attached:** a thin bottom plate is sliced off and becomes a **new child block** `<block_no>/1`, `/2`… (linked to its parent). The **parent keeps its number** with reduced height. Example: PE20/P00072/B64/2 went 5.77 ct ×4.43 → 4.93 ct ×3.86, and a new PE20/P00072/B64/2/1 was made at 0.84 ct ×0.57. Both can go back into a batch.
- Receive defaults: color WHITE, stress T2, size band picked from height.

### The real recycling loop (traced on one piece's family)
```
Seed bought 1.33ct → In Batch (PE20) → grown → chocolate CH_140 (159.71ct)
  → Dept transfer → PKT: chocolate → 235 blocks incl. B64
      → PKT on B64: seed separated → seed 1.28ct back to stock → In Batch again
      → B64/2 (plate) → In Batch → grown inside next chocolate → PKT receive (same no., 4.43mm)
          → PKT slice: B64/2 now 3.86mm  +  new plate B64/2/1 (0.57mm) → both back to batches
```
3,463 blocks so far: 1,388 had their seed separated, 1,088 are child plates of a parent block, and 98 were scrapped.

### Weak points in Kodllin's laser flow
- No laser **weight-loss** tracking or report, by operator, piece type or process.
- No **pending-at-laser** list with ageing. You can't see what's been out too long.
- No in-house vs **outside party** distinction or job charges. Issues go to a "karigar" user (4 laser operators so far).
- Receives are typed one row at a time. You're already planning a Chrome extension just to speed this up.
- The child-block numbering and seed return rules exist only in people's heads and in Kodllin's code.

## 7. Pain points to fix in the new app

- Operators write paper sheets → you re-key everything into Kodllin and Excel, and photos travel through 30 WhatsApp groups.
- Desktop-first tables; no phone flow; no offline mode.
- Piece data hidden in serialized blobs; no true per-piece genealogy (seed → batch → chocolate → block → polished).
- Readings and process-parameter modules sit unused because entry is too slow.
- One shared login culture; signatures live on paper (Gopal, Deena's star, etc.).
- Run hours have to be fudged to match the sheet because the start/end aren't captured at the moment they happen.
- Heavy unused template baggage; AMC expired.
