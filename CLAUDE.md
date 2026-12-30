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

## Keyboard (owner 27-12-2026, permanent)
- The phone keyboard never hides the box being filled or what is typed in it. **No bar of our own over the keyboard** (owner, PR 160): it collided with Safari's address pill and its ∧ ∨ ✓ row. The box is scrolled into the free part with 96 px clear under it (`CLEAR` in `src/lib/focus.ts`), checked again while the keyboard slides in. It works by itself (`watchKeyboard`): never float anything above the keyboard, never `scrollIntoView` a box yourself.
- The phone's own keyboard only, no keypad in the page (owner 29-12-2026): numbers open the 3×4 pad (`inputMode`, never `type="number"` on iPhone). The iPhone pad has no Enter (its ∧ ∨ ✓ row moves between boxes) and no minus (a value that can be below zero gets `ValueTile signed`).
- Nothing bounces (same date): one scroll per box, only as far as needed; no spring on top bars while the keyboard is up; a button that works on the form sits inside `data-keep-kb` so the keyboard stays; data arriving (telemetry, sync) never folds or rewrites a box being typed in.
- A new form gives: an `aria-label` per box that names the piece ("Piece 4 post-facing height (µm)") and `useNumKeys()` for numbers; Enter / Next goes to the next box (Android, computer). Bars at the bottom get `kb-unstick`; one that stays on top gets `under-bar` + `data-kb-top`; what must be seen with the box (a holder map) goes with it in one `data-kb-block`.
- Heights of a plotted holder (`HeightEntry`): the map is pinned at the top of the visible part, the box right under it, the cell in use marked.
- Checked by `tests/focus.test.ts` and the "keyboard" tests in `e2e/screens.spec.ts` (small and large phone, iPhone and Android way).

## Measurement standard (owner 27-12-2026, permanent, 0184)
What is measured where; the server checks the same. Never add a box that asks for more, never let one of the compulsory ones be skipped.
- **Height of every piece: always.** Make a batch (filled in from the piece's last laser / polish height, the operator checks or corrects it; the corrected one is the batch's `start_height`, stock keeps its own), Cycle result, Laser (pre and post facing), Polish (before and after).
- **Total ct of the group: always, at every hand-over or process step.** Laser output, Polish output, Make a batch (Total Starting Weight), Cycle result. One scale reading of all pieces together; the calculated ct beside it is only a check.
- **ct and L × W of a single piece: never** in Make a batch, growth cycles, Laser, Polish. L × W comes from the purchase lot or the holder's seed size.
- **Own ct of a piece only when it leaves its group:** held / rejected (Hold and Swap in a batch, Continue batch, Polish, laser approval), or at Final. **Final** records own L × W × H + ct per piece; without them it is not ready and `owner.issue` refuses it.
- **Part of a packet on the holder:** Make a batch shows the optional box "Remaining weight in PKT-… (ct)" for each packet that keeps pieces: one reading of all that stays, blocks and seeds together. Entered: the packet is exact and "Taken out" shows before − after. Left empty: a share of a lot weighed together is an estimate, always "≈ … about", never shown as weighed. A reading counts only for the pieces it was made of; when they changed it is not used, and that is said.
- **Lineage stays per piece** when packets are mixed and weighed as one: `batch_cells.seed_id / block_id` + `from_box_id`, the packets in `batches.sources` ("From packets" on the batch page). Rules: `src/lib/partialPick.ts`, `batch_load_measured()`; weights of lots only through `weigh()` / `pieces_ct()`.

