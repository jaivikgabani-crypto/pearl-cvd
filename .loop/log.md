# Loop log (one line per run)
Format: `- YYYY-MM-DD HH:MM | <job> | <result> | <PR or none>`

- 2026-12-09 17:27 | setup | loop system installed on setup/auto-loop | pending PR
- 2026-12-09 17:40 | nightly-fix (dry-run) | real Sentry: not configured (exit 2, clean stop); synthetic issue PEARL-CVD-1 → frames → codemap → ReadingForm.tsx:39 → spec hourly-reading; no edits, state unchanged | none
- 2026-12-10 staging-seed: PE01 Running on staging; reading specs now run (7 pass/1 skip); contrast + e2e race fixes on PR #10; seed script PR #13
- 2026-12-10 deps: Next 16, TS 6, @types/node 22, eslint 10, vitest 5, minor/patch, actions merged (#15-#18, #24, #25); perf #23 waits on prod migration 0100
- 2026-12-10 security: npm audit 4 moderate (@lhci/cli) -> 0; advisors: 19 anon-callable definer functions all guarded (NOT_ALLOWED / site filter); no Vercel previews for loop/dependabot branches
- 2026-12-10 a11y: white-on-colour contrast fixed in 9 files (final grid, scanner, start-cycle grid, amber buttons)
- 2026-12-10 a11y: Lighthouse a11y 0.98 -> 1.0 (sync button name includes its text; picker + device-off screens get a main landmark); Sentry since 12-09: 2 tap-diagnostic warnings only, no code bugs
- 2026-12-10 prod logs: floor_snapshot p50 4.9 s (dashboard 5.9 s), 16 statement timeouts/day; cause batch_now_heights piece_events lookup without a piece_id-first index; 0101 index: 4,544 -> 177 ms on a prod copy, same output
- 2026-12-10 perf: 0102 floor_batch_json/batch_route/batch_now_heights sql->plpgsql (plans kept; 119 batches 710 -> 251 ms, same output for all 437); owner_insights/utility_snapshot/whoami fast in DB (30-80 ms): their 0.7-1 s is cold connections (PostgREST db_pool_max_idletime 30 s)
- 2026-12-11 perf: slowness is CPU contention, not cold connections: real-device calls alone vs in bursts of 5+ (owner_insights 75 ms -> 1,078 ms, floor_snapshot 583 -> 1,495); IAD 'node' script calls had skewed per-call stats; 0104 dashboard counts waiting batches instead of running floor_snapshot (338 -> 50 ms, same output)
- 2026-12-11 bugfix: test-pass fixes (#29): laser receive of pieces with no issued weight, Pick all keeps process + no seed weights, end-cycle blanks before heights, sent entries not counted as waiting, warn on hourly reading <15 min after last. Speed: sign-in/machine page slow only from the US test box (prod sign-in ~1 s, machine page 140 ms from cache); no change.
- 2026-12-11 bugfix: weight/height tracking walk (chocolate route, laser, polish): 0108 batch_weight_now (cycle weight in after laser), grown pieces drop stale weights, polished/final heights on pieces, laser separate start heights, result sheet weights. Prod migration awaits owner OK.
- 2026-12-11 bugfix: moly purchase asks for the type, polish list says min ago under 1 h, laser receive inputs named per piece, single moly warns (owner: warn, don't block).
2026-12-11 growth/weights: 0109 matched-set growth, required piece weights, held-piece weight-in, Kodllin rate flag; staging walked; e2e 7/1skip
2026-12-11 0110 batch piece sizes required at load; staging walked; e2e 7/1skip
2026-12-12 Save & next goes to next running machine by number (ReadingForm)
2026-12-12 Next/Done bar above iPhone number keypad (NextKeyBar)
2026-12-12 keypad ✓ moves to next box (NextKeyBar, bar removed)
2026-12-12 iPhone number boxes get keyboard with Next key (useNumKeys); ✓-trick removed
2026-12-12 dark mode contrast fixes + e2e dark-mode spec (sweep 49 → 0 items <3:1)
2026-12-12 light+dark contrast: faint greys → slate-500, live results labels; e2e checks both themes; CLAUDE.md rule
2026-12-12 ghost navigation: stuck-screen watch reopened a screen after a quick Back; now ends on any address change/popstate; e2e @nav
2026-12-12 removed the 3 s auto-open timer on link taps (owner); stale-version fresh load kept
2026-12-13 Cloudflare Workers test setup on test/real-batch-replay (OpenNext 1.20.19, worker 2.88/3 MiB gzip; screens, photos, device admin, version pass locally)
2026-12-13 R2 photo config + Neon copy script/workflow (local test: 74 tables, rows match); waiting on owner's Neon/Cloudflare/R2 accounts
2026-12-13 Neon trial copy OK: 90 tables, 168,954 rows match; Data API on with Supabase login
- 2026-12-13 cloudflare: builds wired via API (main + preview trigger, Neon var on preview), preview build OK; R2 pending owner subscription
- 2026-12-13 photos: preview keeps a small JPEG as-is when re-encoding is bigger (src/lib/photos.ts); R2 test upload OK
- 2026-12-13 R2: db-backup.yml + copy script on main (owner OK, 787f239); run 49109428057: 158/158 old photos copied, first backup 23.9 MB/117 tables
- 2026-12-13 Neon: owner on Launch plan; compute always-on (suspend off), 0.25–1 CU; spending alert $25/month (emails at 80%/100%).
- 2026-12-13 Kodllin photos: 12,901 copied to R2 (14.8 GB, 0 missing); 15,109 links added on Neon practice (neon-copy run 49125213946, skip_copy). 12 links skipped (records not in app).
- 2026-12-13 Switch prep: pause step (scripts/switch_pause.sql, neon-copy input pause_supabase) tested locally; pearllgd.com added to Cloudflare (zone 1ca94806…, pending, NS igor/simone.ns.cloudflare.com), records copied DNS-only to Vercel (A 216.198.79.1, www CNAME vercel-dns-017).
2026-12-14 kodllin import: chunks capped at ~1 MB and split in half on 413 (nightly 13-12 stopped at 413 on raw machine records)
2026-12-14 kodllin top-up to Neon prepared on branch (GitHub Action kodllin-topup.yml, db_apply DATABASE_URL route, topup.sh refuses without DATABASE_URL); not merged, waiting for owner
- 2026-12-14 backup: daily DB backup now dumps Neon (live data) + Supabase auth (logins) separately; pg 18 tools
2026-12-14 owner machine page redesign (OwnerMachine) on loop/feature-owner-machine-2026-12-14; lint/tsc clean, screenshots light+dark
2026-12-14 owner run insight (CVD analysis: verdict, load, growth estimate, piece health from remarks, process vs usual, events, logging, machine record) on loop/feature-run-insight-2026-12-14
2026-12-14 reading form Pieces check (dots/inclusion/cloud/crack/poly/moved/over heat/dull + plasma/arc/trip/chiller/gas) + run page events; branch loop/feature-run-insight-2026-12-14
2026-12-14 defect report page + reading observation/plan (migration 0113 local only, not on Neon); branch loop/feature-run-insight-2026-12-14
- 2026-12-14 reading form: several photos per reading (PhotoInput many)
2026-12-14 live (Neon): floor sheet 14-12 → start times + sheet reading on PE05/07/16/17/19/20/23/27/28; PE08 cleaning; PE21 down (MT/0001).
2026-12-14 live (Neon): 09-12 placeholder cycles moved to sheet batches PE03→P1092, PE06→P1081, PE25→P1083 (CH_1063/CH_1065 at_laser→in_machine, no laser job); PE22 started P1008; P1061 ident NOV01-26; PE13 placeholder cycle removed, down (MT/0002).
2026-12-14 live (Neon, TEST data until switchover): PE18 cycle ended → cleaning; test batches SHEET-PExx-n loaded+started on PE02/10/11/14/24/26 from floor sheet 14-12.
2026-12-14 live (Neon, TEST): PE03/06/09/16/17/22/25 pcs, ct, start heights set to sheet; PE22 cells 18-42 released; PE09 start 149 h (cycle 1 end moved back).
2026-12-14 live (Neon, TEST): full sheet-vs-app check; fixed PE19 ct, PE28 start height, Main Run recipe on running batches without one. Only PE04 differs (cleaning, sheet blank).
2026-12-14 live (Neon, TEST): laser/polish sheet 14-12 — cancelled LJ/0015,16,18,20,21,23,24 + PJ/0004,05; laser LJ/0025-30 to Nihar; P1082/P1084/P1015/P1087 separated at laser then PJ/0007-10 to Satyaban; handovers confirmed. Missing: PE20 MAY0?-26 (no batch).
2026-12-14 live (Neon, TEST): LJ/0028 PE02 AUG01-26 cancelled (returned); laser LJ/0033 PE03 JAN01-26, LJ/0034 PE26 DEC01-26 (from laser box); P1035 ident PE12→PE13 (sheet PE13/PE12/NOV01-26).
- 2026-12-14 live(Neon): per-machine recheck vs floor sheet; run names PE09/16/17 → NOV01-26, PE22 → PE26/PE08/PE30/SEP01-26; start-up readings on PE02/10/16/25
- 2026-12-14 live(Neon): laser LJ/0035 PE02 AUG01-26 (CH_1071, 35, out of Laser box (lab)) + new old-stock batch P1110 PE20 MAY-26 (CH_1088, 24 pcs, no weight) → LJ/0036, both to Nihar
- 2026-12-14 live(Neon): sheet re-read (rows were one line off): PE02 run→PE01, PE14 run→PE13, maintenance MT/0002 PE13→PE12; all running start times = sheet hours at upload 08:01 UTC
- 2026-12-14 feature: edit start time of running cycle (0114, staging + live Neon applied on owner OK, tested)
- 2026-12-14 defect report opens inside the reading form, saved with the reading (one PIN); standalone page stays for machine screen
- 2026-12-14 nightly-fix: 3 Sentry issues; fixed PEARL-CVD-3 + Print part of -4 (print dialog flagged as dead tap); PEARL-CVD-2 not emitted by current code (resolve in Sentry); e2e not run (E2E env missing); PR loop/bugfix-2026-12-14
- 2026-12-15 bugfix (owner ask): e2e offline-sync/hourly-reading/sign-off red on main: helper tapped Save before the 3 test photos were added; now waits for '3 of 3'; PR loop/bugfix-2026-12-15
- 2026-12-15 live Neon: C1073 (P1091 PE04 MAY01-26) recorded as its 8 pieces B22407-B22414; B22407 issued to Paresh Laser for Slice as LJ/0037 (owner request)
- 2026-12-15 live Neon: LJ/0037 B22407 set to the measured 24.73 ct / 4.71 mm (owner)
- 2026-12-15 live Neon: P1091 (PE04 MAY01-26) pieces B22408-B22413 given the owner's weights/heights (rows 1-6); B22414 still unmeasured
- 2026-12-15 Packets (0119, applied by hand on Neon: the migrate workflow's npm i pg step crashes) + PKT-1 made with B22408-B22413 (owner)
- 2026-12-15 0120 packet kept in a box (by hand on Neon); PKT-1 kept in BOX-1 Hold for laser (owner)
- 2026-12-15 packet at laser separate + packet/block labels (0121, 0122) live 59a74eb
- 2026-12-15 nightly-fix: 2 seen (PEARL-CVD-4, -9); fixed PEARL-CVD-4 (📷 taps reported as dead taps); PEARL-CVD-9 already fixed on main (packet purpose, live dccd2a5); e2e not run (no E2E env)
- 2026-12-16 docs: Workers Builds branch check is not a gate; PR #86 shipped (3e92be3)
- 2026-12-16 redesign phase 1: offline sign-in trap, sync retry, tab titles, photo viewer, batch picker (no page jump, Type/Scan, next cell, size search), tabs pill, /scan nav, Today not-synced state
2026-12-16 redesign phase 2: names on pickers/jobs/lineage, 0123 on staging only (live waits for owner OK)
2026-12-16 make-a-batch: corner-fit grid on top moly, picker mini-grid + filter bar, no autofocus, scroll kept
2026-12-16 chocolate separated card + packet links, 0124 backfill (CH_1073, staging only), holder Ø = top moly, live deposition line
2026-12-16 lock piece L/W/H/ct: 0125 (staging only), read-only in Make a batch, Start cycle, Final details, Hold
2026-12-16 save reliability: 0126 counters + collision-safe next_number (staging only), real online confirmation, /sync Retry, no photo head-of-line block, PIN renews an ending sign-in
2026-12-16 online-only saves + eager photo upload + form drafts, 0127 batch layout photo (staging only); staging e2e 10/10 + zz walk light/dark
2026-12-16 UI: /result empty state for 0-cycle layouts, Hold box only when held, hero + row photo thumbnails (no migration); staging walk light/dark, e2e 10/10
2026-12-16 photo-first: capture crop, top photo strip, List|Photos toggle + 📷 peek, 0128 piece_thumbs (staging only)
2026-12-16 weekly-security: Neon prod a/c/d clean, b=3 internal deny-all tables; 0 Dependabot/CodeQL; 0129 search_path on 10 invoker plpgsql fns (needs Neon migration, owner applies); 15 SQL fns left (inlining); advisors.sh argv too long; CF worker get shows no vars; PR #95
- 2026-12-17 live Neon: status sheet 17-12 — 16 start times corrected (cycle.start_time; PE09/PE20 placeholder cycle ends moved back), PE02/12/14/15/29/30 put in maintenance (owner)
- 2026-12-16 nightly-fix: 3 seen (PEARL-CVD-4, -E, -D); fixed -D/-E (outside POSTs to '/' reported as server errors); -4 events predate the 📷 fix 3e92be3 (resolve in Sentry); e2e not run (no E2E env)
- 2026-12-17 ship: PR #94 (foreignPost server-error filter) shipped to main on owner OK
- 2026-12-19 PR1 UI hotfixes (branch loop/ui-hotfixes-2026-12-19): 13 items, no migration; tsc/lint(0 errors)/vitest 145 ok, build ok; light+dark 390px+desktop screenshots local; @dark-mode spec needs staging creds (not run), same contrast script run locally
- 2026-12-19 PR #96: square Photos cards + No photo box, /stock photos only while searching, specs first on stock rows, owner no + Purchase, photo viewer fits photo; roles re-checked
- 2026-12-19 PR2 cycle SOP (0130 stages/leak tests/segments/heat/admin overrides, floor_snapshot Final + latest_defect): tsc/lint(0 errors)/vitest 154 ok, build ok; 0130 tested on Neon branch pr2-0130-test (not prod); @dark-mode not run (needs staging creds)
- 2026-12-19 PR #97: SOP split into 3 stages + batch-sign by operator (actMany, signed_by in 0130); tsc/lint 0 errors/vitest 154/build ok
- 2026-12-19 PR #97: shutdown form (reason+remark compulsory, live-time confirm), Final batch pill, avatar initials, tile defect fallback; tsc/lint 0 errors/vitest 154/build ok
- 2026-12-19 PR #3 (0131): lean laser output + facing heights, rosters, polish pre-polish H/Dia #, acid boiling, station locks, faced-only polish, trial runs, Pearl Exim codes + search, owner efficiency; tsc/lint 0 errors/vitest 158/build ok
2026-12-19 PR #98 follow-up: same-batch continuation, seed badges on /stock + /batch, Final→Owner totals; tsc/lint(0 err)/vitest 158/build ok
2026-12-19 PR #4 handovers+vault+zones+scan (0132), tested on Neon branch pr4-test-0132
2026-12-20 phase6 PR #101: command center + role desks, no migration; typecheck/lint/test/build ok
2026-12-20 PR #101 follow-up: cleaning batch-sign, SOP duplicates hidden, own-jobs name match
2026-12-20 PR #101 follow-up: no WhatsApp copy; /machines 5-line board for all roles
2026-12-20 pre-launch polish batch (14 items, migration 0134): run feed, resume/back-date shutdown, packet codes+splits+labels, station lock, result photos
- 2026-12-20 stock: BOX-1 Phase 2 rehearsal (66 lots, 1697 pcs, 12877.205 ct match), migration 0135 box_manifest + bulk QR labels; live untouched pending owner OK
- 2026-12-20 stock: Phase 2 LIVE (owner OK): 0135+0136, BOX-1 66 lots + BOX-2/LASER 13 lots (79 / 2085 pcs / 15649.325 ct); test LJ/0025,0029,0039,0040,0041 cancelled; CH_1070 untouched
2026-12-20 box page totals include packets (CH + PK); Data API schema cache refreshed for box_manifest_list
2026-12-20 feature: Excel templates (Purchase seeds/blocks, Laser PKT receive) + Upload Excel; Bulk Import Images on /purchase and /batch; no DB change
2026-12-20 bugfix: Save purchase "invalid input syntax for type uuid" — blank ids sent as null, site falls back to the phone site, empty seed band re-picked from height (src/lib/purchase.ts)
2026-12-20 bugfix+feature: Make a batch exact search (S20243 / PUR/… / PS…) ignores the size filter, seeds tagged 10/10 count as 10×10; "Make a batch from these N pieces →" on Purchase saved + /stock purchases; no DB change
2026-12-20 pre-launch 12 fixes (A–D) on claude/great-ritchie-anox4y; migration 0137 (leak timed mode) not applied yet
2026-12-20 purchase de-clutter (item 13): import bar on top, defaults, summary, compact scroll table, photo badge, sticky Save; no DB change
- 2026-12-20 · PR #107 msg 3: 0138 stock_zones CH pcs + older chocolates, /machines pills wrap, 0139 station_efficiency cards + OwnerEfficiency redesign, active jobs first on /laser + /polish, OUTSIDE badge/filter.
2026-12-21 bugfix: /batches crash (PEARL-CVD-F/H, cells null on grown-chocolate batch P1110) + error detail on global-error + stale-chunk reload; staging repro before/after, e2e 10/10
2026-12-21 nightly-fix: 3 Sentry issues seen, 3 fixed (PEARL-CVD-4 theme tap = dead tap, PEARL-CVD-H continuation null cells, PEARL-CVD-G turbopack stale chunk reload); e2e not run (E2E env missing); branch loop/bugfix-2026-12-21
- 2026-12-21 · pre-launch 11 items (photo viewer, useKept, 0140 stock zones, SOP no timers + signers, 0141 resume <40h, cell numbering, 0142 laser plan + packet label, H:MM + PE10 start, start label, A4 daily sheet); migrations not applied.
- 21/12/26 audit: 105 stale-growing dry run listed, no update (P1084/PE23 MAY02-26 is between cycles); PE23 lookup done
- 21/12/26 Continue same batch: heights paste/upload + BulkImages; 105 batches left as is (owner)
- 21/12/26 /machines/print + its button: admin by role or owner (not desk), shared Lab device fix
- 21/12/26 PR #113: admin-by-role gates, daily sheet run/cycle cols + More link, continue picker + links, Urgent/Watch tiles, tile run pill, Separate heights paste; 0130_packet_goes_to_laser only on unmerged claude/live-log branch
- 21/12/26 PR #113: 0130_packet file + db_apply twin; polish Initial H admin-only; polish_return avg height + weight (0143)
- 21/12/26 nextCycleNo helper (P1084 → cycle 6), run name locked for cycle > 1, polish return = polish PIN only (Lab accepts the Back-from-polish card)
- 21/12/26 0144: PJ/0008 (P1084) after_cycle 1→5, polish heights match by issued_at too, start numbers greatest(max, count)+1; applied by hand on Neon
- 2026-12-21 /labels/start?code=all: start labels of every running machine at once; Machines page '🏷 Start labels' button.
- 2026-12-21 P1084 (PE23 MAY02-26) cycle 6 weight_entering set to 135.110 ct (owner). DB only.
- 2026-12-21 0145 (applied by hand + _migrations): floor_snapshot weight_entering = stored start weight first (P1084 C6 label showed 168.74, now 135.11).
- 2026-12-21 0146 (applied by hand + _migrations): run counter max+1, duplicate machine+run guard, Start cycle molies/holder/signer; label Moly wraps; condition check photo; picker search/scan/groups.
- 2026-12-21 0147 (applied by hand + _migrations): HOTFIX 0146 floor_cycle_start "pe.role <> 'owner'" (app_role has no owner) crashed every cycle.start; prep leak_tests batch_id; Start cycle keeps the prepped batch.
- 2026-12-21 PR(8 items): 0148 shift roster + laser operators + signed_by; Issue chips/sticky bar; optimistic checklist; photo fallback; shutdown photo required; Sentry: K audio resume unhandled, J old-release render crash
- 2026-12-21 PR(8 floor items, no migration): shift-filtered picker; iOS PWA boot timeouts + SW v28/rsc-v2; nav pill truncation; station desk + STATION_ROUTES; polish Issue fold; Incoming kinds; machineStatus(); growth preview matched set.
- 2026-12-21 PR(floor relay, no migration): prep rail + one-task cards + cleaning signer; batch picker 2-line sheet; prep relay/stall on board + Lab Today; Shift activity; machine page instant shell + parallel SWR useRunData.
- 2026-12-22 PR #118 round 2 (no migration): minimal 2-col tiles; Today relay cards; End cycle rail; one Work block; dl a11y fix; thumbnails lazy + 4 slots + cut-file retry, originals on open, previews 960/0.72.
- 2026-12-22 PR D (12 items, 0149 NOT applied to live): Admin Edit result; Final needs Admin PIN; Ended as; blank daily sheet; batch QR; defect pill; shared laser board; site staff pickers; stock.boxes + deny-by-default saves; Use % clip.
- 2026-12-22 PR E (0150 NOT applied to live): laser machines many-per-lot set by the laser; one Receive path per piece; Waiting to accept group; credit to who accepted; owner read-only on a job link.
- 2026-12-22 CI: floor.test.ts layout test gets 20 s (5 s default was just too short on the GitHub runner; main red since PR #120).
- 2026-12-22 speed steps 1-3 (nothing live): data Worker near Singapore + streaming (one-time Cloudflare deploy command change), tabs drawn from memory, saved page first in sw.js (v29).
- 2026-12-22 fix: cf_release.sh deployed the data Worker over the app for ~15 s (Workers Builds forces the Worker name by env); now unset for the data Worker, with a test.
- 2026-12-23 speed step 4 (0151 NOT applied to live): heights once per batch (same answer on 503 live + 2000 random batches), Today's queue / results / insights and the first Boxes + Dashboard visit from the phone's copy. No phone timings from the 22-12 build yet.
- 2026-12-23 speed step 5 (0152 NOT applied to live): from the owner's two screen recordings: machine pages and their photo read ahead in one call, /piece drawn from the tapped row; test with 1 s server delay: machine 4.2 s -> 0.1 s, piece 2.1 s -> 0.03 s.
- 2026-12-23 speed step 6 (whole app): 14 more screens draw from the last answer (batch, stock, final, overrides, economics, transfers, hold, cylinders, maintenance, utilities, purchase, efficiency, registers, histories); test with 1 s server delay: second opening 1-2 s -> under 0.1 s, first Stock 2.2 -> 0.06 s, first batch 2.2 -> 0.11 s.
- 2026-12-23 holder layout (0153, 0154 NOT applied to live): exact rows and drag in Make a batch, numbers left to right / top to bottom, holder map with defects on /machine, Correct layout and Not there with PIN.
- 2026-12-23 cover photos (0155 NOT applied to live): Make Result has Growth side / Seed side / Sheet slots; batch covers = plotting while growing, growth side after a cycle; all photos also on the result sheet.
- 2026-12-23 focus area (keyboard): simulated 390 px / 300 px keyboard, 292 box checks on 30+ screens light + dark: 0 hidden boxes (before: 30 of 96 failed). NOT tested on a real iPhone / Android yet.
- 2026-12-23 hotfix (no migration): "a is not iterable" = old saved screen file mixed into the new build (proven with two real builds); sw.js + global-error fixed; past run shows its own batch/recipe/photo; heights grid by cell no; Start labels off /machines. NOT run: Playwright e2e (staging), real phone.
- 2026-12-23 Final Blocks (0156 NOT applied to live): owner-only master packets, 62 × 28.9 mm label, quick label. SQL 13/13 on a local Postgres 16; browser 390 px light + dark, print = one label page. NOT tested: a real Brother QL-820NWB, Playwright e2e (staging).
- 2026-12-23 Laser → Polish / Lab Office (0157 NOT applied to live, 0158 held): only the laser enters its work and sends it (group photo, ct, height before → after). SQL 34/34 new checks on a local Postgres 16; unit + build green; real screens against that database at 390 px light + dark (send, turned back, corrected, accepted). NOT run: Playwright e2e (staging secrets), real phone.
- 2026-12-23 Pearl Exim codes everywhere (0158 NOT applied to live; rebased on 0157, its laser screens included; CI guard `tests/peCodeGuard.test.ts`): PeCode on every screen and label, new codes scan + search, last cycle no. fixed. SQL 12/12 on a local Postgres 16; browser 390 px light + dark; 62 × 28.9 mm labels = one page each (print + iPhone PDF). NOT tested: a real Brother QL-820NWB or iPhone.
- 2026-12-23 Polish → Lab Office + role locks (0159 NOT applied to live): only polish enters its work and sends it (Initial H, Dia #, height after, total ct, group photo); laser machines laser-only. job + hand-over headings say what is inside (LotTitle), PJ/LJ small; SQL 20/20 new checks on a local Postgres 16; unit + build green; real screens against that database at 390 px light + dark (send, turned back, corrected, accepted, admin entry). NOT run: Playwright e2e (staging secrets), real phone; `test-data/replay` polish helper still drives the old form.
- 2026-12-23 PR 2a scan everywhere (no migration): one label reader for Laser / Polish issue, Transfer, Incoming and /scan; From → To · For on every move; full facts on cards; holder drawn to scale with overhang marked; new slips carry year + cycle. Unit + build green; screens on a stubbed server at 390 px and desktop, light + dark. Not run: staging e2e (no test device set). PR 2b / 0160 waits for the merge.
- 2026-12-24 Block cropper + photo per piece on /batch (0161 NOT applied to live): one photo → one straight picture per block, reviewed, saved in one go; Make, Continue and Start offer it, /batch re-runs it. SQL 10/10 and every flow on a local Postgres 16 + PostgREST, 390 px + desktop, light + dark; not tried on a real iPhone
- 2026-12-24 Lot cards (no migration): one card per chocolate / packet / blocks on Laser, Polish, desks, Incoming and stock zones; Laser Issue bar above the bottom nav. Unit + build green; stubbed server at 390 px and desktop, light + dark: no cut text, contrast ≥ 3:1. Not run: staging e2e (no password / PIN here), real phone.
- 2026-12-24 PR 2b always-editable starting weight (0160 NOT applied to live): typed ct on Make a batch + Start cycle, kept by the server to the end of the cycle, > 5 % only warns. SQL 15/15 new checks on a local Postgres 16, other SQL suites same as before 0160 (10 already fail on main there); unit + build green; real screens against that database at 390 px and desktop, light + dark. Not run: staging e2e (no test device set).
- 2026-12-24 Rows from the plotting photo + Hold only on separate pieces + starting weight in Edit result + cropper in app colours (0162 NOT applied to live): SQL 18/18 new checks, other SQL suites same as before (10 already fail on main there); unit 520; real app on a local Postgres copy at 390 px + desktop, light + dark: all saves checked in the DB, no contrast or overflow failures. Not run: staging e2e.
- 2026-12-24 REJECT / OK printed on packet + piece labels (packetTag, from the packet name); seeds can be kept in a packet (0163 seeds.box_id, box_board.seeds); S3414, S3415 in PKT-21 (scripts/oneoff/2026-12-24_seeds_in_pkt21.sql)
- 2026-12-24 held pieces are OK or REJECT (0164 applied live; chosen at cycle start / continue / laser / polish, set on the Hold page, printed on labels); the 25 already held left undecided for the owner
- 2026-12-24 (night run, phase 1) 0165 NOT applied to live: a cycle needs a real moly, molies only marked in use can be picked, holder-circle rule gone, On hold in Stock and on the piece page, plotting photo opens large beside the rows; SQL 11 new checks, unit 527, bundle 2485 KiB gzip
- 2026-12-24 (night run, phase 2) /batches as separate cards with even buttons and a state bar that fits 390 px; one shared icon file, an icon on every tile of Today, the desks and More; UI only
- 2026-12-24 (night run, phase 3) time lock on Start, Resume and Shut down (the ticked minute is saved, good for 9 min, shown above the keypad), running-hours receipt with every stop, Resume and Accidental stop now on the normal machine page; UI only
- 2026-12-24 (night run, phase 4) Run Feed redesigned: tappable story bar, filter chips, shift by shift on one rail with summary pills, steady readings folded, old → new parameter rows (amber outside the usual), defect chips, plan and recipe cards; UI only
- 2026-12-24 (night run, phase 5) 0166: hold / put back / add / swap moved from Start cycle to the batch page (`batch.pieces`); Make a batch opens on machine + holder, then polish returns by packet, stock filters with colour, coming soon, and a guide that stays in view; machine optional
- 2026-12-24 (night run, phase 6) 0167: one-tap plans that stay on until done, ticked observations (Okay, Grit, Inclusion …), shift handover on the board, tap sheet, reading form and machine page with "Got it" (no PIN) and who has seen it
- 2026-12-24 (night run, phase 7) 0168: maintenance workbench: down machines with live downtime, blocker and ready time, work log with photos, where every fitted part came from (also from a running machine), daily A4 report
- 2026-12-24 (night run, phase 8) 0169: repair challans with parts of several machines and the shelf, number from 147, parts back one by one (machine / spare / out of use) with cost, days out and overdue, one-page A4 delivery challan
- 2026-12-24 (night run, phase 9) 0170: whole history of a run on batch and piece pages (Kodllin, paper sheet, this app) with true cycle numbers, hours, height and weight; "Link earlier cycles" picker on a batch and in Make a batch; the next cycle number runs on
- 2026-12-24 (night run, phase 10) 0171: migration workbench in Admin → Import (needs backlog / linked / archived, counter of batches that began before this app, one-tap best match, machine and date filters) and earlier cycles typed in from the paper sheet with one PIN
- 2026-12-24 (night run, phase 11) 0172: stock strip and one-tap lists, bulk bar, moly register by Ø with cycles and give-back, Admin corrections (pieces, molies, batch name, molies of a batch, cycle numbers, mistaken start, mistaken batch) with PIN + reason, before/after digest for the owner
- 2026-12-24 (night run, phase 12) 0173: scan first on Laser and Polish, ct and height loss with a warning, some pieces back from polish, second passes with a reason and every pass kept, what next after the Lab accepts, acid step shown on the batch, ghanti of a job, waiting times and load of L01–L14 and G01–G07
- 2026-12-25 (night run, final check): polish board re-read after a polish save (new ghanti shows at once), Hold / Add / Swap stay open while acid boiling is due; 622 unit, SQL = main + 9 new suites, 72 click steps, 2568.89 KiB; PR opened.
- 2026-12-25 (PR 144) 0174: older batches matched by their pieces with a look before linking, Fill cycle X from sheet one by one, workbench with four lists and archive; Make a batch with one piece list, height match, scan and one Save; usual growth as a median, mm grown, challan list on phones, molies free of all
- 2026-12-25 (domains) app.pearllgd.com added next to pearllgd.com and www (wrangler routes, data Worker route), noindex + robots Disallow; 657 unit, build and deploy dry run OK.
- 2026-12-25 (cutover) pearllgd.com + www moved to the public site (pearllgd-web); this app is only on app.pearllgd.com.
- 2026-12-25 (PR 145) Boxes & UI polish, no SQL: real box totals, lots by machine, packets in columns, working vs waiting lots, half-done prep on Machines; 684 unit, 56 screens.
- 2026-12-25 (PR 146) 0175 + 0176: fixes of the 12-process audit (layout without Ø, moly check at Start, USB scanner text, packets to laser / polish, live weights, seed start, SR height, Edit job details); both applied to Neon.
- 2026-12-25 (PR 147) 0177: "To put in box" with one Admin PIN (never blocks the laser), seeds in and out of packets, BOX-3 and BOX-4, PACKET at polish; 723 unit, SQL = main + 19 new, 13/13 e2e on a local stack, 92 screens, 2,610 KiB; not applied to Neon.
- 2026-12-26 nightly-fix: top 3 Sentry issues need no new fix (PEARL-CVD-4 and K in open PRs #137 / #119, R fixed on main by d51e62a); fixed PEARL-CVD-C from below the top 3 (photo link asked while the Wi-Fi is down was not caught). J, P, Q, S: only releases before d51e62a. e2e NOT run (missing NEXT_PUBLIC_SUPABASE_ANON_KEY, E2E_DEVICE_PASSWORD, E2E_PIN).
- 2026-12-26 (PR 149) UI only, no SQL: 62 × 28.9 mm labels, Run Feed, Result height, Laser / Polish / At-laser cards, Maintenance print + buttons, More in groups, Stock by packet; screens with made-up data in light + dark, phone + desktop; staging e2e NOT run (no keys here).
- 2026-12-27 (PR 152, draft) Laser and Polish flow, migration 0179 (tested on a local database only, NOT applied): approval before polish, parts of a packet (-A/-B), drafts on the server, µm tables, packet card, paged history, Final to laser; staging e2e NOT run (no keys here).
- 2026-12-27 (PR 153, draft) Vault boxes by role, `/packet`, calm stock colours, `PE20/PE22` names, barcode gun, black vector QR; migration 0180 `vault_naming` tested on a local database only, NOT applied. Photo-first grid, backlog reconcile, picker reasons, challans and parties moved to PR 154.
27-12-2026 pr154: plot photo first, real rows on result, after-cycle strip, new numbers on green tick, backlog laser reconcile (0181, not applied to live); 9 screen tests already fail on main
- 2026-12-27 (PR 156) Keyboard-safe entry everywhere, holder map above the keyboard, one laser rules file, Issues / Receives tabs, read-only Run Feed for the floor, Share / Download on photos; migration 0183 `issue_directions` tested on a local database only, NOT applied; staging e2e NOT run (no keys here).
- 2026-12-27 (PR 157) Measurement standard app-wide, part of a packet with an exact or about rest, own ct for held pieces, own size at Final, multi-photo Share in the viewer; migration 0184 `measure_rules` tested on a local database only, NOT applied; staging e2e NOT run (no keys here).
- 2026-12-27 (PR 160) Own keyboard bar removed (96 px clear above the native keyboard, holder map pinned), full-screen photo viewer with swipe and zoom, zoom while cropping; UI only, no migration; staging e2e NOT run (no keys here).
- 2026-12-28 Leak tests in mTorr/min with auto pass/fail, proceed after fail, Admin/Owner alerts; migration 0186 tested on a local database only, NOT applied.
- 2026-12-28 Department-wise Issues/Receives, 'Only some now' picker + part labels, laser→polish join (0188), Admin shut-down time edit (0189); SQL tested on a local database only, NOT applied; staging e2e not run.
- 2026-12-28 Box scan search, Excel export, physical check, 'Result by', moly grid; no migration. Unit + mock e2e run; staging e2e not run.
- 2026-12-29 Entering ct compulsory to laser/polish + vault/stock/hardening polish (0194); SQL + unit + mock e2e on a local database only, migration NOT applied to Neon; staging e2e not run.
- 2026-12-29 One-off on Neon: DB trip recovery batch 1 (PE23 P1168 C1 + PE20 P1033 C2 go on, PE24 P1080 C7, PE05 P1015 C6, PE11 P1171 C1 live, P1059 C1 backfilled, P1155 C2-ready note); applied, all checks passed. scripts/oneoff/2026-12-29_db_trip_recovery_batch1.sql
- 2026-12-29 One-off on Neon: PE05 P1015 C6 resume corrected to 28-12 00:04; PJ/0034 + PJ/0035 closed, 31 seeds superseded by P1171 (LJ/0050 still open); applied, all checks passed. scripts/oneoff/2026-12-29_pe05_timing_and_pe11_polish_close.sql
- 2026-12-29 oneoff pe18_pe12_pe25_jun01_cutover: P1162 loaded on PE18 (C3, 63.975 ct), P1014 C1-C4 backfilled and on PE12 for C5 (31 pcs, 2 held, PE12 still needs cleaning), PE25/P00208 C2 placeholder + C3, 36 pcs for C4 (B23814-B23822 new).
- 2026-12-29 oneoff fix_pe13_p1155_pkt54_c2_weight_height: PKT-54 55.730 ct / 1.56 mm -> 55.455 ct / 1.49 mm (21 pcs, C2 ready, not started).
- 2026-12-29 One-off on Neon: PE22 P1059 C1 end 180.155 ct, PKT-35 150.520 ct / 3.179 mm -> 139.050 ct / 3.08 mm (C2 ready); PE05 C6 times and PJ/0034 + PJ/0035 were already done, only asserted. scripts/oneoff/2026-12-29_pe05_pe11_pe22_final_fixes.sql
- 2026-12-29 Migration 0199 applied to Neon by hand: floor_batch_json.weight_now takes the saved continuation weight first (P1155 55.455 and 7 more batches); PE25/P00208 machine cleared so the floor list shows it. supabase/migrations/0199_floor_weight_continuation.sql
- 2026-12-29 PR card height mm + C1 seed height on Result + MKB audit: no migration; 1000+ unit, mock screens pass; worker 2,710 KiB.
- 2026-12-30 One-off on Neon: PE22 P1059 C2 (running) = 33 pcs, B21511 held in PKT-35 (1.320 mm, not weighed alone); 139.050 ct / 3.08 mm now over the 33. scripts/oneoff/2026-12-30_pe22_p1059_hold_1pc_b21511.sql
- 2026-12-30 PR 182: migration 0201 (PLC idle power, 5-min cadence, Treatment recipe, chamber) NOT applied live; Run Feed v2 (grouped moves, PLC+operator card, detail sheets, pinned header); scrub charts, recipe badge, O2 gated; worker +5.6 KiB gzip (2,725 KiB).
- 2026-12-30 One-off on Neon: PKT-58 (B23823-B23832, 232.240 ct) in_batch -> available after polish PJ/0037; its batch PE08/P00157 was finished. scripts/oneoff/2026-12-30_unstick_pkt58_blocks.sql
- 2026-12-30 PR 183: admin observation chips (migration 0202, NOT applied live) + drag to pick on defect and watch holder maps.
2026-12-30 PR #184: polish waves (0203, not applied): per-wave record, join by batch/source packet, follow-up link, take a wave off; typed total voided when pieces change.
2026-12-30 PR #184 r2: received-of-total strip, in-card accept, partial-send note, W tags, take-off ct recomputed (0203, not applied).
2026-12-30 PR #185: two-stage hold handover + audit, /hold/custody, Vault packets + labels (0204, not applied).
- 2026-12-31 weekly-security: Neon prod a/c/d clean, b=46 deny-all tables; Dependabot off, CodeQL 403; npm audit 3 high (ws via wrangler, fixed by #112); 0205 replaces #138's unapplied 0160 (needs Neon migration, owner applies); no staging env, advisors skipped
2026-12-30 PR: Lab Stock Today (Admin only) + one status per lot (REJECT vs Hold for Laser badge); no migration.
2026-12-31 PR #186: held pieces in no packet (OK and REJECT) need packet + label before a Vault box, also when recorded in one; no migration.
2026-12-31 PR: Make a batch is one polished-first flow (majority wins = next cycle); closed batches no longer keep polished pieces in_batch; migration 0205 (not applied).
2027-01-02 PR 5B: passkey prompts, plate photo size, labels, once-only saves, Owner-only rights/shifts (0213, not applied), light contrast.
2027-01-02 PR #211: send a whole vault box to Laser / Polish; re-add of an in-run piece is a no-op; migration 0214 (not applied).
2027-01-02 One-off: PKT-56 re-weighed, 7 lots packed in BOX-5 as PKT-66 to PKT-72 (new batch P1174).
2027-01-02 One-off: PE09 JAN-01-27 (P1175) ready for C1, 51 seeds S20562-S20612, LJ/0061 + LJ/0050 closed.
2027-01-02 BOX-5 send fix: lots between cycles now go, one job per batch (0215, not applied).
2027-01-02 One-off: P1174 + PKT-72 renamed PE04 AUG-02-26 -> PE14 AUG-02-26 (names only).
2027-01-02 One-off: P1098, P1038, P1043, P1029 staged for their next cycle (weights, heights, rows); PJ/0038 received.
2027-01-02 One-off: P1016 (PE26 AUG02-26) ready for C2, 7 pcs in new PKT-74 (BOX-5), 3 held in PKT-9 (BOX-1).
