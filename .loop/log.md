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
2026-12-13 Cloudflare Workers test setup on test/real-batch-replay (OpenNext 1.20.19, worker 2.88/3 MiB gzip; screens, photos, device admin, version pass locally)
2026-12-13 R2 photo config + Neon copy script/workflow (local test: 74 tables, rows match); waiting on owner's Neon/Cloudflare/R2 accounts
2026-12-13 Neon trial copy OK: 90 tables, 168,954 rows match; Data API on with Supabase login
- 2026-12-13 cloudflare: builds wired via API (main + preview trigger, Neon var on preview), preview build OK; R2 pending owner subscription
- 2026-12-13 photos: preview keeps a small JPEG as-is when re-encoding is bigger (src/lib/photos.ts); R2 test upload OK
- 2026-12-13 R2: db-backup.yml + copy script on main (owner OK, 787f239); run 49109428057: 158/158 old photos copied, first backup 23.9 MB/117 tables
- 2026-12-13 Neon: owner on Launch plan; compute always-on (suspend off), 0.25–1 CU; spending alert $25/month (emails at 80%/100%).
- 2026-12-13 Kodllin photos: 12,901 copied to R2 (14.8 GB, 0 missing); 15,109 links added on Neon practice (neon-copy run 49125213946, skip_copy). 12 links skipped (records not in app).
- 2026-12-13 Switch prep: pause step (scripts/switch_pause.sql, neon-copy input pause_supabase) tested locally; pearllgd.com added to Cloudflare (zone 1ca94806…, pending, NS igor/simone.ns.cloudflare.com), records copied DNS-only to Vercel (A 216.198.79.1, www CNAME vercel-dns-017).
- 2026-12-13 SWITCH DONE (owner OK): Supabase paused (74 tables), final copy MATCH 90 tables/169,347 rows + 15,109 Kodllin photo links (run 49135583816); main=1123d8c deployed on Cloudflare; pearllgd.com + www custom domains on Worker, Always HTTPS, cert active ~17:30 UTC; first purchase PUR/131226/1001 + photo + 2 queued syncs landed in Neon. Rollback: undo pause (neon-copy resume_supabase) + DNS A 216.198.79.1 / www CNAME 228fe060f194187b.vercel-dns-017.com. Todo: nightly backup → Neon (owner sets SUPABASE_DB_URL=Neon string), photo-copy/backup jobs fail on already-locked same-name files.
- 2026-12-13 Live eff58b6 (owner OK): idle pause (boards stop refreshing after 10 min untouched) + R2 409 counts as uploaded. Todo: check Neon compute hours/day tomorrow; 3 orphan photos in R2 (5a9055d7, e0497974, e369e571 @17:06-17:14Z) likely PUR/131226/1001 purchase photos — attach only if owner asks.
- 2026-12-13 Owner: the 3 orphan R2 photos were test only, do NOT attach (left in R2, locked 1 yr).
- 2026-12-14 Live 744f364 (owner OK): Kodllin photo paths allowed for viewing (GET only). Neon: 320 Kodllin plotting photos copied onto first cycle (26 batches have no cycle). Machine photos: no viewer screen yet (owner to decide).
- 2026-12-14 Live 911a57b (owner OK): device_bootstrap retried 3x; no saved copy → BOOT_FAILED message + Retry (was endless 'Loading people…'). Root cause of the 03:30Z failure not measured (Neon/pearllgd unreachable from session, Neon logs empty); asked owner which device.
- 2026-12-14 Live 8d9f913 (owner OK): browser sign-in via pearllgd.com/api/sb (auth/v1 pass-through to Supabase) — Indian ISP blocked *.supabase.co (ERR_QUIC_PROTOCOL_ERROR on Android; iPhone signed out on failed refresh). Owner tested on test copy: opened.
- 2026-12-14 Live 2632d10 (owner OK): owner-only New password per device (api/admin/device-password, checks people.is_owner) + eye button on sign-in password.
- 2026-12-14 Running data screen (machine → Running data) on branch loop/feature-running-2026-12-14 (28bd1fd), preview https://loop-feature-running-2026-12-14-pearl-cvd.pearllgd.workers.dev; awaiting owner test + OK.
- 2026-12-14 Live b5abaf1 (incl. 6f75335 Running data, owner OK).
- 2026-12-14 Pipeline audit: build ~1.5 min but queue up to 10–17 min (1 build slot, previews from every branch). Done: watch-path excludes on both Cloudflare triggers; Neon _migrations += 0114–0116 (objects verified); branch loop/pipeline-2026-12-14 (aa92901): fail-fast db_apply (--dry-run/--check), Action 'Apply migrations to Neon', scripts/ship.sh, photo link reuse + Cache-Control, docs/workflow.md. Not live yet.
- 2026-12-14 LIVE 53a01ba via scripts/ship.sh (owner OK): pipeline tools + photo caching + Sentry-lite (2,492 KB = 81%). Push→live 3 min. Neon _migrations += 0117, 0118 (applied by another session, objects verified).
- 2026-12-14 CLAUDE.md (main edbed61, owner OK): ship process section (database first, ship.sh, no retry loops, fewer branch pushes).
- 2026-12-15 LIVE 6314229 via ship.sh (owner tested upload+view on test copy, OK): photo links signed by src/lib/sigv4.ts, no AWS SDK in the app; 2,250 KB = 73% of limit; push→live 1 min. R2 CORS += loop-s3-lite preview origin.
- 2026-12-15 GitHub CI green again (main c26f2e3): e2e reading helper updated for the 14-12 redesign (anchored photo locator, fill blank values by aria-label, stand-in photo storage, screen report on failure). Backup dumps named date+time (same-day rerun hit R2 lock). Cloudflare branch builds only when .cf-preview changes; phones check version every 60 s.
- 2026-12-15 ship.sh (main 9be30c6): 'nothing to deploy' decided on the whole push range (main-before-push..HEAD), --verify BASE= or 90 s build-record wait. Shipped in 1 min; pearllgd.com/api/version confirmed 9be30c6.
- 2026-12-15 Apply migrations to Neon fixed (main 1188ed9: pg installed outside the repo); dry run 49508732812 OK.