## Run Feed and photos (owner 27-12-2026, permanent)
- CVD operators and Shift Incharges may read every run (`/machine?code=PE07&do=feed`, `mayRunFeed`), read only: no work buttons, no corrections, never ₹ or the owner's reports on it.
- Every photo opens in `PhotoView`. **Small photos never carry a share icon**: the one Share button (Download on a computer) is in the full-screen viewer. Never build a second viewer or share button.
- The viewer is black and edge to edge (PR 160): swipe between photos, pinch or double tap to zoom (5×), one tap hides the bars, a pull down closes. iOS Photos feel (PR 162): springs, rubber band at the first and last photo (no wrap-around), flick momentum, ‹ › only with a mouse, swipe up or ⓘ opens the Info panel. Give a photo its `info` (`src/lib/photoInfo.ts`) from data already on the screen, batch as Pearl Exim code; never a query for it. `PhotoCrop` zooms with two fingers (4×), never changing what is saved. Finger maths only in `src/lib/photoGesture.ts`.
- One photo: Share sends it at once. A group of 2 or more: Share opens the tray (`ShareTray`) with ALL photos of the group, the opened one ticked, "Select all" in one tap, and "Share (N)" sends them as files in ONE message. So a screen that shows only some photos of a group gives `PhotoView` the whole `gallery`.
- Ticked photos load while the person chooses (iOS opens its sheet only right after a tap); too late = "Ready: tap to send"; a phone that cannot share files, and a computer, downloads them (`src/lib/sharePhoto.ts`).

## Laser (owner 27-12-2026, permanent): one set of rules, `src/lib/laserRules.ts`
Every laser screen, check, height table, packet and the polish gate asks this file; no screen keeps its own list of processes (`tests/laserRules.test.ts` runs all 31 combinations). The server says the same in `laser_lot` / `laser_send_go`: change both together.
- Side DLC: whole chocolate with DLC → whole chocolate without. One height, total ct → Lab Office Vault only.
- Separate (no facing): whole chocolate → rough blocks. ONE height (µm) each + total ct → Lab Office Vault only.
- Facing (`Same Ht Facing`): pre-facing AND post-facing height always, loss = the difference. The required post-facing height starts at the average of the picked pieces; the issuer may change it.
- Seed Remove: block → block without seed + its mother seed, a packet each, pre and post height of both. The known height of the block is with the seed, so it is only a hint, never filled in as "pre". Own target: `sr_target_um`; with facing too, the job has two targets.
- Slice: issued with expected slices per block + required post-facing height; the laser enters the slices achieved, pre and post of each → seeds. A chocolate to slice gets Side DLC + Separate with it by itself. A block that remains is lower but not faced unless Facing was issued.
- Only faced pieces go to polish: both heights are there, and Facing was issued or height came off by facing. An Admin may override with a reason (logged).
- Groups at issue: Side DLC + Separate + Facing · the same + Seed Remove · Slicing + Facing; the single processes stay for custom jobs. Seeds can only be faced.
- What was asked (processes, target, slices) stays on top while the table scrolls (`WorkBar`). Seed Remove and Slice (owner 30-12-2026): one card per block and no copying between blocks; the lot header (`LotHeader`) leaves on scroll down, returns on scroll up and stays off while a box is filled.
- Issues (laser, polish, dept transfer, owner, old Kodllin) and Receives (back from laser / polish, vault) are two tabs, never one list; `issue_history(p_dir)` filters on the server (0183).

## Pearl UI v1 (owner 27-12-2026, permanent): `docs/design-system.md`, tokens `src/styles/tokens.css`
- 4 neutral layers, no navy: L0 canvas #F3F5F8 / #0B0D10, L1 solid cards and tables #FFFFFF / #14171C (no blur), L2 glass chrome (top bar, tabs, StickyBar), L3 sheets #FFFFFF / #1C2026.
- One solid monochrome primary `<Button>` per screen or sheet. Disabled is always hollow and faded, never a grey block. Red only for destructive / hold / reject; emerald / amber / red stay factory status.
- New sheets and dialogs use `Sheet`, inputs `Field` / `NumField`, filter rows `FilterBar`, floating process headers `StickyBar` (`src/components/ui`). Radii xl / 2xl / t-3xl; buttons and inputs h-12, chips h-11.
- No share icon or overlay on a thumbnail. Guard: `tests/designSystemGuard.test.ts`.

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
