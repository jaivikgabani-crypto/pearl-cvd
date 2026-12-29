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
- 2026-12-21 cutover prep (scripts/oneoff/2026-12-21_pe17_pe19_pe20_prep.sql): P1038 back from PJ/0014 ready C2 PE17; new P1148 PE19/DEC02-26 16 C559 slices; PE20/P00304 ready C4 (PE09/JUN01-26); 0 cycles started; archive schema stock_archive_20261221
- 2026-12-21 PE20/P00304 backlog cycles 4-7 added as zero-length placeholders (paper sheet: next is Cycle 8); continuation after_cycle 3->7
- 2026-12-21 onboarded PE08/P00344 NOV01-26 (Kodllin 353): C3 PMI/1604 completed, C4 running+shut down 3.583 h (reason Check Lot Condition) awaiting Resume; 54 active + 15 held blocks B23326-B23394 (scripts/oneoff/2026-12-21_onboard_pe08_nov01_26.sql)
- 2026-12-21 PE08/P00344 C4: reverted glitchy 15:34–17:42 taps + typo 95.695 ct Result; C4 running, 1 segment 04:45–08:20 (3.583 h), 54+15 cells, 18:06 pre-leak/O2/stages linked, 2 wrong-pick P1121 stages removed (scripts/oneoff/2026-12-21_cleanup_pe08_c4_resume.sql)
- 2026-12-21 PE08/P00344 C4: resumed methane from 18:50:05 IST (start was logged on P1121 by mistake), 18:58 load/condition check linked (scripts/oneoff/2026-12-21_resume_pe08_c4.sql)
- 2026-12-21 Laser/Polish live sync: PJ/0006-0012 cancelled; LJ/0034, LJ/0047 received into polish; 6 in-house LJ to Jay with processes; new PJ/0015-0020 on Satyaban (8+7+7+52+31+26 = 131 pcs); P1033 restored; LJ/0037, LJ/0043 untouched (scripts/oneoff/2026-12-21_sync_laser_polish_live.sql)
- 2026-12-21 Lot D P1071: 31 pre-slice blocks consumed (sliced via LJ/0034); PJ/0015-0020 handover sender set to Deenanath (scripts/oneoff/2026-12-21_fix_lot_d_blocks_and_polish_sender.sql)
- 2026-12-22 P1120 PE07 DEC01-26: C1 un-finalized (is_final false, batch growing, 6 blocks in_batch) for Cycle 2 continuation; no C2 created (scripts/oneoff/2026-12-22_unfinalize_p1120_pe07_c2_ready.sql)
- 2026-12-22 PE09 NOV02-26: P1061 merged into P1100 (Kodllin 340/GBI/0332, PE09/P00331), LJ/0048 received 28 pcs 93.44 ct, PJ/0020 received, 28 heights (avg 2.3186); P1100 in Continue picker; no C2 (scripts/oneoff/2026-12-22_onboard_pe09_nov02_26_c2_ready.sql)
- 2026-12-23 PE22 DEC01-26 = P1149 (loaded, 32 YELLOW seeds, Seed Run, 38.855 ct bulk / 38.735 cells, avg H 0.9191): PJ/0018 received (20 in, 32 to stock), 12 seeds S20331–S20342 sliced from P1024 B20500–B20511 (P1024 now 16); no cycle (scripts/oneoff/2026-12-23_onboard_pe22_dec01_26_ready.sql)
- 2026-12-23 PE06 DEC01-26 (P1079, Kodllin 360 PE06/P00351): C1 added 09-12 21:44 -> 12-12 20:44 (71 h, 45.69 -> 86.70 CH_577), LJ/0049 received 34 pcs 53.100 ct, 34 cells (avg 1.0206) + 2 held; in Continue picker, no C2 (scripts/oneoff/2026-12-23_onboard_pe06_dec01_26_c2_ready.sql)
- 2026-12-23 PE05 JUL01-26 (P1015): placeholder -> C5 (22-08 03:31), real C1 added (18-07 00:50), CH_1016 available 121.370, 7 heights (avg 3.2057) on 20/80 grid; next cycle 6, no C6 (scripts/oneoff/2026-12-23_onboard_pe05_jul01_26_c6_ready.sql)
- 2026-12-23 laser/polish live sync: closed PJ/0015-17,19, LJ/0037,0043,0044,0046 + CH_527 of LJ/0051; open now PJ/0021-0025 (104 pcs, Satyaban) + LJ/0045,0050,0051,0052,0053 (102 pcs); new handovers from Deenanath (scripts/oneoff/2026-12-23_sync_laser_polish_live.sql)
- 2026-12-23 onboarded 3 ended-cycle bags into BOX-1: P1150 PE13 DEC01-26 C3 CH_1106 (36/96.605), P1056 PE07 NOV02-26 C2 CH_1107 (22+2 held/121.275, CH_1057 consumed), P1151 PE10 MAY02-26 C11 CH_1108 (7/239.45) (scripts/oneoff/2026-12-23_onboard_3_ended_cycles_box1.sql)
- 2026-12-23 P1080 PE27 JUL01-26 ready: merged Kodllin PE27/P00228 (id 232 moved, CH_355 + 37 blocks consumed, batch soft-deleted), C1->C4, CH_1062 101.775 (218.55 before), 37 heights avg 2.7454, 10/80 layout; next = 5 (scripts/oneoff/2026-12-23_onboard_p1080_pe27_jul01_26_ready.sql)
- 2026-12-23 P1080 C4->C6 per Cycle 6 Main Sheet (start 26-09-26 16:18, 115.65 ct, seed_make MSU); next = 7, prefill unchanged (scripts/oneoff/2026-12-23_fix_p1080_cycle6_to_c7_ready.sql)
- 2026-12-23 P1080 laser+polish backlog: former_nos as objects, LJ/0054 (Jayesh, Slice+Same Ht Facing, 218.55->101.775, CH_1062 separated/consumed, C6 output pieces), PJ/0026 (Satyaban, acid done), handovers accepted; In lab · polished · Cycle 7 next (scripts/oneoff/2026-12-23_p1080_laser_polish_ready_to_start.sql)
- 2026-12-23 P1152 PE12 TR01-26 ready for C1: loaded, 4 new seeds S20343-S20346 (PE23-Test Run-01-26) 2x2 on 10/80, 4.85 mm / 10.685 ct, MSU, Main Run; PE12 still prep_needed (scripts/oneoff/2026-12-23_onboard_pe12_tr01_26_ready.sql)
- 2026-12-24 P1153 PE03 DEC01-26 ready for C1: loaded, 26 cells 4-6-6-6-4 on 10/80 (B23380-B23388 released from PE08/P00344 held cells 55-63; B1339-B1353 from PE03/P00134; new mix-lot seeds S20347-S20348), 36.45 mm / 54.650 ct row sum, bulk 54.305 (scripts/oneoff/2026-12-24_onboard_pe03_dec01_26_ready.sql)
- 2026-12-24 P1152 PE12 TR01-26 C1 started (backfill from paper, 24-12 04:14 IST): cycle running, open segment, PE12 operational on Sharad's 13:09 checklist, 5 hourly readings from_sheet (scripts/oneoff/2026-12-24_start_p1152_pe12_c1_live.sql)
- 2026-12-24 maintenance sync: PE04/14/21/29/30 stale MT closed + reopened (MT/0013-0017) at 14:45, MT/0004 (PE12) + MT/0006 (PE15) closed; 8 down = 8 open MT (scripts/oneoff/2026-12-24_sync_8_machines_maintenance.sql)
- 2026-12-24 PE08/P00344 reconciled to 52 active + 17 held (B23378-B23394, 38.570 ct, verified L/W/H/Ct + held events); P1153 cells 1-9 now 9 new seeds lot PE08/NOV01-26, values unchanged (scripts/oneoff/2026-12-24_reconcile_pe08_17_held_and_p1153.sql)
- 2026-12-24 packet for the 17 held blocks of PE08/P00344 via box_create, labels at /labels?pkt=fcd75876-9c61-4129-b0e0-4962abd83b5d (scripts/oneoff/2026-12-24_packet_pe08_17_held.sql)
- 2026-12-24 new box 'Rejection box', PKT-17 (17 held blocks of PE08/P00344) put in it; blocks still on hold (scripts/oneoff/2026-12-24_pkt17_in_rejection_box.sql)
- 2026-12-24 Rejection box BOX-3: PKT-18 (28 reject blocks, 35.120 ct) + PKT-19 (PE05/P00352/B42/3-B45/3, 23.040 ct) made, blocks stay available (scripts/oneoff/2026-12-24_pack_rejection_box_pkt18_pkt19.sql)
- 2026-12-24 PE27/AUG02-26 (PE27/P00281): PKT-20 (20 reject, 66.260 ct) in BOX-3, new OK box with PKT-21 (6 OK blocks, 9.090 ct), CH_424 consumed; seeds S3414/S3415 stay in stock, seeds have no box (scripts/oneoff/2026-12-24_pack_pe27_aug02_26_pkt20_pkt21.sql)
- 2026-12-24 oneoff: scrap blocks B3853, B3854, B3857 (7.650 ct) set available and put in PKT-20, now 23 pcs 73.910 ct (scripts/oneoff/2026-12-24_add_3_scrap_to_pkt20.sql)
- 2026-12-24 oneoff: OK box BOX-4 now holds PKT-22..PKT-34 (135 pcs, 572.436 ct); 32 pieces back to available: 23 consumed, B42 at laser, 8 out of idle PE01/P01001 (now 8 pcs) and PE13/P00321 (now 31 pcs) (scripts/oneoff/2026-12-24_pack_box4_ok_pkt22_to_pkt34.sql)
- 2026-12-25 oneoff: new batch PE13 DEC02-26 (21 pcs from PE25 SEP01-26, 5-6-6-4, 23.845 ct) and its C1 running on PE13 since 25-12 06:50 IST, 2 readings; LJ/0045 / P1144 not linked, still open (scripts/oneoff/2026-12-25_start_pe13_dec02_26_c1_live.sql)
- 2026-12-25 oneoff: PE12/P00171 re-opened as PE12 APR01-26, ready for C2 (24 pcs 117.755 ct, 4-5-6-5-4, 6 held REJECT); CH_236 separated, laser + polish recorded as received; idle Kodllin batch shows in Continue only with machine_id null (scripts/oneoff/2026-12-25_onboard_pe12_apr01_26_c2_ready.sql)
- 2026-12-25 oneoff: new batch P1156 = PE08 DEC02-26 ready for C1 (7 pcs S20379-S20385 sliced from PE08/P00344, 2-3-2 at 18 mm, 23.885 ct bulk, no cycle); recipe S-1 added to recipes as its own row (scripts/oneoff/2026-12-25_onboard_pe08_dec02_26_ready.sql)
- 2026-12-25 oneoff: MT/0012 closed at 25-12 00:00 IST, PE02 down -> prep_needed via maintenance_end (scripts/oneoff/2026-12-25_close_pe02_mt0012_idle.sql)
- 2026-12-25 oneoff: new batch P1157 = PE02 TR01-26 ready for C1 (4 purchased seeds S20386-S20389, 2-2, 11.500 ct bulk, no cycle; recipe / moly / holder blank) (scripts/oneoff/2026-12-25_onboard_pe02_tr01_26_ready.sql)
- 2026-12-25 oneoff: PE08/P00344 C5 backfilled as ended 25-12 02:00-08:43 "Center Red", 3 readings, NO result yet (status completed: a result-due cycle would hold PE08) (scripts/oneoff/2026-12-25_backfill_pe08_p00344_c5_ended.sql)
- 2026-12-25 oneoff: PE08/P00344 run of 25-12 02:00-08:43 marked FAILED (completed -> cancelled, cycle_no 5 -> -1 so the next start can be cycle 5; kept visible) (scripts/oneoff/2026-12-25_mark_pe08_p00344_c5_failed.sql)
- 2026-12-26 oneoff: P1055 (PE01 OCT01-26) ready for Cycle 3: C1 + C2 from the Result Data sheet, LJ/0057 received (168.225 ct), 34 measured pcs 4-6-7-7-6-4 on 80Ø, PKT-16 closed (scripts/oneoff/2026-12-26_onboard_p1055_pe01_oct01_26_c3_ready.sql)
- 2026-12-26 oneoff: P1144 (PE25 SEP01-26) Cycle 5 LIVE on PE25 from 26-12 07:10 (31 pcs 4-5-6-6-6-4, 222.690 ct, 7 readings), C1-C4 history, LJ/0045 received, duplicate P1062 cancelled, its prep logs on C5 (scripts/oneoff/2026-12-26_pe25_p1144_c5_live.sql)
- 2026-12-26 oneoff: new batch P1159 = PE26 DEC04-26 ready for C1 (9 seeds S20390-S20398, 3-3-3, 81.930 ct bulk, moly as text only), 19:06 chamber load moved from P1134 (scripts/oneoff/2026-12-26_pe26_dec04_loaded.sql)
- 2026-12-26 oneoff: BOX-5 "Lots for Loading" with PKT-36..PKT-46 (11 lots, 326 pcs) on P1145, PE05/P00114, PE02/P00323 and new P1160-P1167, missing cycles added from the paper sheets, each ready for its next cycle; piece ct / mm = packet average (scripts/oneoff/2026-12-26_create_box5_lots_for_loading.sql)
- 2026-12-27 oneoff: P1168 = PE23 DEC02-26 (26 seeds, 30.035 ct) made and P1039 = PE28 OCT01-26 restored with C1-C3, ready for C4 (27 pcs, 89.185 ct); 6 prep steps moved off P1084 / P1136; applied 12:05 IST by another session, read back here; PE23 C1 started 12:57 (scripts/oneoff/2026-12-27_pe23_p1168_and_pe28_p1039_prep_swap.sql)
- 2026-12-28 oneoff: CH_1107 -> PKT-48 (PE07 NOV02-26, 22 pcs, 121.275 ct) and CH_1106 -> PKT-49 (PE13 DEC01-26, 36 pcs, 96.605 ct) in BOX-1, already separated by hand, no laser job; PKT-47 was already taken by PE02 TR01-26 (scripts/oneoff/2026-12-28_convert_ch1106_ch1107_to_packets.sql)
- 2026-12-28 BOX-1 stock check (scripts/oneoff/2026-12-28_box1_stock_check_fixes.sql): CH_1019 un-consumed; P1131 C9 pieces→chocolate via result_edit; CH_1102/1104/1105 into BOX-1; 4 new packets in BOX-1 for P1120, PE08/P00344 (52), P1121, P1038
- 2026-12-28 oneoff: P1016 (PE26 AUG02-26) polish only: LJ/0052 cancelled, its 9 pcs on a new polish job, all 10 at polish (scripts/oneoff/2026-12-28_pe26_aug02_all_at_polish.sql); PE02 AUG01, PE08 OCT01, PE19 DEC02, PE26 DEC02 wait for piece counts
- 2026-12-28 oneoff split_3_lots_laser_polish: per owner's sheet rule (laser = total - polish). P1089 20 PJ/0031 + 15 LJ/0063, P1090 29 PJ/0032 + 12 LJ/0058 (CH_1072 separated, after-laser ct backlog), P1154 3 PJ/0033 + 9 LJ/0064; piece numbers assumed lowest cells = polish; P1146 untouched (22+9 > 26). Readback ok.
- 2026-12-28 oneoff pe02_aug01_laser_facing: LJ/0063 (P1089, 15 pcs) = Same Ht Facing, seed was removed before (owner). PE26 DEC02 (P1146): 22+9 at polish = seeds sliced from its blocks (owner); not recorded, number of blocks sliced not known yet.
- 2026-12-28 oneoff pe26_dec02_sliced_seeds_polish: P1146 CH_1101 separated; ~11 of 26 blocks (estimate, 3 seeds/block, cells 1-11) sliced into 31 new seeds at polish (22 + 9, two jobs), 15 blocks stay on LJ/0050 for slicing; seed weight/height backlog.
- 2026-12-28 oneoff sync_laser_polish_queues: P1049 (PE13 SEP01-26) CH_1050 separated -> new polish job, 10 pcs, accepted; closed as received without weights LJ/0053 0055 0056 + PJ/0021 0022 0024 0028; open now laser 7 jobs/146 pcs, polish 8 jobs/103 pcs (request said 113 = sum slip). CH_1077 in lab with no box; P1046/P1003 C1 output -> pieces.
- 2026-12-28 oneoff closure_reason_db_trip: closure reason DBTASD 'DB Trip Auto Shut Down' added (owner SQL), 42 active.
- 2026-12-29 oneoff: PE02 SEP02-26 created (28 seeds from PE18/P00320, C1 + C2 from the sheets, 3 pcs held), C3 live on PE02 from 28-12 03:50 IST with 13 readings, 25 pcs, 97.970 ct (scripts/oneoff/2026-12-29_pe02_sep02_c3_live.sql)
- 2026-12-29 oneoff: P1170 = PE16 DEC01-26 loaded / ready for C1 (27 fresh seeds S20484-S20510, 44.785 ct bulk, 4-6-7-6-4); PE16 still runs P1126 C3, close it first; piece-to-source split assumed except #14 = PE04 B136 (scripts/oneoff/2026-12-29_pe16_dec01_p1170_loaded.sql)
- 2026-12-29 oneoff: BOX-5 now 14 packets / 445 pcs: PKT-55 = CH_1077 (P1098, 34), PKT-56 = CH_1047 (P1046, 41), PKT-57 = CH_1044 (P1043 restored, 44); C1 output -> pieces, bag weight kept as one lot weighing, count of PKT-57 and all weights to check at load (scripts/oneoff/2026-12-29_box5_pack_ch1077_ch1047_ch1044.sql)
