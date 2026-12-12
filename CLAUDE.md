# Pearl CVD: notes for Claude
Stack: Next.js 15 (App Router, React 19, Tailwind 4) · Supabase (Postgres + RLS, RPCs) · Vercel · Dexie outbox (offline-first PWA) · shared factory-floor phones (390px).
Map: `src/app/<route>/page.tsx` screens · `src/components/{floor,laser,polish,desk}` flows · `src/lib` logic (outbox, session, pin, floor, formulas) · `supabase/migrations` SQL · `tests/` vitest unit · `e2e/` Playwright · `.loop/` loop state · `docs/codemap.md` where things live (read it first).

## Commands
- `npm run dev` · `npm run build` · `npm run lint` · `npm run typecheck`
- `npm test` (vitest unit) · `npm run test:e2e` (Playwright, staging) · `npm run test:affected` (only specs for changed files; `BASE=<ref>` to diff against)
- `npm run lhci` (Lighthouse CI → `.loop/lighthouse/`) · `bash scripts/supabase-advisors.sh` (staging → `.loop/advisors.json`)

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
