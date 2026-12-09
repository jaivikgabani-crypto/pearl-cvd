---
description: Summarize the loop's last 7 days (log + skipped) in 10 lines
model: haiku
---
Read `.loop/log.md`, `.loop/skipped.md` and `.loop/state.json` only. For entries dated within the last 7 days, summarize in at most 10 lines: runs per job, fixes and PRs opened (links), items skipped with reasons, anything failing repeatedly, and the current lastSha / lastSentryCheck. No other files, no tool calls beyond reading these three.
