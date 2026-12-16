# Pearl CVD — Production Redesign & Implementation Plan for Claude

**Target Repository:** `jaivikgabani-crypto/pearl-cvd` (live at `pearllgd.com`)
**Stack:** Next.js 15 (App Router, React 19, Tailwind 4) · OpenNext on Cloudflare Workers · Cloudflare R2 photos · Neon PostgreSQL (Data API proxy `/api/sb/[...path]`) · Dexie offline outbox PWA
**Audit Baseline:** Build `3e92be3`, SQL migrations `0001`–`0122`, live browser inspection + full codebase audit (16 Dec 2026)

## How to Use This Plan With Claude (Low-Compute Protocol)

Do **not** paste the entire plan into one Claude session. Feed **one Phase per session** (or one PR per Phase) and instruct Claude:

> *"Implement **Phase N** from `CLAUDE_REDESIGN_PLAN.md`. Follow `CLAUDE.md` rules: DB migration first (dry run then apply to Neon), touch only the files listed in Phase N, keep light + dark theme contrast ≥ 3:1, run `npm run typecheck && npm run lint && npm test` and affected Playwright specs (`@dark-mode`), then stop and report in 5 lines."*

Each phase below is self-contained, ordered by dependency, and explicitly scoped to exact files and SQL migrations (`0123`–`0128`) so Claude does zero repo-wide scanning.

## Audit Summary: Live Browser & Codebase Findings

| Area | Verified Symptom (Live / Code) | Exact Root Cause | Target Phase |
| ----- | ----- | ----- | ----- |
| **Offline Sign-In Trap** | Live browser stuck on `Offline · 1 waiting` (`Sign-in (offline)`), `Sync now` disabled, all data pages stuck on `First time needs internet` | `src/lib/session.tsx` (lines 173–186) silently falls back to `person_session.open_offline` on any transient RPC/cold-start error; `/sync` disables retry | Phase 1 |
| **Misleading Offline Dashboard (Live)** | While offline (`0/0 machines`), Today shows green `"All running smoothly"` and inconsistent placeholders (`At laser —` vs `Down 0`, `At polish 0`) | `src/components/desk/OwnerDesk.tsx` renders empty-alert success state and `0` counts before initial sync completes | Phase 1 |
| **Static Tab Titles** | Every browser tab shows `Pearl CVD` (`/`, `/machines`, `/batches`, `/piece`, `/admin`, etc.) | `src/app/layout.tsx` sets static `metadata.title`; client pages never update `document.title` | Phase 1 |
| **Photo Lightbox** | Full-screen single-image modal; no pinch zoom, no PC cursor zoom, no swipe/`>` for multiple photos | `src/components/PhotoView.tsx` renders single `fixed inset-0` `<img>` with no transform/gesture or gallery index | Phase 1 |
| **UI Polish Bugs (Live)** | Sliding active-tab pill lags/misaligns on Desk & `/admin`; `/scan` highlights `More` in sidebar; duplicate active `Deenanath` accounts (`admin` + `supervisor`) | `Tabs` indicator calc in `src/components/ui.tsx`; `AppShell.tsx` nav matcher; duplicate rows in `people` | Phase 1 |
| **Batch Grid Scroll Bug & Slow Entry** | Mobile screen jumps/scrolls behind sheet when tapping a cell; no Type vs. QR choice; closes after every cell; no weight/height/seed-size search | `LoadBatch.tsx` (`PiecePicker` line 278 `autoFocus`) triggers `watchKeyboard()` → `window.scrollBy()` in `src/lib/focus.ts` on background page | Phase 1 |
| **Raw Numbers Instead of `Machine · Run Name`** | Late alerts show `PJ/0006`; Laser Loss/Register, Polish `OneChallan`, `flow.ts`, `saved.ts` show `job_no`; blocks/seeds cannot search by `Machine · Run Name` | 7 UI leak sites + `floor_pieces` (`PieceRow`) omits `machine` and `run` | Phase 2 |
| **Missing Chocolate Lineage Links** | `C1073` shows `Recorded as its 8 separate pieces B22407-B22414` as plain text instead of clickable links | `src/app/piece/page.tsx` (line 74) skips `piece_lineage` when `d.type === 'chocolate'` | Phase 2 |
| **CVD Start Time & Stages** | Start time is editable (`datetime-local` + migration `0114`); no Chamber Load / Condition / Vacuum / O₂ Clean stages; no early dust Clean & Restart | `StartCycle.tsx` line 123, `EndCycle.tsx` (only permanent shutdown), `cycles` table lacks stage timestamps & pause segments | Phase 3 |
| **Unlabeled Packet Splits & Laser → Polish** | `blocks` requires picking exact `block_id`s; Laser cannot send loose/packet blocks straight to Polish or split partially | `0119`–`0121` lack count+weight lot splits; `laser/Receive.tsx` line 275 only chains Polish for whole batch chocolate separation | Phase 4 |
| **Handover Friction & Double-PIN Fatigue** | Async `handovers` lock (`0111`) clashes with `TwoSignOff`; shared phones lock every 5 min AND ask PIN on every save | `session.tsx` (`SHARED_AWAY_MS = 5m`) + `SignOff.tsx` + `handovers` guard | Phase 5 |
| **Rollout Complexity & Backlog Entry** | 29 routes overwhelm new employees; locking `start_at` globally would block historical backlog catch-up | No role-focused 3-action home screen; no Admin Backlog Catch-Up mode | Phase 6 |

