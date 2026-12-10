# Codemap (keep < 150 lines; one line per fact; add what you learn)

## Key flows
- login+PIN: `src/app/setup/page.tsx` (device email/password sign-in) → person picker "Who are you?" → `src/components/PinPad.tsx` (4 digits, device keyboard, aria-label "PIN") → `src/lib/session.tsx` (useSession, can()) + `src/lib/pin.ts` (checkPinOffline vs cached bcrypt hash; 5 tries → 5 min lock).
- run sheet entry: machine screen `src/app/machine/page.tsx?code=PE01&do=<view>`; actions in `src/components/floor/Overview.tsx`; load batch `floor/LoadBatch.tsx`, start cycle `floor/StartCycle.tsx`, end cycle `floor/EndCycle.tsx`; board `src/app/machines/page.tsx`; state/projection `src/lib/floor.ts`.
- hourly readings: `src/components/floor/ReadingForm.tsx` (type hourly | pre_process; "Save reading" / "Save & next: PExx"; sheetTime() in `src/lib/floor.ts` maps clock time to the right day).
- piece receive: laser `src/components/laser/Receive.tsx` (from `src/app/laser/page.tsx`, "Receive N pcs · sign with PIN"); polish `src/components/polish/Receive.tsx`; logic `src/lib/laser.ts`, `src/lib/polish.ts`.
- sign-off: `src/components/SignOff.tsx` (SignOff + TwoSignOff, PIN checked offline); used by checklist `floor/Checklist.tsx` and every save "· sign with PIN".
- offline sync: `src/lib/outbox.ts` (Dexie queue, idempotent sync_push RPC, conflicts kept) + `src/lib/db.ts`; badge `src/components/SyncBadge.tsx` (aria-label "Sync status": "Offline · N waiting" / "Synced"); review `src/app/sync/page.tsx`; service worker `public/sw.js` + `src/components/SwRegister.tsx`.
- dashboard: `src/app/dashboard/page.tsx` (one `dashboard` RPC, p_days 7/30/90, needs `reports.view`, cached for offline); home desks `src/app/page.tsx` + `src/components/desk/*`.

## Gotchas
- Every save goes through the outbox first (`act()` in `src/lib/floor.ts`); UI shows the projected state before the server confirms.
- `next.config.ts` sets NEXT_PUBLIC_BUILD from VERCEL_GIT_COMMIT_SHA; phones on an old build reload via `/api/version`.
- Code comments carry dated owner decisions ("owner 02-12-2026"); don't undo them in a fix.
- `npm run lint` has ~13 warnings in `test-data/` and `scripts/`; 0 errors is the bar.
- Legacy e2e scripts in `scripts/e2e_*.mjs` create TEST rows via service role; the Playwright suite in `e2e/` uses only a pre-made staging test device.
- Sentry: org `pearl-exim-1c`, project `pearl-cvd`; client SDK lazy-loaded in `src/instrumentation-client.ts`, render errors in `src/app/global-error.tsx`, shared options `src/lib/sentry.ts`.
- Vercel Hobby has a daily deploy limit: `vercel.json` skips previews for `loop/*` and `dependabot/*` (CI tests them); batch pushes. GitHub security alert APIs are not reachable from Claude sessions: use `npm audit`.
- e2e reading specs need a Running staging machine: `node scripts/staging-seed.mjs` (idempotent, staging only) starts a cycle on `E2E_MACHINE`. A Running machine opens straight on the reading form.
- batch name: machine / run is ONE two-part badge and the card title, `BatchName` (`src/components/ui.tsx`); `runLabel()` turns MAY-01-26 into "May 01 ’26", `batchName()` / `nameMatch()` in `src/lib/batchName.ts` ("P09 september" finds PE09 / Sep …). Machine cards show the run only. Moly sizes are read from the moly number (`src/lib/moly.ts`).
- design (owner 10-12-2026 "calm, simple"): `@theme` in `src/app/globals.css` makes bold = 600; pills are tints without rings; headings sentence case; glass only on floating bars; Android gets real refraction (`.lg-refract` + `RefractFilter` in `AppShell.tsx`, html[data-refract]), iPhone keeps blur.

## Spec map (used by `scripts/test-affected.mjs`; format `- map: <path prefix> => <spec name|ALL>`)
- map: package.json => ALL
- map: package-lock.json => ALL
- map: next.config.ts => ALL
- map: playwright.config.ts => ALL
- map: e2e/helpers.ts => ALL
- map: src/app/layout.tsx => ALL
- map: src/components/AppShell.tsx => ALL
- map: src/components/ui.tsx => ALL
- map: src/lib/supabase.ts => ALL
- map: src/app/globals.css => ALL
- map: src/app/setup => login
- map: src/app/page.tsx => login
- map: src/lib/session.tsx => login
- map: src/lib/pin.ts => login
- map: src/components/PinPad.tsx => login
- map: src/components/PersonPicker.tsx => login
- map: src/app/machine/ => run-sheet
- map: src/app/machines => run-sheet
- map: src/components/floor/Overview.tsx => run-sheet
- map: src/components/floor/LoadBatch.tsx => run-sheet
- map: src/components/floor/StartCycle.tsx => run-sheet
- map: src/components/floor/EndCycle.tsx => run-sheet
- map: src/components/floor/MachineTile.tsx => run-sheet
- map: src/lib/floor.ts => run-sheet
- map: src/lib/floor.ts => hourly-reading
- map: src/components/floor/ReadingForm.tsx => hourly-reading
- map: src/components/floor/time.ts => hourly-reading
- map: src/components/laser => piece-receive
- map: src/components/polish => piece-receive
- map: src/app/laser => piece-receive
- map: src/lib/laser.ts => piece-receive
- map: src/lib/polish.ts => piece-receive
- map: src/components/SignOff.tsx => sign-off
- map: src/components/floor/Checklist.tsx => sign-off
- map: src/lib/outbox.ts => offline-sync
- map: src/lib/db.ts => offline-sync
- map: src/components/SyncBadge.tsx => offline-sync
- map: src/components/SwRegister.tsx => offline-sync
- map: src/app/sync => offline-sync
- map: public/sw.js => offline-sync
- map: src/app/dashboard => dashboard
- map: src/components/desk => dashboard
- map: src/lib/insights.ts => dashboard
- map: src/lib/desk.ts => dashboard
- map: e2e/ => SELF
- Prod logs: Supabase Management API `GET /v1/projects/{ref}/analytics/endpoints/logs?sql=` (ClickHouse SQL, one table `logs`: source, event_message, timestamp, log_attributes['response.status_code'|'request.path'|'response.origin_time'|'parsed.error_severity'|'parsed.sql_state_code']); rate-limited, space queries ~15 s
