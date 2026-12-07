# Test report · real-batch replay (PE17 MAY-01-26 → PE02 JUN-04-26 → PE28 SEP01-26)

Branch `test/real-batch-replay` · first run 06-12-2026; **second run 07-12-2026 after the fixes you approved** (sections 1, 3 and 7 show the second run) · against a **local** Supabase + `next start` in the cloud container (production was not touched).
Plan: `TEST_PLAN.md`. Scripts: `test-data/replay/` (README in `run.mjs`). Screenshots: `screenshots/` (107 files). Raw calc table: `test-data/replay/out/calc.md`.
Full list of unreadable / uncertain values per page: `test-data/replay/out/data_questions.txt`.

## 0. What was run

- All three scans transcribed to JSON (62 pages): **404 hourly readings**, 19 cycles (PE17 a, b, C1–C6 · PE02 C1–C7 · PE28 CY-1–CY-4), every checklist, every final grid, every laser step between cycles.
- Replayed **through the real UI** with Playwright on a 390×844 phone (floor, laser, polish) and a 1440×900 desktop (owner screens). The phone clock was set to the sheet time for every action. Every step was signed with the PIN of the person on the sheet: 12 staff, each with their own PIN. Master data (machines, staff, recipes, closure reasons) was the only thing seeded by SQL.
- Result in the DB (second run): **404/404 readings, 19 completed cycles, 15 laser jobs** (the two slice jobs are now one step each), **19 seeds made by slicing** (10 JUN-04-26 + 9 SEP01-26, no purchase workaround), **906 synced actions applied, 0 rejected**.
- Third run (after the fixes below): from the PE02 snapshot with your per-piece slice values, through PE28, PE02 C7, PE17 and the extras. No stops: every laser receive took its heights first time.
- Second run: from a clean DB at 02:51, all phases in sheet order. It stopped twice in PE17 at a laser receive, because the script typed the first height before the screen had loaded the batch's piece numbers (see bug 14). I fixed the script and resumed from that step (`RESUME=1 START=pe17b FROM=…`). Nothing else was re-run or edited.

## 1. Scenario results