## Phase 1 — Stability, Mobile UX Fixes & Core Polish

**Goal:** Eliminate the offline deadlock, fix all daily UI friction (photo viewer, tab titles, grid scroll bug, sliding pill, sidebar highlight, misleading offline dashboard), and clean duplicate user profiles.
**Migrations:** None (frontend + data hygiene query only).

### 1.1 Fix `Offline · 1 waiting` Sign-In Deadlock

* **Files:** `src/lib/session.tsx`, `src/app/sync/page.tsx`, `src/components/SyncBadge.tsx`

* **Changes:**

  1. In `signInPerson()` (`src/lib/session.tsx` lines 173–186): retry `open_person_session` up to 2 times with 1.5 s backoff on network/5xx errors (handles Neon cold starts). Only fall back to `checkPinOffline` if `navigator.onLine === false` **and** a valid cached `floor` snapshot already exists in IndexedDB; otherwise display the exact server error with a **Retry** button instead of trapping a fresh browser in `Sign-in (offline)`.

  2. In `src/app/sync/page.tsx`: keep **Sync now / Retry connection** clickable whenever the queue is non-empty (ping `/api/version` to re-verify connectivity instead of trusting a stale `online` flag) and display the last sync error message clearly.

### 1.2 Dynamic Browser Tab Titles

* **Files:** `src/lib/usePageTitle.ts` (new, ~10 lines), `src/components/ui.tsx` (`Page`), `src/app/machine/page.tsx`, `src/app/piece/page.tsx`, `src/app/batch/page.tsx`, `src/app/page.tsx`

* **Changes:**

  * Create `usePageTitle(title?: string | null)` that sets `document.title = title ? `${title} · Pearl CVD` : 'Pearl CVD'`.

  * Wire it automatically into `<Page title={...}>` (extracting string titles) and explicitly on dynamic detail routes:

    * `/machine?code=PE01` → `PE01 · Dec 01 '26 · Pearl CVD`

    * `/piece?q=CH_1073` → `C1073 · PE04 May 01 '26 · Pearl CVD`

    * `/batch?id=...` → `PE06 · Dec 01 '26 · Pearl CVD`

    * `/` → `Today · Pearl CVD`

### 1.3 Upgraded Compact Photo Viewer + Zoom + Multi-Photo Gallery

* **Files:** `src/components/PhotoView.tsx`, plus call sites in `src/components/floor/OwnerMachine.tsx`, `src/components/floor/RunningData.tsx`, `src/app/piece/page.tsx`, `src/app/batch/page.tsx`, `src/components/PhotoInput.tsx`

