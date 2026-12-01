# Kodllin Rescue Backup (Phase 0)

Copies **all** Kodllin data (as raw JSON) and **all photos** to your PC, before the expired Kodllin server shuts down.

- **Read-only.** It only reads. It sends GET requests, and any POST request stays switched off unless you turn it on yourself.
- **Your token is never saved.** It is asked for when the tool starts and kept only in memory.
- **Safe to stop and re-run.** Finished files are skipped, so it carries on where it stopped.

Time needed: about 20 minutes of clicking, then the download runs on its own (likely 1–3 hours because of the photos).

---

## Step 1. Install Node.js (one time)
Download **Node.js LTS** from https://nodejs.org and install it with the default options.
To check it worked: open **PowerShell** and type:
```
node --version
```
It should show `v18` or higher.

## Step 2. Put this folder on your PC
Copy the `kodllin-backup` folder to `C:\Users\Office\Desktop\JEVIK\kodllin-backup`.
It needs only `backup.mjs`. Keep about **20 GB free** on that drive for photos.

## Step 3. Record Kodllin's screens (this tells the tool where the data is)
1. Open **Chrome** and log in to https://pearl.kodllin.com.
2. Press **F12** and open the **Network** tab. Tick **Preserve log**.
3. Now click through **every screen you use**. On each list screen:
   - set every filter to **All** and the date range to the **widest** possible (from the first day of Kodllin to today),
   - go to **page 2** once.
   Screens to cover:
   - Stock: Purchase List, Moly Stock By Type, Available Moly, Seed Stock By Size, Available Seeds
   - Growing: Growing Batches, Machine Monitor, Machine Image, Pre Process Data, Machine Readings, Checklist Maintenance, Available Chocolates, Available Blocks
   - Process: Issue Transaction, Receive Transaction (and LPHT/Boiling/Polishing if they show anything)
   - Others: Gas Cylinder Entry
   - Monitoring: Hydrogen Generator, RO water, Chiller, Gas, Water Tank, Pump & Filters, Machine Data
   - Reports: **every report**, especially Batch & Chocolate History, Stocks, Process, Stock Transfer, Purchase, History, Machine Shut Down, Machines Down Time, Machine Status History
   - Masters: Process, Check-list, Machine, Division, Stress, Rough Type, Cylinder Type, Consumable, Seed Size, Moly Type, Department, Shift, Reason, Supplier, Employee
4. **Open one record of each kind**: one batch, one machine job (end job details), one chocolate, one block, one seed, one purchase, one issue and one receive transaction, one checklist.
5. **Open 3–4 photos** (a plotting photo, a result photo, a block B(n) photo, a seed S(n) photo).
6. In the Network tab, click the **download arrow (Export HAR)** or right-click a request → **Save all as HAR**. Save it as `kodllin.har` inside the `kodllin-backup` folder.

## Step 4. Find the endpoints
In PowerShell:
```
cd C:\Users\Office\Desktop\JEVIK\kodllin-backup
```
```
node backup.mjs discover kodllin.har
```
This creates **`endpoints.json`**. Then **delete `kodllin.har`**, because it contains your login.

**➜ Send `endpoints.json` to Claude before Step 5.** It holds no password or token. Claude will check that every Kodllin table is covered, and match each one to the expected counts.

## Step 5. Get your token
In Chrome on pearl.kodllin.com, press **F12** and open **Console**. Type this and press Enter:
```
localStorage.getItem('id_token')
```
Copy the long text it shows, without the quotes. Don't share it with anyone or paste it in any chat.

## Step 6. Run the backup
```
node backup.mjs run
```
Paste the token when asked (right-click to paste; it shows as `****`) and press Enter.

- If it stops with **"401 / token expired"**: log in to Kodllin again, copy a fresh token (Step 5), and run the same command again. It continues where it stopped.
- If only photos failed, run `node backup.mjs photos` to retry just the photos.

## Step 7. Check and copy
At the end it prints a **SUMMARY** of record counts for each table, plus photos saved and missing. **Send that summary to Claude** to compare with the expected counts (334 batches, ~1,570 jobs, 526 chocolates, 3,463 blocks, 3,644 seeds…).

Then make **two copies** of the `raw` folder:
1. an external hard disk or pen drive kept in the office,
2. Google Drive (or another cloud folder).

The `raw` folder is the full history of Kodllin. The new Pearl CVD app will import from these files, so it no longer needs the Kodllin server.

---

### Commands
| Command | What it does |
|---|---|
| `node backup.mjs discover kodllin.har` | Reads the screen recording and writes `endpoints.json` |
| `node backup.mjs run` | Downloads all data, then all photos |
| `node backup.mjs photos` | Downloads only photos that are still missing |
| `node backup.mjs summary` | Prints the counts again |

Settings in `endpoints.json` (normally leave them as they are): `perPage` rows per request, `concurrency` parallel downloads, `delayMs` pause between requests (keeps the load on Kodllin light).
