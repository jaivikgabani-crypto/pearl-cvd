# Pearl CVD: notes for Claude
Stack: Next.js 15 (App Router, React 19, Tailwind 4) · Supabase (Postgres + RLS, RPCs) · Vercel · Dexie outbox (offline-first PWA) · shared factory-floor phones (390px).
Map: `src/app/<route>/page.tsx` screens · `src/components/{floor,laser,polish,desk}` flows · `src/lib` logic (outbox, session, pin, floor, formulas) · `supabase/migrations` SQL · `tests/` vitest unit · `e2e/` Playwright · `.loop/` loop state · `docs/codemap.md` where things live (read it first).

## Commands
- `npm run dev` · `npm run build` · `npm run lint` · `npm run typecheck`
- `npm test` (vitest unit) · `npm run test:e2e` (Playwright, staging) · `npm run test:affected` (only specs for changed files; `BASE=<ref>` to diff against)
- `npm run lhci` (Lighthouse CI → `.loop/lighthouse/`) · `bash scripts/supabase-advisors.sh` (staging → `.loop/advisors.json`)

## Ship process (owner 14-12-2026, full rules in `docs/workflow.md`)
- Database first: add `supabase/migrations/NNNN_name.sql` (next free number), then GitHub Actions → "Apply migrations to Neon" (dry run, then run); if you apply by hand, also `insert into public._migrations(name) values ('NNNN_name.sql')`. Ship code only after.
- Go live with `bash scripts/ship.sh` (preflight, push, waits max 8 min, prints the error); it stops at the first error: fix the cause, never retry in loops or push again while a build runs.
- Neon SQL (`run_sql`, `run_sql_transaction`) and Neon read-only lookups are pre-allowed in `.claude/settings.json` (owner 14-12-2026): don't ask the owner for them. Deleting or resetting Neon projects, branches or databases still needs his OK.
- Branch pushes don't build (owner 15-12-2026); for a test copy include a change to `.cf-preview` (`date > .cf-preview`). Check "is it live" with `bash scripts/ship.sh --verify` or https://app.pearllgd.com/api/version (commit id), never with sleep/timer loops.
- A PR's "Workers Builds: pearl-cvd" check is only a branch test copy, not a gate (owner 16-12-2026): only GitHub CI `check` counts. Don't add `.cf-preview` in scheduled runs, don't wait on or re-run that check, and don't keep watching a PR after the report; a failed one is noted in one line, then ship with `scripts/ship.sh`.

## Naming (owner 23-12-2026, permanent)
- Every Batch, Chocolate, Packet, Block, Final block, Purchased seed and Harvested seed that a user sees (card, row, picker, timeline, message, label) MUST lead with its Pearl Exim code: `<PeCode no={…} hint={…} />` / `<PeCodes nos={…} />` (`src/components/PeCode.tsx`), or `peShown()` / `peText()` / `usePeNames()` (`src/lib/peNames.ts`) for plain text. The rules live once, in `peName()` (`src/lib/peCode.ts`): never build a code by hand.
- The DB number (P1080, CH_1062, B22095, PKT-12, S20140) is only the small muted tag beside it (`text-slate-500`, or the `sub` line), never the title. It stays unchanged in the DB, QR codes, barcodes and URLs.
- Every scan and search must find BOTH the new code and the old numbers: go through `scan_lookup`, `stock_search_f` or `nameMatch(q, batchText(…))`. A migration that replaces one of those SQL functions keeps its `pe_lookup` call (0158).
- The machine in the name (owner 27-12-2026, replaces the small "from PE26"): a Batch, Chocolate or Packet that moved leads with the machine it is on (or was on last) and the one it started on: `PE20/PE22 · MAY 03`; the machines in between only in the timeline. `PeCode` / `peShown()` / `peText()` do this, from `now_machine`. Blocks, Harvested seeds and Final blocks keep the code printed on their label: the first machine. Scan and search find `PE20/PE22-MAY03`, `PE20-MAY03` and `PE22-MAY03`.
- QR text is plain ASCII, as short as it can be, and carries the DB number (PKT-43, CH_1060) (`slipQr`, `packetQr`, `qrText` in `src/lib`): a USB scanner garbles `·`. Old labels with `·` or `Â·` keep working (`cleanScan` / `pe_clean`). Every QR is drawn by `src/components/Qr.tsx` (black vector), never by a library picture.
- Vault boxes go by role (`storage_boxes.box_role`, `src/lib/boxRole.ts`), never by number: show `<BoxMark />` (icon + name), BOX-n only as the small muted tag. A packet opens at `/packet`; `/boxes` is closed to Laser and Polish.
- "After cycle N" uses `lastCycleNo()`, never `cycles_done`.
- `tests/peCodeGuard.test.ts` fails CI when a screen shows a raw number first. Fix the screen; add to its `ALLOW` list only when the thing has no Pearl Exim code, with the reason.

## Green tick (owner 27-12-2026, permanent)
- Whenever a save creates a new number or record (CH_, PKT-, P1xxx, LJ/, PJ/, S seeds, B blocks, challan, MT/, transfer, refill…), the green-tick card MUST show the exact new code(s), Pearl Exim code first, and print buttons MUST name what they print ("Print chocolate label" for a chocolate, "Print packet label" for a packet or separate pieces).
- How: `sync_push` returns `created` (0181, trigger `note_created`); `act()` puts it on the card (`src/lib/newNumbers.ts`). A new numbered table needs its trigger in a migration and its line in `madeGroups`. A save outside `act()` passes `made` to `announce()` itself. `tests/greenTickGuard.test.ts` checks this.

## Efficiency rules
- Never scan the whole repo. Targeted grep/glob, read only needed files, big files in ranges.
- Free tools detect problems, AI only fixes. Run tests/lint/typecheck/Lighthouse/advisors first and work from their output; never browse code to "look for bugs".
- Work on diffs only. Recurring jobs read `.loop/state.json` (lastSha, lastSentryCheck), process only what is new, then update it.
- Cache knowledge: one line in `docs/codemap.md` per thing learned (flow location, gotcha). Keep it under 150 lines.
- Run only affected tests (`test:affected` / Playwright `--grep`); run the full suite once before opening a PR.
- Hard caps per run: max 3 fixes, max 1 PR per category; stop after 2 failed attempts on an item and log it to `.loop/skipped.md` with the reason.
- UI changes must read well in BOTH light and dark themes (owner 12-12-2026): use the palette classes (no hard-coded colours), and run `npx playwright test --grep @dark-mode` (text ≥ 3:1 in both themes).
- Minimal diffs. No refactors, renames or formatting outside the fix.
- Reports are 5 lines max. Append one line per run to `.loop/log.md`.
- Use a cheaper model (haiku/sonnet) for subagents and routine search; escalate only for complex bugs.

## Safety rules
- Never use production Supabase keys; staging only (`STAGING_*` env). Ask the owner before anything needing a prod credential.
- Never run migrations (`db:apply`) against prod.
- Never merge, never force-push. Work only on branches named `loop/<type>-<date>` (e.g. `loop/bugfix-2026-12-09`).
- Never commit `.env*` or secrets. The app's own comments carry owner decisions (dated); respect them.
