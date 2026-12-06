# Test plan · real-batch replay (PE17 MAY-01-26 → PE02 JUN-04-26 → PE28 SEP01-26)

Branch: `test/real-batch-replay`. Source scans: `test-data/Document_67.pdf` (PE17, 23 pp), `Document_68.pdf` (PE02, 21 pp),
`Document_69.pdf` (PE28, 18 pp). They are in the repo folder but **git-ignored** (35 MB of company scans; not pushed to GitHub).

Status: **executed 06-12-2026 on a local Supabase (option A). Results: `TEST_REPORT.md`.**

---

## 1. Environment (decision needed before I start)

Rule 0.1 says never touch production. Today the app has **one** Supabase project, used for both live data and the tests (tests make
`TST…`/`E2E…` records and delete them). That does not meet rule 0.1, so the replay needs a separate database. Options:

| Option | How | Notes |
|---|---|---|
| **A. Local Supabase in this cloud container** (recommended) | Docker works here (`dockerd` started, images pull). `supabase start` runs Postgres + Auth + PostgREST + Storage locally; I apply `supabase/migrations/0001…0063` and point a local `next start` at it. | Nothing leaves the container. Thrown away when the session ends (the Playwright replay scripts let it be rebuilt any time). **My first attempt to download the Supabase CLI was blocked by this session's safety check, so I need your OK to run it.** |
| B. Separate Supabase "staging" project | You create a free project in the Supabase dashboard and give me its URL and keys through the secure credential form. | Persists between sessions; costs nothing on the free tier. |
| C. Live project with test-prefixed records | Today's method. | Breaks rule 0.1, so only if you explicitly accept it. |

Master data (machines PE01–PE30, staff, recipes M-1/P-1, closure reasons, sites) is seeded by SQL. That is allowed by rule 0.3.
Everything else goes through the UI.

## 2. What I read in the code (relevant to this test)

- **Schema:** `seeds`, `blocks` (parent_block_id, seed_id, chocolate_id), `chocolates`, `batches` (former_nos, recipe), `batch_cells`
  (held_at_cycle, added_at_cycle), `cycles` (run_no, start/end, metrics, output_type, is_final), `cycle_cell_heights`, `readings`,
  `checklist_runs/steps`, `laser_jobs/inputs/outputs` (processes, batch_id), `polish_jobs/pieces`, `piece_events` (genealogy log),
  `photos`, `audit_log`, `people` (PIN hash), `person_sessions`.
- **Offline sync:** every floor action goes through `act()` → IndexedDB outbox → `sync_push` → `sync_apply` (client_id dedupe,
  applied in device order, `person_session_id` carries the PIN signer).
- **Calculations:** `src/lib/formulas.ts` (`cycleMetrics`), with the same formulas on the server in `floor_cycle_end_core`
  (run hours = end − start; growth rate = net height ÷ run hours × 1000; MKB). The dashboard is `dashboard(p_days)` → `/dashboard`.
- **Lineage today:** seed → block at the first separation (B… keeps `seed_id`). A slice at the laser → **new seed S…** with
  `from_block_id` / `from_batch_id`. A removed mother seed keeps its number. `piece_history` shows parent, seed, chocolate and
  children for one piece.
- **Kodllin import:** built (`scripts/kodllin_import.mjs`), already run on live data.

## 3. Scenario → screens / tables / how it is driven

Mobile = Playwright Pixel-class 390×844; desktop = 1440×900. Every operator step is signed with that person's PIN.