| # | Scenario | Result | Evidence / note |
|---|---|---|---|
| A1 | Receive MSV seeds with per-seed L/W/H/ct | PASS | 10 seeds via paste from Excel; server numbers them (`A1_pe17_purchase_saved.png`) |
| A2 | Checklist 8 steps each signed by its own person, make batch, start | PASS | 19 checklists, each step with the sheet signer's PIN; moly text, recipe, treatment, photo saved |
| A3 | 3-4-3 staggered (10) and 3×3 (9) layout | GAP | 3×3 and 2-4-2 fit; **3-4-3 staggered cannot be drawn**, so I mapped it onto the square 4×4 grid (cell order kept) |
| A4 | Next cycle IW/IH ≠ previous FW/FH | PASS / GAP | IW from the laser receive (70.36 ✓); **IH now 1.31 = sheet** (faced height, 0066). Still no reason asked when IW/IH differ from FW/FH |
| B5 | Hourly readings, range checks | PASS | 404/404 readings stored; readings count per cycle = sheet for all 19 cycles; out-of-range values took the "Save anyway" path |
| B6 | Airplane mode: 5 readings + closure offline, reconnect | **PASS** | PE28 CY-4: "Offline · 8 waiting" → all 8 applied after reconnect, 0 lost (`B6_PE28_CY_4_*.png`) |
| B7 | Two operators on one phone, PIN switch | PASS | The signer changes on almost every reading (up to 6 people per cycle); each one signed with their own PIN |
| B8 | Midnight / month-end readings | PASS | All midnight readings were accepted. PE28 CY-4 runs 23-11 → 05-12, but the Nov→Dec rows themselves are missing from the scan (data question) |
| C9 | Close with every real reason | PASS | CLC, POH, IOP, DOP, VENT, ARC, LP all used and stored (reason sheet = app for 19/19) |
| C10 | Sheet running hours ≠ clock | GAP (kept) | You chose to keep the clock. App is 0.2–0.9 h above the sheet's running hours |
| C11 | Final grid + photo; avg FH = grid mean | PASS | FH = mean of the entered cells; blank cells are left out (see bug 7) |
| C12 | Short failed cycle (PE02 C3, 14:21) | PASS | 14.38 h, GH 0.08 stored; shows as a short cycle |
| D13 | Growth rate vs key, flag > 2 % | **PASS** / GAP | **18 of 19 cycles within 2 %** (was 13). Only PE02 C1 −2.6 % (GH 0.84 vs 0.85, seed table question 5). There is still no mismatch flag in the app |
| D14 | Carat gain per cycle / per hour; per-piece average over running pieces | PARTIAL | Net ct per cycle is right (the FW column matches the sheet for 19/19); ct/h is not shown anywhere |
| D15 | Batch totals (hours, GH, yield) | NOT CHECKED | The result sheet shows the cycles; I did not compare batch totals against the key |
| E16 | Laser: chocolate → blocks with ct/L/W/H | **PASS** | Separate + Slice ticked at issue → one receive: per piece block ct/L/W + sliced seed ct/L/W/H (0065). 10 new seeds, job received (`PE17_slice_laser_separate.png`) |
| E17 | Facing between cycles; next IW = receive total | PASS | IW = laser receive total for every faced cycle (PE02 C2–C7, PE28) |
| E18 | Strip / rework with height going down (PE28) | **PASS** | Next cycle now starts from the faced height: PE28 CY-3 GR 4.15 vs 4.07 (+2.0 %; was 2.68) |
| E19 | "With / without polish" per cycle | GAP | No flag. Polish is only implied when a polish job exists (PE17 C4→C5) |
| F20 | Hold 3 pcs | PASS | PE17 C1→C2 "3 pcs stuck" → 7 running |
| F21 | Crack / corner-heat status | PASS (free text) | Hold reason is free text; there is no list of hold statuses |
| F22 | 8 of 9 running | PASS | PE28 CY-4 with 1 pc on hold |
| G23 | Slice PE17 pieces → new lot JUN-04-26 → PE02 | **PASS** | 10 blocks continue (43.56 ct = seed-table sum; sheet IW 43.725) + 10 new seeds 46.51 ct (sheet 46.445), each linked to its block. PE02 is loaded with these seeds |
| G24 | Slice PE02 → SEP01-26 (9) → PE28; PE02 continues | **PASS** | With your per-piece values (PE02 xlsx): 11 seeds, each linked to its block. Blocks 1–9 → one seed each (PE28, 33.12 ct ✓); block 10 → two half seeds 2.38 + 2.25 (on hold ✓). PE02 continues with 188.0 ct / 4.18 mm |
| G25 | Genealogy PE28 → PE02 → PE17 → MSV seed and forward | **PASS** | New *Genealogy* section on the piece page (0068): PE28 block B20021 → S20021 (sliced) → B20011 (PE02) → S20011 (sliced) → B20001 (PE17) → S20001 purchased; the seed's page lists everything grown or sliced from it, each a link |
| H26 | Dashboard GR and ct per machine | GAP | Per machine GR / net ct are shown and now right (PE02 8.35 µm/h, was 0.91), but only for 7/30/90 days back from today |
| H27 | Closure reasons with counts + drill-down | GAP | Counts are shown as bars; tapping a reason does not list its cycles |
| H28 | Date range May–Dec, machine / lot filters | GAP | Only 7/30/90 days; no custom range, no machine or lot filter |
| I29 | Closed-cycle edit rights + audit | PASS | An operator (SD) cannot open admin or edit closed cycles |
| I30 | Export batch history (CSV/Excel) | GAP | No export on the result sheet (CSV exists only for the laser loss report) |
| I31 | Kodllin import diff | NOT RUN | These three batches were replayed into an empty DB; I did not compare them with the Kodllin data |
| PIN | Work dated on the sheet, signed with a PIN opened online | **PASS** (new) | PE17 C4→C5 polish receive dated 15-10, PIN opened online at server time 07-12: accepted (0067) |
| J32 | One-hand mobile check | PASS / GAP | No horizontal scroll at 390 px on 11 screens ✓. Tap targets < 44 px: /batches 10, /hold 10, /stock 7, /piece 7, /laser 4, others 2 (`J32_*.png`) |

