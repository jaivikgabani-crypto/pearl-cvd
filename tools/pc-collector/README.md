# Reactor PC collector (live telemetry, PE01 pilot)

Reads `C:\MPCVD\Data` (read only, never locks LabVIEW) and posts to `app.pearllgd.com/api/telemetry/ingest`.
Every minute: new alarm lines and the run log's new rows (per-minute avg / min / max and the latest values).
The per-minute values include the water flows and temperatures from every log row, so the hourly min / max in the app keep short
dips and spikes. A PC installed before 29-12-2026 sends only the latest water reading: run `install_pe01.ps1` again on it to update.
The log as known has no set point columns (`--check` prints the column names: look there on each new reactor).
With nothing new, an empty post every 5 minutes says the PC is there (an alarm's "active for" time runs on it).
Recipes (needs migration `0198`): every `.rcp` in `C:\MPCVD\Part A Recipe` is read (read only, again when a file changes) and
the live gases, pressure and power are matched against every step and the pressure / power ramps between steps. The app gets the
recipe's name and the gas set points there; everyone sees the name and each gas's % from its set point, the CH4 / N2 / CO2 / Ar
numbers only an unlocked Owner. `k1 / m1` = two recipes fit equally. Plasma off (forward power under 50 W) = no recipe. Plasma
on always names one, so a far-off gas shows as an Alert: when nothing matches, the run's last matched recipe while pressure and
power still fit it, else the nearest step. LabVIEW may leave old bytes after a shorter `.rcp`; they are ignored.
Another folder: add `"recipe_dir"` to `config.json`. To update a PC, run `install_pe01.ps1` again.
A run file of 50 MB or more is read every 5 minutes. No internet: kept in `spool.jsonl` and sent later.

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
