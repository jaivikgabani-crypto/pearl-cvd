# Reactor PC collector (live telemetry, PE01 pilot)

Reads `C:\MPCVD\Data` (read only, never locks LabVIEW) and posts to `app.pearllgd.com/api/telemetry/ingest`.
Every minute: new alarm lines and the run log's new rows (per-minute avg / min / max and the latest values).
The per-minute values include the water flows and temperatures from every log row, so the hourly min / max in the app keep short
dips and spikes. A PC installed before 29-12-2026 sends only the latest water reading: run `install_pe01.ps1` again on it to update.
The log as known has no set point columns (`--check` prints the column names: look there on each new reactor).
With nothing new, an empty post every 5 minutes says the PC is there (an alarm's "active for" time runs on it).
Recipes (needs migration `0198`): every `.rcp` in `C:\MPCVD\Part A Recipe` is read (read only, again when a file changes).
In a `.rcp` `0.00` means "leave as it is" and `-0.01` means off. A **full** recipe (it sets pressure or power) is matched by
pressure and power within 10 %, the gases it sets and the ramps between its steps. An **overlay** (gases only: `m1`, `k1`,
`Treatment Run`…) is matched by its gases, and of two that fit the one that accounts for every flowing gas wins. Set points are
sent only for the gases the recipe sets; everyone sees the name and each gas's % from its set point, the CH4 / N2 / CO2 / Ar
numbers only an unlocked Owner. `k1 / m1` = two recipes fit equally. One wrong gas still names the recipe (so the app shows
the Alert); when nothing matches, the run's last matched recipe is kept while the plasma is on (full: pressure and power still
fit; overlay: one of its gases still flows), else no recipe is shown. LabVIEW may leave old bytes after a shorter `.rcp`.
When the operator did not start a new run file, `C:\MPCVD\Data\Online` (no header, written every ~3 s) is used after the run
log has stood still for 3 minutes: one point a minute, without plenum pressure, water, CDA, valves and rotary pump.
Another folder: add `"recipe_dir"` to `config.json`. To update a PC, run `install_pe01.ps1` again.
A run file (or `Online`) of 50 MB or more is read every 5 minutes. No internet: kept in `spool.jsonl` and sent later.

## PLC and MW generator (passive capture)
LabVIEW already reads the PLC (`192.168.0.1:502`, unit 0) and the MW generator (`192.168.0.3:502`, unit 1). Once a minute the
collector listens to that traffic for 2 s with Windows' `pktmon` (Windows 10 / Server 2019 1809 or newer, elevated task) and
reads it in plain Python: set points, actuals, chamber / plenum set, gas inlet pressures (PSIA), MW power and temperatures,
status bits. **It never connects to port 502** (the PLC takes one client, LabVIEW) and writes nothing under `C:\MPCVD\`.
Addresses and the rated MW watts come from `C:\MPCVD\Config\MASTER`; `"rated_kw"` in `config.json` wins. No rating: MW power
is taken from the run log. Generator switched off between runs (no answers, chamber under 5 Torr): power 0. The recipe is
named only when a `.rcp` step asks exactly the PLC's set points; else no name (the set points are still sent).
No `pktmon`, not elevated or no PLC answer: the text logs, as before. Off: `"passive_capture": false`.
`pktmon stop` and `pktmon filter remove` are run each minute, so do not use `pktmon` for anything else on a reactor PC.
**To turn it on, run `install_pe01.ps1` again as administrator**, then `--check` from an administrator window.

## Once for the whole app (owner)
1. Apply migration `0187_telemetry.sql` (GitHub → Actions → "Apply migrations to Neon").
2. Supabase → Authentication → Users → **Add user**: e.g. `telemetry@pearllgd.com`, a long random password, "Auto confirm".
   Do **not** add it as a device or a person: it can then read nothing, it only carries the signed token Neon asks for.
3. Make the server key: `openssl rand -hex 32`.
4. Cloudflare → Worker **pearl-cvd** → Settings → Variables and Secrets, type **Secret**:
   `TELEMETRY_SERVER_KEY` (step 3), `TELEMETRY_DB_EMAIL`, `TELEMETRY_DB_PASSWORD` (step 2).
5. Neon SQL editor: `select public.telemetry_set_server_key('<the key of step 3>');`

## On each reactor PC
1. Install Python 3 (tick "Add python.exe to PATH"). Turn on Windows automatic time: the app judges "Live" by the log's time.
2. Copy this folder to the PC and run `powershell -ExecutionPolicy Bypass -File .\install_pe01.ps1`
   (another machine: add `-Machine PE07`). It makes `C:\PearlCollector`, a new token and a task that starts at log-on.
3. Run the printed `telemetry_register_key` line in the Neon SQL editor.

The task runs while that Windows user is logged on: if the PC restarts to the log-on screen, nothing is sent until someone logs on.

## Checking
- `venv\Scripts\python.exe collector.py --check` prints the run file, the last reading and alarms; sends nothing.
- `collector.log`: `401 BAD_TOKEN` = step 3 not done; `503` = a Worker secret or step 5 missing; `502` = see the Worker log.
- `rejected.jsonl` = payloads the server will never accept (should stay absent).
- Stop: `Unregister-ScheduledTask PearlCollector-PE01`. Cut a PC off from the server side:
  `delete from machine_telemetry_keys where machine_id = (select id from machines where code = 'PE01');`

## Tests
`python -m unittest -v` in this folder.