* **Changes:**

  * Keep backwards compatibility for single-image `<PhotoView src full alt />` and add optional `gallery?: { src: string; full?: string | null; alt: string }[]` and `startIndex?: number` props.

  * **Modal size:** Replace full-bleed `inset-0` image sizing with a centered compact dialog (`max-w-2xl w-[92vw] max-h-[75dvh]` on PC, `w-[94vw] max-h-[70dvh]` on mobile) with rounded corners, caption/counter (`2 / 5`), zoom reset button, and crisp `✕` close button.

  * **Mobile gestures:** Two-finger **pinch-to-zoom** (1× to 4×) + drag-to-pan when zoomed; horizontal **swipe left/right** to switch photos when at 1× zoom.

  * **PC controls:** **Mouse-wheel zoom** centered on cursor position + click-to-toggle 2× zoom + drag-to-pan when zoomed; **`<` / `>`** navigation buttons and `ArrowLeft` / `ArrowRight` / `Escape` keyboard shortcuts.

  * Wire `gallery` into every multi-photo grid (`OwnerMachine`, `RunningData`, `piece/page.tsx`, `batch/page.tsx`, `PhotoInput`) so tapping any thumbnail lets the user step through the entire set.

### 1.4 Batch Grid Cell Scroll-Jump Fix & Fast Piece Entry

* **Files:** `src/lib/focus.ts`, `src/components/floor/LoadBatch.tsx`