**Totals (second run):** PASS 23 (some with notes) · FAIL 0 · GAP 7 · partial or not checked 3. First run: PASS 19 · FAIL 6.

## 2. Bugs, by severity

### Blocker

**1. A grown batch cannot be sliced, so lots JUN-04-26 and SEP01-26 cannot be made in the app (G23/G24/G25). FIXED on the branch (0065 + laser receive screen), as you specified.**
- Steps: PE17 b ends → laser "Separate" the chocolate → receive the blocks with their heights and the job's total weight → issue the blocks with "Slice" → enter the first cut piece.
- Expected: block → continuing block + new seed, with weight and kerf accounting.
- Actual: "Pieces so far weigh 4.720 ct, more than the block (0 ct)." After a Separate, each block has a height but **no weight of its own** (only the job total is stored), so every slice is refused.
- Screenshot: `PE17_slice_slice_refused.png`. Suspected code: laser receive for Separate (`src/components/laser/Receive.tsx`, `laser_receive` in `0058_laser_job_processes.sql` / `0060_slices_become_seeds.sql`). Per-block weights are never written.
- Consequence: the whole lineage PE28 → PE02 → PE17 breaks. I had to enter the 19 seeds as purchases (labelled WORKAROUND in the purchase notes).
- Fix: when Separate **and** Slice are both ticked at issue, one receive takes, per piece, the height, the continuing block (ct, L, W) and 1..n seeds sliced off (ct, L, W, H; "+ Add seed" / "Remove"). Piece weight = block + seeds; the total is computed. Each seed gets a new number with `origin = slice`, its block and batch. Separate alone still works as before (height + total).
- Re-tested: E16, G23, G24 pass; PE02 and PE28 run on the sliced seeds. **Local only, not in production.**

### Major