| # | Scenario | Screens (route → component) | Tables touched | Driven by |
|---|---|---|---|---|
| A1 | Receive MSV seeds with per-seed L/W/H/ct | `/purchase` | purchases, seeds, piece_events | UI |
| A2 | Checklist (8 steps, each signed by its own person), make batch, start main run (moly string, recipe, treatment time, initial Hg/SW, plotting photo) | `/machine?code=PE02` → Checklist, `/batches?make=1` → LoadBatch, StartCycle | checklist_runs/steps, batches, batch_cells, cycles, cycle_cell_heights, photos | UI |
| A3 | 3-4-3 staggered layout (10) and 3×3 (9); cell order; held = X/empty | LoadBatch grid, StartCycle hold/add | batch_cells | UI |
| A4 | Next cycle start with IW/IH ≠ previous FW/FH (e.g. 89.86 → 83.86) | StartCycle | cycles | UI (expected **GAP**: no forced laser step or reason today) |
| B5 | Hourly readings, range checks | `/machine` → ReadingForm | readings | UI |
| B6 | Airplane mode: 5 readings + closure offline, then reconnect | same + EndCycle; `context.setOffline` | sync_inbox, readings, cycles | UI |
| B7 | Two operators on one phone, PIN switch | PersonPicker, SignOff | person_sessions, audit_log | UI |
| B8 | Midnight / month-end readings (PE28 CY-4, 12 days) | ReadingForm | readings | UI |
| C9 | Close with every real reason (managed list + free text) | EndCycle | end_reasons, cycles | UI (+ seed missing reasons) |
| C10 | Sheet running hours ≠ clock time (PE02 C6: 197:56 vs 198:28) | EndCycle | cycles.run_hours | UI (expected **GAP**: app computes from the clock) |
| C11 | Final grid + result photo; avg FH = grid mean | EndCycle → HeightEntry | cycle_cell_heights, photos | UI |
| C12 | Short failed cycle (PE02 C3, 14:21, 0.08 mm) | EndCycle, dashboard | cycles | UI |
| D13 | Growth rate vs answer key, mismatch over 2 % | batch / result sheet `/result` | cycles | UI read-back + SQL check |
| D14 | Carat gain per cycle and per hour; per-piece avg over running pieces only | `/result`, `/batch` | cycles, batch_cells | read-back |
| D15 | Batch totals (hours, GH, yield) | `/batch`, `/result` | — | read-back |
| E16 | Laser packet: chocolate → blocks with ct/L/W/H, photos B (1)… | `/laser` Issue, Receive → Separate | laser_*, blocks | UI |
| E17 | Facing between cycles; next IW = receive total | `/laser` Receive (Same Ht Facing) → StartCycle | laser_job_outputs | UI |
| E18 | Strip/rework where height goes down (PE28) | `/polish` or `/laser` | polish_job_pieces / laser outputs | UI |
| E19 | "With / without polish" per cycle | batch route | polish_jobs | UI (expected **GAP**: no explicit flag; inferred from the route) |
| F20–22 | Hold 3 pcs; crack / corner heat status; 8 of 9 running | StartCycle hold, receive "hold", `/hold` | batch_cells.held_at_cycle, piece_events | UI |
| G23–24 | Slice PE17 pieces → lot JUN-04-26 → PE02; slice PE02 → SEP01-26 (9) → PE28; PE02 continues | `/laser` Issue (Slice) → Receive cut → LoadBatch with the new S… seeds | laser_*, seeds (origin=slice), blocks | UI |
| G25 | Genealogy PE28 seed → PE02 → PE17 → MSV seed, and forward | `/piece?q=…` | piece_events, seeds/blocks links | UI read-back |
| H26–28 | Dashboard: GR and carat per machine, closure reasons with drill-down, date / machine / lot filters | `/dashboard` | dashboard() | UI read-back |
| I29 | Closed-cycle edit rights + audit; signed step not editable | `/admin`, machine history | audit_log | UI |
| I30 | Export batch history (CSV/Excel) vs answer key | `/result` | — | UI |
| I31 | Kodllin import diff (if these batches exist in the Kodllin data) | script + SQL | — | script |
| J32 | One-hand mobile check: tap ≥44 px, numeric keypads, no horizontal scroll, screenshot every screen | all operator screens | — | Playwright audit script |

## 4. Order of execution

1. Environment (§1) → apply migrations → seed master data (30 machines, staff with PINs, recipes, moly strings, closure reasons).
2. Transcribe all 62 scan pages into `test-data/replay/data/*.json` (readings, grids, signers, times). Anything unreadable or
   different from the answer key goes into the data-question list, unguessed.
3. Replay in time order, as the sheets happened: PE17 a, b → slice → PE02 C1… / PE17 C1… → slice → PE28 CY-1…CY-4 → PE02 C7, PE17 C6.
   One Playwright script per batch, plus a runner that rebuilds everything from a clean DB.
4. After each cycle: read the numbers back from the UI and compare with the answer key (calculation diff table).
5. Dashboard, permissions, export, mobile audit.
6. `TEST_REPORT.md`: scenario table, bugs by severity, calculation diff, data questions, missing features, top 5.
   Obvious low-risk fixes get their own commit on this branch; business-logic or schema changes are listed for you, not made.

## 5. Already expected as gaps (to be confirmed by the run, not assumed)

- Running hours typed from the sheet (not clock difference) and the downtime gap (C10).
- Required laser/facing step or reason when the next IW/IH differs from the last FW/FH (A4).
- Growth-rate mismatch flag against a sheet value, and outlier flag (PE17 b = 11.20) (D13).
- Explicit "with / without polish" flag per cycle (E19).
- Lot names like "JUN-04-26": the app numbers batches P…; the sheet's Run No can go in the cycle's run no field.
- Bulk slicing of a whole batch into a new lot in one step (today: one block at a time at the laser).
- Seed-sum vs sheet initial weight difference (46.51 vs 46.445) flag.
- Batch history export (CSV exists for the laser loss report only).
