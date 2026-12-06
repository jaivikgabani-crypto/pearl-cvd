# Transcribed batch sheets

One JSON file per batch. Read page by page from the scans in `test-data/Document_6{7,8,9}.pdf` (scans are git-ignored).

Reading rows: `[date, time, run_hrs, temp, power, rp, chamber_set, chamber_act, plenum_set, plenum_act, sign]`.

- A value ending in `(?)` could not be read with confidence. The replay leaves that field **blank** and the value is listed
  in TEST_REPORT.md → data questions. Nothing is guessed.
- `sign`: initials as written. `SIG-A` = a recurring scribble signature that is not one of the 12 staff names; `?` = unreadable.
  Unknown signers are replayed as Gopal (supervisor) and counted as a data question.
- Times are IST, as written on the sheet. `run_hrs` is the sheet's own running-hours column (kept as written, even where it
  does not match the clock).