* **Changes:**

  1. **Fix scroll jump (`src/lib/focus.ts`):** In `showAboveKeyboard(el)`, immediately `return` if `el.closest('[role="dialog"], [data-modal="true"]')` is inside a fixed overlay so the background grid page never scrolls when typing in a modal. Lock `document.body.style.overflow = 'hidden'` while `PiecePicker` is open, and constrain `PiecePicker` height using `visualViewport.height` so it stays cleanly above the iOS keyboard.

  2. **First-cell mode choice (`Type / Search` vs. `Scan QR`):** When `PiecePicker` opens, display a clear 2-button segmented toggle at the top: **Type / Search** | **Scan QR** (embedding `<Scanner>` directly inside the sheet). Remember the chosen mode as cells advance.

  3. **Instant Auto-Advance:** In `LoadBatch.tsx` `add()`, instead of `setPicking(null)`, automatically compute the next empty cell in row-major order and keep `PiecePicker` open on `Cell N+1` (with a compact pill showing `Added Cell N · Next: Cell N+1` and a `Done` button). Operators can scan or add 30+ pieces continuously without re-tapping the SVG grid.

  4. **Smart Seed/Block Search Helper:** Upgrade `PiecePicker` filter logic (`LoadBatch.tsx` lines 266–273) to support:

     * Quick toggle chip: **Match batch seed size** (e.g., `10×10` or `15×15`, matching `length` & `width` within ±1.0 mm of `seedSize`, plus explicit `L×W` input like `10/10` or `15/15`).

     * Inline **Weight (ct)** and **Height (mm)** filter inputs or numeric search (`numMatch` against `weight`, `height`, `length`, `width`).

     * Display `Machine · Run Name` badge on every result row (powered by Phase 2's `floor_pieces` upgrade).

### 1.5 Live UI Polish Fixes

* **Files:** `src/components/ui.tsx` (`Tabs`), `src/components/AppShell.tsx`, `src/components/desk/OwnerDesk.tsx`

* **Changes:**

  * Fix `Tabs` active indicator alignment by recalculating pill `offsetLeft`/`offsetWidth` via `ResizeObserver` + `useLayoutEffect` (or pure CSS active pill per button to eliminate transition lag completely).

  * Fix `AppShell.tsx` active nav matching so `/scan` does not highlight `More`.

  * Fix `OwnerDesk.tsx` unloaded/offline state: show `—` consistently across all 4 top summary cards (`Running`, `Down`, `At laser`, `At polish`) before initial sync completes, and show an amber `"Not synced yet — connect to load live machine status"` card in **Needs attention** instead of a false green `"All running smoothly"`.

  * **Admin Data Hygiene:** Inspect `people` in Neon for duplicate active `Deenanath` rows (`admin` + `supervisor`) and deactivate/merge the duplicate so handover pickers never show ambiguous duplicate names.

**Phase 1 Verification:**

* `npm run typecheck && npm run lint && npm test`

* `npx playwright test --grep @dark-mode`

* Manual check on 390px iPhone viewport + desktop: tap Cell 1 in `Make a batch` (zero background scroll jump, Type/QR switch, auto-advance to Cell 2), open 3+ photos (pinch/wheel zoom + swipe/`>`), verify dynamic tab titles on 5 routes.

## Phase 2 — Universal `Machine · Run Name` Identity & Full Lineage

**Goal:** Make `Machine · Run Name` (e.g., `PE04 · May 01 '26`) the universal identifier and search key across every screen, piece, packet, and alert, and make every parent/child relationship clickable.
**Migration:** `supabase/migrations/0123_identity_and_lineage.sql`

### 2.1 Database Migration (`0123_identity_and_lineage.sql`)

1. **Enrich `floor_pieces` RPC:** Append `machine` (index 8) and `run` (index 9) to every `seed`, `block`, and `finished` tuple returned by `floor_pieces` (joined from the piece's latest `cycles` / `batches.ident_machine_id` + `ident_run`). This lets **all** offline/client pickers (`LoadBatch`, `laser/Issue`, `polish/Issue`, `Transfer`) display and search blocks and seeds by `Machine · Run Name` with zero extra network calls.

2. **Chocolate & Full Lineage in `piece_history_core` + `piece_lineage`:**

   * Extend `piece_history_core` (and `piece_lineage`) for `type = 'chocolate'` to return `children`: all blocks separated from that chocolate (`blocks.source_chocolate_id = ch.id` or linked via `laser_job_inputs`/`batch_cells`), including each block's `id`, `block_no`, `short_code`, `weight`, `height`, `status`, `machine`, `run`, and current `packet_no` (`PKT-n`) + `box_id` if stored in a packet.

   * Ensure `block → recovered seed` (`seed_removal`), `block → sliced seeds` (`slice`), and `block → sub-blocks` (`parent_block_id`) all return bidirectional clickable links with `machine` + `run`.

3. **Include `machine` + `run` on Laser & Polish board RPCs:** Ensure `laser_board`, `polish_board`, `laser_loss_report`, and `laser_register` return `machine` + `run` summary arrays for every job (including jobs on loose/stock/packet blocks where `batch_id` is null).

### 2.2 Eliminate All 7 Raw Job/Batch Number Leaks in UI

* **`src/components/desk/OwnerDesk.tsx` (lines 56–57):** Render `Machine · Run Name` (via `BatchName` / `batchTitle`) for late Laser and Polish alerts instead of `PJ/0006` / `LJ/0001` (keep job number only as muted secondary text if needed).

* **`src/components/laser/LossReport.tsx` (line 32) & `src/components/laser/Register.tsx` (line 32):** Lead each row with `<BatchNames />` (`Machine · Run Name`), putting `job_no` in small muted metadata.

* **`src/app/polish/page.tsx` (lines 95, 100, 106):** Resolve `Machine · Run Name` for both batch jobs and stock/packet jobs (including inside `OneChallan`).

* **`src/lib/flow.ts` (line 77) & `src/lib/saved.ts` (line 86):** Replace raw `st?.job_no` / `p.job_no` in status sub-lines and confirmation cards with `Machine · Run Name`.

* **`src/components/laser/Issue.tsx` (lines 68–71) & `src/components/polish/Issue.tsx` (lines 47–48) & `src/components/floor/LoadBatch.tsx`:** Enable `nameMatch(q, batchName(machine, run))` on **blocks and seeds**, not just chocolates.

### 2.3 Clickable Lineage on Piece & Chocolate Pages

* **File:** `src/app/piece/page.tsx`

* **Changes:**

  * Remove the `if (d?.type === 'seed' || d?.type === 'block')` guard on line 74 so `chocolate` also renders full **Separated Blocks** & **Packet (`PKT-n`)** clickable cards (e.g., on `C1073`, clicking `PKT-4` opens `/boxes?box=...`, and clicking any of `B22407`–`B22414` opens `/piece?q=B22407` with weight, height, and current status).

  * Add clear visual cards for:

    * **Separated into blocks** (on Chocolate pages)

    * **Seed removed from block** / **Recovered from block** (bidirectional)

    * **Sliced into seeds** / **Cut into sub-blocks** (bidirectional)

**Phase 2 Verification:**

* Search `PE04 May 01` in Stock, Laser Issue, Polish Issue, and Batch Grid `PiecePicker` → returns matching chocolates, blocks, seeds, and packets.

* Open `/piece?q=CH_1073` → displays clickable links for all 8 separated blocks (`B22407`–`B22414`) and their packet if assigned.

* Open Owner Desk with a late polish job → displays `Machine · Run Name`, never bare `PJ/0006`.

## Phase 3 — Real CVD Process Stages, Locked Methane Start & Clean-Restart

**Goal:** Align the reactor timeline with actual Pearl Exim MPCVD physics (Chamber Load → Condition Check → Vacuum → 2×11 min O₂ Clean → Locked Methane Start), support early dust/heating Clean & Restart without fake result sheets, and provide an Admin Backlog Catch-Up mode.
**Migration:** `supabase/migrations/0124_cycle_stages_and_segments.sql`

### 3.1 Database Migration (`0124_cycle_stages_and_segments.sql`)

1. **Add stage columns to `cycles`:**

   * `chamber_loaded_at timestamptz`

   * `condition_checked_at timestamptz`, `condition_ok boolean`, `condition_note text`

   * `vacuum_started_at timestamptz`

   * `o2_clean_started_at timestamptz`, `o2_clean_minutes int default 22` (representing `2 × 11 min`)

   * `is_backlog_entry boolean not null default false`

2. **Create `cycle_segments` table** (tracks active methane deposition segments when a cycle is paused for early clean & restart):

   * `id uuid primary key`, `site_id uuid not null`, `cycle_id uuid not null references cycles(id)`, `segment_no int not null`, `methane_started_at timestamptz not null`, `paused_at timestamptz`, `pause_reason text`, `restarted_at timestamptz`, `started_by uuid references people(id)`, `paused_by uuid references people(id)`.

   * On normal `cycle.start`, auto-insert Segment 1 (`methane_started_at = start_at`).

   * Add sync actions:

     * `cycle.stage_update` (records `chamber_loaded_at`, `condition_checked_at` + `condition_ok`, `vacuum_started_at`, `o2_clean_started_at`).

     * `cycle.pause_clean` (closes active segment `paused_at = server_now()`, sets machine display status to `Cleaning / Prep`, requires `pause_reason` e.g. Dust / Particle / Heating).

     * `cycle.resume_methane` (opens next `cycle_segments` row with `methane_started_at = server_now()`, returns machine to `Running`).

3. **Lock `start_at` for Live Operators:**

   * In `floor_cycle_start_core`: ignore client-supplied backdated `start_at` unless `p->>'backlog' = 'true'` AND `can('admin.manage')` is true; otherwise stamp `start_at = now()` (server clock) when Methane Start is triggered.

   * Restrict `cycle.start_time` (`0114`) strictly to `admin.manage` (not `floor.start_cycle`), keeping the `cycle_start_edits` audit log.

4. **Accurate `run_hours` Calculation:**

   * Create helper SQL function `cycle_active_hours(p_cycle_id uuid)` = sum of `(coalesce(paused_at, shutdown_at, end_at, now()) - methane_started_at)` across all `cycle_segments` (falling back to `start_at` for historical cycles without segments). Use this in `floor_snapshot`, `EndCycle`, and `OwnerMachine`.

### 3.2 Frontend Workflow (`StartCycle.tsx`, `EndCycle.tsx`, `Overview.tsx`, `OwnerMachine.tsx`)

* **Pre-Deposition Stage Stepper (`StartCycle.tsx` / `Overview.tsx`):**

  1. **Step 1 — Place Batch in Chamber** → 1-tap timestamp (`chamber_loaded_at`) + plotting photo.

  2. **Step 2 — Condition Check** → `OK` / `Not OK (note)` (`condition_checked_at`). Blocks Vacuum if `Not OK`.

  3. **Step 3 — Start Vacuum** → 1-tap timestamp (`vacuum_started_at`, shows live elapsed timer e.g. `1h 42m` against typical 1–3h band).

  4. **Step 4 — Start O₂ Clean (2 × 11 min)** → 1-tap timestamp (`o2_clean_started_at`, shows 22-min countdown).

  5. **Step 5 — Start Methane Recipe (Deposition Start)** → 1-tap action that locks `start_at = now()` (read-only, **no `datetime-local` input** for operators) and starts the live **Running Hours** clock.

* **Two-Path Stop Screen (`EndCycle.tsx`):**

  * When a machine is `Running`, show two distinct buttons:

    * **Stop for Clean & Restart (Same Cycle)** *(recommended when `< 15–20 hrs` for dust/particle/heating)*: captures reason + optional photo, pauses methane clock, and returns the machine to the pre-deposition stepper (Vacuum → 2×11m O₂ → Methane Restart) without creating a result sheet.

    * **End Cycle & Make Result** *(for normal completion, `> 15–20 hrs`, or hard power/plasma trip ending the run)*: existing 2-step `ShutDown` → `EndResult`.

* **Admin-Only Backlog Catch-Up Mode:**

  * On `StartCycle.tsx` and `EndCycle.tsx` (visible **only** to `can('admin.manage')`), add a subtle **"Backlog / Historical Entry"** toggle that unlocks date/time pickers so you can finish entering past cycles and currently running reactors to bring Pearl CVD live—stamped `is_backlog_entry = true` in the DB.

**Phase 3 Verification:**

* Operator role cannot see or edit `start_at` on `StartCycle` or `Overview`.

* Simulate a 4-hour run → Pause for Dust Clean (3 hours elapsed) → Resume Methane → 2 hours later, verify `run_hours` displays `6:00 hrs` (NOT `9:00 hrs`).

* Admin role toggles Backlog Entry → can enter historical start/end times cleanly.

## Phase 4 — Unlabeled Packet (`PKT-n`) Count+Weight Splits & Direct Laser → Polish

**Goal:** Match real floor handling of unlabeled blocks in packets (count + total weight splits) and enable direct Laser → Polish handovers for both full and partial jobs.
**Migration:** `supabase/migrations/0125_packet_lots_and_laser_to_polish.sql`

### 4.1 Database Migration (`0125_packet_lots_and_laser_to_polish.sql`)

1. **Packet Lot & Partial Split Support:**

   * Add `qty_total int`, `weight_total_ct numeric(10,3)`, `avg_height_mm numeric(6,2)`, `machine_code text`, `run_name text`, `source_chocolate_id uuid references chocolates(id)` metadata columns (or computed view) on `storage_boxes` (`purpose = 'packet'`) so every packet carries its `Machine · Run Name` and live remaining count + weight even when blocks have no individual stickers.

   * Add `packet_splits` (or `packet_lot_id` on `laser_job_inputs` / `polish_job_pieces`): allows issuing **`N` pieces + `W` ct** out of `PKT-n` without forcing the operator to guess specific `block_id`s:

     * Atomically decrements `PKT-n`'s remaining pool (`qty` and `ct`), allocates `N` unpicked blocks from the packet's pool (or creates a tracked lot record linked to `PKT-n` and `source_chocolate_id`), and logs a `packet.split` event.

     * On Receive from Laser/Polish, computes exact weight loss (`weight_out - weight_in`) and lets the operator either **return pieces to the same `PKT-n`**, **create a new `PKT-m`**, or **assign individual block IDs** when ready for Final/Next Batch.

2. **Direct Laser → Polish Routing (`laser_complete_and_route` RPC):**

   * Works for **any** Laser job (chocolate separation, batch loose blocks, OR packet/stock blocks).

   * Supports **3 outcomes** (including partial splits in one save):

     1. **All → Polish** (creates `polish_job` directly, marks Laser job complete, skips Lab round-trip).

     2. **All → Lab / Packet** (creates or updates `PKT-n`).

     3. **Split:** e.g., `6 pcs · 51.20 ct → Polish` + `2 pcs · 16.80 ct → Lab / PKT-n` in a single atomic transaction.

3. **Packet Search in `stock_search`:** Add `packet` as a first-class searchable tab/filter in `/stock` and `/boxes` indexed by `box_no` (`PKT-n`), `machine_code`, `run_name`, and `source_chocolate_no`.

### 4.2 Frontend (`boxes/page.tsx`, `laser/Issue.tsx`, `laser/Receive.tsx`, `polish/Issue.tsx`, `stock/page.tsx`)

* **Scan `PKT-n` in Laser / Polish Issue:** Scanning a packet QR opens a clean **"Issue from PKT-4 (`PE04 · May 01 '26` · 12 pcs · 115.20 ct)"** card with two fast options:

  * **Issue Full Packet (12 pcs · 115.20 ct)**

  * **Partial Split (Count + Total Weight):** enter `Pieces` (e.g., `4`) and `Total Weight (ct)` (e.g., `38.40`), auto-validating `qty <= remaining` and `weight <= remaining + tolerance`.

* **Laser Finish & Route UI (`laser/Receive.tsx`):** Replace the batch-only `next === 'polish'` checkbox with a universal **Where do finished pieces go?** step supporting *Direct to Polish*, *Back to Lab / Packet*, or *Split (some to Polish, rest to Packet)*.

* **Stock Packets Tab (`stock/page.tsx`):** Add a **Packets** tab alongside Seeds, Blocks, Chocolates, Molies—searchable by `Machine · Run Name` (e.g., `PE04 May 01`).

**Phase 4 Verification:**

* Create `PKT-1` from `C1073` (8 pcs · 80.00 ct) → scan `PKT-1` in Laser Issue → issue `5 pcs · 50.00 ct` → verify `PKT-1` now shows `3 pcs · 30.00 ct`.

* Finish Laser job → send `3 pcs · 27.50 ct` directly to Polish and return `2 pcs · 18.20 ct` to `PKT-1` → verify Polish job opens immediately and `PKT-1` updates to `5 pcs · 48.20 ct`.

## Phase 5 — In-Person Digital Register Handovers, Smart PIN Sessions & Universal Scan

**Goal:** Replace the physical paper register 1-to-1 with instant in-person sign-off, remove double-PIN fatigue while preserving 100% per-person audit trails, and turn `/scan` into a 1-tap floor action hub.
**Migration:** `supabase/migrations/0126_in_person_register_handovers.sql`

### 5.1 Database Migration (`0126_in_person_register_handovers.sql`)

* Update `laser.issue`, `polish.issue`, `laser.receive*`, `polish.receive`, `transfer.dept`, and `laser_complete_and_route` to accept `counterparty_person_id` + `counterparty_pin_verified: true`.

* When an **internal** handover is signed in person by the counterparty right on the screen, auto-insert the `handovers` row as **`confirmed`** immediately (no pending lock blocking Receive or next process!).

* Keep `handovers` in **`pending`** state *only* when the counterparty is not physically present (e.g., outside job-worker challan or remote transfer).

### 5.2 Smart Active-Profile Accountability (Fix Double-PIN Fatigue)

* **Files:** `src/lib/session.tsx`, `src/components/SignOff.tsx`, `src/components/AppShell.tsx`

* **Rules:**

  * **Personal Devices (`mode === 'personal'`):** Stay unlocked for 12 hours; **no per-action PIN modal** on routine saves (hourly readings, stage updates, batch layout). Only destructive actions (`Scrap`, `Cancel Job`, `Admin permissions`) show a confirmation modal.

  * **Shared Floor Devices (`mode === 'shared'`):**

    * Show a prominent, color-coded **Active Operator pill** in the top bar (e.g., `🟢 Ramesh · Switch`).

    * Increase inactivity auto-lock from 5 min to **15 min** (configurable in `/admin?tab=devices`).

    * Once signed in with their PIN, the operator can save hourly readings and stage updates across all 30 machines **without re-entering their PIN on every machine**.

    * **In-Person Digital Register Sign-Off:** On any department handover (`Lab ↔ Laser`, `Laser → Polish`, `Polish → Lab`, `Lab → Owner`), the logged-in issuer is pre-filled, and **only the receiving person** selects their name and enters their 4-digit PIN once right there—matching your paper register with half the taps.

### 5.3 Universal Contextual `/scan` Hub

* **File:** `src/app/scan/page.tsx`

* **Changes:** When a user scans any QR/barcode (`PKT-n`, `BOX-n`, `CH_xxxx`, `Bxxxx`, `Sxxxx`, or Challan), show a compact **Quick Action Sheet** right over the scanner (with a `View Full History` button) offering 1-tap role-aware actions:

  * Scanned `PKT-n` or `CH_xxxx` in Lab → **Issue to Laser** · **Issue to Polish** · **Split Packet** · **View Details**

  * Scanned active Laser/Polish Challan → **Receive / Send to Polish** · **View Job**

  * Scanned `Bxxxx` / `Sxxxx` → **View Lineage** · **Add to Packet** · **Issue**

**Phase 5 Verification:**

* Operator on shared phone signs in once → saves 3 consecutive machine readings with 0 extra PIN popups, all stamped with their `person_id`.

* Lab issues `PKT-1` to Laser → Laser operator enters PIN once on the same screen → handover immediately marked `confirmed` (no pending banner block).

## Phase 6 — Simplified Role Desks & Employee Go-Live Playbook

**Goal:** Make the app immediately obvious to every floor employee on Day 1 and provide a structured cutover path to clear your backlog and go live.
**Migration:** None (UI + Admin cutover helper).

### 6.1 Role-Focused Floor Home Screens (`src/components/desk/*`, `src/components/AppShell.tsx`)

Hide non-relevant navigation items per role so employees never see 29 routes:

* **Operator Desk (`LabDesk.tsx`):** 3 primary actions — **1. Running Machines (Hourly Readings)**, **2. Machine Stage / Start / Clean-Restart**, **3. Scan**.

* **Laser Desk (`LaserDesk.tsx`):** 3 primary actions — **1. Active Laser Queue**, **2. Finish & Send to Polish / Packet**, **3. Scan**.

* **Polish Desk (`PolishDesk.tsx`):** 3 primary actions — **1. Active Polish Queue**, **2. Return to Lab**, **3. Scan**.

* **Supervisor Desk:** Adds **Make a Batch**, **Packets & Boxes**, and **Issue / Receive Register**.

* **Owner / Admin Desk (`OwnerDesk.tsx`):** Full 30-machine overview, `Machine · Run Name` alerts, growth/downtime analytics, and **Backlog Catch-Up Mode**.

### 6.2 Go-Live Cutover & Backlog Playbook (For Pearl Exim Rollout)

1. **Day 1 — Data Hygiene & Snapshot (Owner/Admin):**

   * Deactivate duplicate `Deenanath` account in `/admin?tab=people`; verify all active staff + PINs + device modes (`personal` for Owner/Supervisors, `shared` for floor tablets/PCs).

   * Use **Admin Backlog Mode** to enter only **currently running reactors** (`PE01`–`PE30`), **open Laser/Polish jobs**, and **active packets/chocolates on the floor** (do not delay go-live by typing 6-month-old closed runs—bring those in later or via Kodllin import).

2. **Day 2 — Print Packet Labels & Shadow Run:**

   * Print `50×30 mm` `PKT-n` QR labels for all active block packets and stick them on the plastic packets.

   * Run the digital register alongside the paper register for 48 hours on **Lab ↔ Laser → Polish** handovers.

3. **Day 4 — Full Floor Cutover:**

   * Turn off Admin Backlog Mode for daily ops, enforce locked Methane Start times on all 30 reactors, and retire the paper register.

## Global Rules for Every Phase (Copy Into Every Claude Prompt)

1. **Database first:** Create `supabase/migrations/012X_...sql`, run dry-run, apply to Neon, then ship frontend code (`bash scripts/ship.sh`).

2. **Light + Dark Mode:** Use existing palette tokens in `src/app/globals.css` (zero hard-coded colors); verify `npx playwright test --grep @dark-mode`.

3. **Zero Regressions:** Preserve all dated owner decisions in code comments unless explicitly superseded by this plan (specifically: `0114` start-time edit restricted to Admin only; `0111` async handover bypassed when in-person PIN is verified).

4. **Update `docs/codemap.md`:** Append 1 concise line per completed phase (keep under 150 lines) so future Claude sessions stay fast and cheap.