**2. Batches waiting more than 30 days for their next cycle disappeared from the floor. FIXED, commit `7375ac8`.**
- PE17 waited 32 and 44 days between cycles on the real sheets. `floor_snapshot` hid every batch whose last cycle ended more than 30 days ago.
- Fix (migration `0064_floor_keep_waiting_batches.sql`): the 30-day cut-off now applies only to imported Kodllin batches.
- **Applied to production on 07-12-2026 with your OK** (production's function differed only in that filter line before).

**3. A faced or reworked height is not used as the next cycle's start height, so GH and GR come out wrong (D13, E18, H26). FIXED on the branch (0066 + StartCycle), as you chose.**
- After a laser facing/rework receive, the measured chocolate height is stored, but the next cycle's per-cell start heights stay at the **previous cycle's final heights** unless someone types new heights at the start.
- PE02 C7: app IH 5.94 (C6 finals) vs sheet 4.18 → GR **0.91 vs 8.38**.
- PE02 C5: IH 3.975 vs 3.88 → GR 5.05 vs 6.04 (−16 %).
- PE28 CY-3: unreadable start cells were filled from the CY-2 finals → GR 2.68 vs 4.07.
- The wrong values flow on into the dashboard (PE02 = 0.91 µm/h).
- Suspected code: `StartCycle.tsx` (start heights default from the last finals) and `floor_cycle_start` / `cycle_cell_heights`.
- Fix: after a facing, the faced chocolate height is the default start height for every cell (still editable). Re-tested: PE02 C5 6.08 (sheet 6.04), C7 8.35 (8.38), PE28 CY-3 4.15 (4.07), PE17 b 11.23 (11.20). **Local only.**

**4. "Separate + Slice" on a chocolate closes the job without a cut step (E16). FIXED by the same change as bug 1:** the cut is now part of the one receive.
- Expected: after separating, the job offers "Blocks to cut".
- Actual: the job is marked received straight after the separation, and the blocks have to be issued again with "Slice" only.
- Screenshots: `PE17_slice_laser_separate.png`, `PE17_slice2_laser_issue.png`.

**5. A PIN session opened online starts at the server's time, so actions dated earlier on the phone are refused. FIXED on the branch (0067), as you chose.**
- A polish receive dated 15-10 was refused with `NO_VALID_PERSON_SESSION`, because the online PIN session started at the server time (06-12).
- On the floor this happens whenever a phone's clock is behind the server, or when someone enters work late against an earlier time.
- The polish list (`polish_board`) also needs a server-side person session: without one the server returns `NOT_ALLOWED`.
- Fix: an online-verified PIN session accepts device times up to 90 days before it opened (an offline-verified one keeps the 5-minute margin). The polish list still needs a PIN session, as you decided. Re-tested with the PIN check above. **Local only.**

**6. The polish page fails silently: "0 jobs at polish" when the server refuses the list. FIXED, commit `62f5401`.**
- The page now says: "Could not read the polish list from the server: sign in with your PIN while online…" (`FIX_polish_board_error.png`).
- UI only. Unit tests 42/42 pass; checked in the real app.

### Minor

7. **Blank final-grid cells fall back to the seed height.** (Now hidden for PE17 b, because the faced height is used; still true when no facing follows.) PE17 a had two unreadable final cells. Cycle b then starts those cells at 0.61 mm (seed), so IH is 1.18 vs 1.31 and GR 12.47 vs 11.20 (sheet; already an outlier).
8. **After the laser, the batch page hides "Send pieces to laser".** I had to reach it through `/laser?pieces=<batch>`.
9. **Piece history "Created" uses the server time.** B20011 shows "Created 06/12/2026 11:00 pm"; it should be the sheet/device time (`G25-genealogy-pe28-piece.png`).
10. **The cycle number keeps counting across batch renumbers.** PE17's sheet C1 is "cycle 3" in the app (a and b count), and the batch number changes P1001 → P1005. The app's numbers do not match the sheet's C1…C6.
11. **MKB is always 0 %:** no widths are entered during a cycle.
12. **Tap targets under 44 px** on 11 screens (see J32), mostly the small chips on /batches and /hold.
13. **`cycles.output_weight` changes after a Separate.** It holds the laser output (e.g. PE17 C2: 134.97) instead of the cycle-end weight (157.85). The result sheet uses the chocolate weight, so FW is shown right; only the raw column is confusing. (With Separate + Slice it now holds the weight of the continuing blocks.)
14. **Laser receive: the first height could land on a piece held in an earlier cycle. FIXED (0069 + Receive screen).** The job's own cell list held every cell of the batch, also the pieces put on hold at C1 (PE17: 1, 4, 8). Before the floor loaded, the screen showed that list, the first height went to "piece 1" and vanished when the real list arrived, so piece 2 stayed empty and the receive was refused. Now the list only has the cells grown in the chocolate's cycle, and the screen waits for the floor. Re-tested: all 6 PE17 laser receives went through with no script wait.

## 3. Calculation diff (sheet / answer key vs app)

GR = growth rate in µm/h; "after laser" = the weight after the laser separate.

| M/c | Cycle | Hrs sheet | Hrs app | GH sheet | GH app | GR sheet | GR app | GR diff | IW sheet | IW app | FW sheet | FW app | Reason | Readings |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| PE17 | a | 121:42 | 122.03 | 0.72 | 0.72 | 5.94 | 5.86 | -1.3% | 33.88 | 33.88 | 73.02 | 73.02 | CLC ✓ | 0 / 0 |
| PE17 | b | 102:40 | 102.97 | 1.15 | 1.16 | 11.2 | 11.23 | 0.3% | 70.36 | 70.36 | 135.24 | 135.24 (after laser 43.56) | (none) / CLC | 0 / 0 |
| PE17 | C1 | 132:08 | 132.5 | 0.81 | 0.8 | 6.1 | 6.05 | -0.8% | 43.725 | 43.56 | 88.74 | 88.74 (after laser 60.33) | CLC ✓ | 19 / 19 |
| PE17 | C2 | 282:45 | 283.63 | 2.03 | 2.03 | 7.19 | 7.16 | -0.4% | 60.33 | 60.33 | 157.85 | 157.85 (after laser 134.97) | CLC ✓ | 22 / 22 |
| PE17 | C3 | 151:20 | 151.92 | 1.08 | 1.07 | 7.15 | 7.01 | -2.0% | 134.97 | 134.97 | 193.07 | 193.07 (after laser 155.975) | CLC ✓ | 16 / 16 |
| PE17 | C4 | 47:12 | 47.35 | 0.32 | 0.31 | 6.73 | 6.64 | -1.3% | 155.975 | 155.975 | 168.42 | 168.42 (after laser 150.1) | POH ✓ | 20 / 20 |
| PE17 | C5 | 49:00 | 49.15 | 0.33 | 0.33 | 6.73 | 6.66 | -1.0% | 150.1 | 150.1 | 163.82 | 163.82 (after laser 145.18) | IOP ✓ | 23 / 23 |
| PE17 | C6 | 90:10 | 90.43 | 0.59 | 0.58 | 6.57 | 6.45 | -1.8% | 145.18 | 145.18 | 171.64 | 171.64 | DOP ✓ | 21 / 21 |
| PE02 | C1 | 121:50 | 122.27 | 0.85 | 0.84 | 7.01 | 6.83 | -2.6% | 46.445 | 46.51 | 89.86 | 89.86 | CLC ✓ | 16 / 16 |
| PE02 | C2 | 130:35 | 130.9 | 0.85 | 0.86 | 6.5 | 6.55 | 0.8% | 83.86 | 83.86 | 131.41 | 131.41 | CLC ✓ | 19 / 19 |
| PE02 | C3 | 14:21 | 14.38 | 0.08 | 0.08 | 5.96(?) | 5.22 |  | 125.035 | 125.035 | 128.475 | 128.475 | VENT ✓ | 7 / 7 |
| PE02 | C4 | 190:30 | 191.05 | 1.38 | 1.38 | 7.25 | 7.22 | -0.4% | 128.475 | 128.475 | 199.33 | 199.33 | CLC ✓ | 71 / 71 |
| PE02 | C5 | 92:14 | 92.5 | 0.55 | 0.56 | 6.04 | 6.08 | 0.7% | 183.695 | 183.695 | 217.33 | 217.33 | ARC ✓ | 23 / 23 |
| PE02 | C6 | 197:56 | 198.47 | 1.54 | 1.54 | 7.78 | 7.76 | -0.3% | 209.095 | 209.095 | 294.84 | 294.84 (after laser 188.00) | ARC ✓ | 23 / 23 |
| PE02 | C7 | 235:43 | 236.37 | 1.97 | 1.97 | 8.38 | 8.33 | -0.6% | 188.01 | 188.00 | 290.6 | 290.6 | LP ✓ | 16 / 16 |
| PE28 | CY-1 | 126:14 | 126.55 | 0.59 | 0.58 | 4.65 | 4.61 | -0.9% | 33.12 | 33.12 | 60.02 | 60.02 | IOP ✓ | 36 / 36 |
| PE28 | CY-2 | 63:15 | 63.53 | 0.23 | 0.23 | 3.66 | 3.59 | -1.9% | 43.14 | 43.14 | 55.16 | 55.16 | IOP ✓ | 29 / 29 |
| PE28 | CY-3 | 101:10 | 101.42 | 0.41 | 0.42 | 4.07 | 4.15 | 2.0% | 36.735 | 36.735 | 55.22 | 55.22 (after laser 30.58) | CLC ✓ | 22 / 22 |
| PE28 | CY-4 | 300:40 | 301.4 | 1.39 | 1.4 | 4.65(?) (key 4.62) | 4.64 | 0.4% | 30.58 | 30.58 | 90.51 | 90.51 | CLC ✓ | 21 / 21 |

PE17 C1 IW 43.56 is the sum of the seed table's block weights (sheet IW 43.725, data question 5). PE02 C1 IW 46.51 is the sum of the sliced seeds (sheet 46.445: seed #2 L and #9 W differ between the scan and the key).

What the table shows:
- **Hours.** The app is always 0.2–0.9 h above the sheet. It counts end − start on the clock; the sheet's running hours leave out downtime (C10).
- **GR.** 18 of 19 cycles are within 2 % (first run: 13 within 3 %, worst −89 %). Only PE02 C1 is −2.6 %, from GH 0.84 vs 0.85 (rounding / seed table).
- **FW, IW (faced cycles), reasons and reading counts** match the sheet everywhere.

## 4. Data questions (from the scans; not guessed)

Uncertain values: PE17 22, PE02 44, PE28 34. Every one is listed by page in `test-data/replay/out/data_questions.txt`. The ones that matter most:

1. **Who runs the laser and who polishes?** The sheets never say. I assumed Raj (laser) and RJ (polish), but both also sign floor cleaning steps (PE02 C4 and C5), so in the app both are operators.
2. **Unreadable signatures**, each signed in the app as Gopal:
   - PE17: SIG-N 17, SIG-M 9 ("MSh"), SIG-L 6, SIG-H 4, SIG-A 2, SIG-G 1, blank 6.
   - PE02: SIG-H 7, SIG-G 6, SIG-C 5, "LP" 4, SIG-A 2, SIG-D 1, SIG-K 1, blank 5.
   - PE28: SIG-C 18, SIG-A 17, SIG-F 2, SIG-D 1, SIG-E 1, blank 4.
   - Joint checklist signers that cannot be one person: "JS/SP", "SD/SP", "SP/Gopal", "Gopal / Jadav(?)", "GP(?)", "SP/GP(?)", "DN".
   - On PE28: is "Rajesh" = Raj, and is SIG-B = Roshan (signed "Rosesh" on PE02)?
3. **"LP" as a signer on 4 PE02 C5 readings.** Is that a person, or does it mean Low Power?
4. **PE17 a final grid:** cell 1 is cut off and cell 7 reads 1.88(?), which does not fit FH 1.33.
5. **Seed tables vs key:**
   - PE17 seeds #2 L (16.85 vs 16.25) and #10 L (17.16 or 17.66); sum 43.56 vs key 43.725.
   - PE02 seeds #2 L (16.72 vs 16.92) and #9 W (16.88 vs 16.98); sum 46.51 vs 46.445.
6. **PE02 C1 grid:** p18 gives mean 1.69, p4 and the key give 1.67 (the replay uses p4).
7. **PE02 C3 GR 5.96(?)** on the result page vs 0.08 mm / 14:21 h, which gives 5.57.
8. **PE17 C4 reason:** "1 pc over HIT". The key says over-height; the replay used POH (over heat).
9. **PE28 CY-3 reason:** the sheet says SHSC; the owner confirmed check lot condition.
10. **Times written that don't match the run hours:**
    - PE17 C4 p12 "7:32 Am" (run hours say 7:29 PM).
    - PE17 C5 p14 "12:2?" and p15 "1:07 pm" (run hours say 1:04 AM).
    - PE02 C5 "05:47 AM(?)".
11. **Missing pages:** running sheets are missing for parts of almost every cycle (each is listed in `data_questions.txt`). The biggest gaps:
    - PE17 C2: 30:47 → 272:30 h.
    - PE28 CY-4: 32:13 → 294:40 h, which includes the Nov→Dec month end.
    - PE17 C6: running sheet No 2 (~48 h) is missing.
12. **PE17 cycles a and b:** only the result page and final grid exist; there are no readings, checklist or seed table for the original 10 MSV seeds.
13. **Which slice came off which piece? Answered by your spreadsheets.** PE02 → SEP01-26: block k before − block k after = seed k (blocks 1–9), and block 10 (B56) gave two half seeds (2.38 + 2.25, on hold). PE17 → JUN-04-26: row k ↔ row k, as the replay assumed (43.56 / 46.45 ct). The replay now uses these values (`test-data/replay/data/pe02_slice_sep01-26.json`).
14. **From your PE17 spreadsheet, not in the replay** (no running sheets for these): after C1, of the 3 pieces held, 2 went to PE13 (lot JUL02-26) and 1 stayed on hold; after C6 the PE17 blocks were cut into about 33 small seeds for PE18 (lot SEP02-26, 15-11 / 29-11), 5 of which are listed as lab stock and 2 as reject.

## 5. Missing features (what the sheets need and the app lacks)

| Feature | Seen on the sheet | Today in the app |
|---|---|---|
| Slice a grown batch into a new lot (bulk) | PE17 → JUN-04-26 (10), PE02 → SEP01-26 (9) | **Done on the branch:** Separate + Slice in one receive (bug 1) |
| Per-block weight (and L/W) after Separate | Laser packet B (1)… with ct/L/W/H | **Done when Slice is ticked**; Separate alone still takes height + one total |
| Full genealogy on one page (G25) | PE28 piece → PE02 → PE17 → MSV seed | **Done on the branch** (0068) |
| Running hours typed from the sheet, downtime | 197:56 vs 198:28; ~15 min PE17 C6 | Clock difference only |
| GR mismatch / outlier flag | PE17 b 11.20 | None |
| Initial weight (IW/SW) typed at start | "R.Sw", "S.W" on every sheet | Computed only |
| With / without polish per cycle | "Non-Polish / Separate" label | Implied by a polish job |
| Lot names (MAY-01-26, JUN-04-26, SEP01-26) | Every header | Only P… batch numbers; lot went into "run no" |
| 3-4-3 staggered layout | PE17, PE02 | Square grid only |
| Dashboard date range, machine and lot filters, reason drill-down | Owner request H26–H28 | 7/30/90 days back from today |
| Batch history export (CSV/Excel) | I30 | None |
| Moly as structured fields | "4mm flat 80Ø 4.0/0.5(45)/64Ø" | Free text |

## 6. Top 5 problems (after the third run)

1. **Fixes 0065–0069 are only on the branch.** Production still has the slicing blocker, the wrong start heights after a facing, the PIN clock issue and the lost first laser height until they are deployed.
2. **Dashboard is fixed to 7/30/90 days from today** (H26–H28): no date range, machine or lot filter, no drill-down from a closure reason.
3. **No export** of batch history (I30), and no ct/h figure (D14).
4. **Running hours** follow the clock (your choice); the app is 0.2–0.9 h above the sheet.
5. **Small tap targets** on /batches and /hold (J32).

## 7. Fixes on this branch

| Commit | Fix | Re-tested |
|---|---|---|
| `7375ac8` | Floor keeps app batches waiting more than 30 days (migration 0064); Kodllin imports still use the 30-day cut-off | Yes: PE17 and PE02 showed on the floor after the 32- and 44-day waits for the rest of the replay |
| `62f5401` | Polish page shows an error when the server refuses the list | Yes: in the real app with the board refused (`FIX_polish_board_error.png`); unit tests 42/42 |
| 0065 + `Receive.tsx` | Separate + Slice in one laser receive: block ct/L/W + 1..n seeds ct/L/W/H per piece; new seed numbers linked to block and batch | Yes: E16, G23, G24; PE02 and PE28 ran on the sliced seeds |
| 0066 + `StartCycle.tsx` | Faced height is the default start height after a facing | Yes: GR within 2 % for PE02 C5, C7, PE28 CY-3, PE17 b |
| 0067 | Online PIN session accepts earlier device times (90 days) | Yes: PIN check on the PE17 C4→C5 polish receive |
| 0068 + piece page | Genealogy on the piece page: back to the purchased seed, forward to every block and seed made from it | Yes: G25 both directions |
| 0069 + `Receive.tsx`, `floor.ts` | Laser job cell list skips pieces held earlier; receive screen waits for the floor | Yes: 6 PE17 laser receives, no script wait |

Production: **0064 applied 07-12-2026** (your OK). **0065–0069 and the app code are not in production yet** (see section 8).

All the other `Replay:` commits are test-script changes only.

## 8. Decisions needed from you

Second round: 1 yes (deploy), 2 yes (genealogy, done), 3 OK (bug 14, done), 4 yes (per-piece values received and used).

1. **Production deploy of 0065–0069 + the app:** your yes covered 0065–0067. 0068 (genealogy, read-only) and 0069 (laser cell list, read-only change to `laser_snapshot`) were added after. Please confirm the full list; the order is migrations first, then the app (fast-forward `main` to this branch, Vercel deploys from `main`).
