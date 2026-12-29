#!/usr/bin/env python3
"""Pearl CVD reactor PC collector (owner 28-12-2026). Reads C:\\MPCVD\\Data READ ONLY and posts readings and alarms to the app.

Run log: [uint32 BE N][N pairs of BE float64 (real, imag)] = FFT of (tab-separated ASCII log * 4). The text is real, so the
spectrum is conjugate-symmetric and the first N//2+1 pairs are enough: irfft, divide by 4, round.
Alam_logs: "28-Dec-26<TAB>11:16:22 AM<TAB>msg,msg," newest at the top, India time.

Usage: python collector.py [--config config.json] [--once] [--check]
Needs only numpy. No secret is kept in this file: machine, address and token come from config.json (outside git)."""
import argparse
import json
import logging
import logging.handlers
import os
import struct
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

import numpy as np

LABVIEW_EPOCH = 2082844800  # seconds from 1904-01-01 to 1970-01-01, UTC
IST = timezone(timedelta(hours=5, minutes=30))
SLOW_BYTES = 50 * 1024 * 1024  # a run file this big is read every 5 min instead of every minute
BACKFILL_S = 6 * 3600          # after a pause, at most this much of the log is sent
FIRST_S = 600                  # a file seen for the first time: its last 10 minutes
SPOOL_MAX = 3000               # payloads kept while the internet is down (about 2 days)
BEAT_S = 300                   # nothing new for this long: an empty post says the PC is still there (an alarm's clock runs on it)
MAX_ALARMS = 200
MONTHS = {m: i for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split(), 1)}

# app key -> column name in the log header (compared trimmed and in lower case: "Rotary Pump " has a trailing space)
CORE = {"temperature_c": "temperature", "fp_w": "fp", "rp_w": "rp", "pres_chamber_torr": "pres. chamber",
        "pres_plenum_torr": "pres. plenum", "tpr270_torr": "tpr270", "h2": "h2", "ch4": "ch4", "n2": "n2", "co2": "co2",
        "ar": "ar", "cda_bar": "cda air pressure"}
WATER = {"chamber_flow": "chamber water flow", "stage_flow": "stage water flow", "mw_flow": "mw water flow",
         "stage_out_c": "stage out water temp.", "mw_head_c": "mw head temp.", "mw_head_in_c": "mw head in water temp.",
         "mw_head_out_c": "mw head out water temp.", "cpu_in_c": "mw cpu in water temp.", "cpu_out_c": "mw cpu out water temp."}
log = logging.getLogger("collector")


class Unreadable(Exception):
    """not a run log, or caught half written: try again later"""


# ── reading files without ever getting in LabVIEW's way ─────────────────────────────────────────────────
def open_shared(path):
    """read-only; on Windows also let others write, rename and delete the file while it is open"""
    if os.name != "nt":
        return open(path, "rb")
    import ctypes
    import msvcrt
    from ctypes import wintypes
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.CreateFileW.restype = wintypes.HANDLE
    k32.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    h = k32.CreateFileW(str(path), 0x80000000, 0x1 | 0x2 | 0x4, None, 3, 0x80, None)  # read; share read/write/delete; open existing
    if h == wintypes.HANDLE(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    return os.fdopen(msvcrt.open_osfhandle(h, os.O_RDONLY | os.O_BINARY), "rb")


def decode_spectrum(data, n):
    """the first n//2+1 complex pairs (bytes) -> the log text"""
    half = n // 2 + 1
    a = np.frombuffer(data, dtype=">f8", count=half * 2).astype(np.float64)
    x = np.fft.irfft(a[0::2] + 1j * a[1::2], n=n) / 4.0
    r = np.rint(x)
    # one torn or wrong byte anywhere spreads over the whole text, so a bad read never looks like whole characters
    if not np.all(np.isfinite(x)) or np.max(np.abs(x - r)) > 0.2 or r.min() < 0 or r.max() > 255:
        raise Unreadable("values are not text: half-written file or not a run log")
    return r.astype(np.uint8).tobytes().decode("latin-1")


def read_run(path):
    """-> (text, size); reads only the half that is needed"""
    with open_shared(path) as f:
        before = os.fstat(f.fileno())
        head = f.read(4)
        if len(head) < 4:
            raise Unreadable("empty")
        n = struct.unpack(">I", head)[0]
        if n < 2 or before.st_size != 4 + 16 * n:
            raise Unreadable("size does not match its header (N=%d, size=%d)" % (n, before.st_size))
        data = f.read((n // 2 + 1) * 16)
        after = os.fstat(f.fileno())
    if len(data) != (n // 2 + 1) * 16 or after.st_size != before.st_size or after.st_mtime_ns != before.st_mtime_ns:
        raise Unreadable("changed while it was read")
    return decode_spectrum(data, n), before.st_size


def find_run_file(data_dir):
    """the run log written last; "Online", Alam_logs, _ metadata, ._ files and anything with an extension are not runs"""
    best, when = None, 0.0
    with os.scandir(data_dir) as it:
        for e in it:
            low = e.name.lower()
            if low.startswith(("_", ".", "online", "alam")) or os.path.splitext(e.name)[1] or not e.is_file():
                continue
            m = e.stat().st_mtime
            if m > when:
                best, when = e.path, m
    return best


# ── the log text ────────────────────────────────────────────────────────────────────────────────────────
def num(s):
    try:
        v = float(s)
    except (TypeError, ValueError):
        return None
    return v if v == v and abs(v) != float("inf") else None


def iso(unix):
    return datetime.fromtimestamp(unix, timezone.utc).isoformat().replace("+00:00", "Z")


def header_of(lines):
    head = next((i for i, l in enumerate(lines) if l.lower().startswith("serial no")), None)
    if head is None:
        raise Unreadable("no header line")
    return head


def column_names(text):
    """the header of the run log as LabVIEW wrote it"""
    lines = text.splitlines()
    return [c.strip() for c in lines[header_of(lines)].rstrip("\t").split("\t")]


def parse_log(text):
    """-> rows [{serial, t (unix seconds), col: {name: text}}] in file order; a cut last line is left out"""
    lines = text.splitlines()
    head = header_of(lines)
    names = [c.lower() for c in column_names(text)]
    rows = []
    for line in lines[head + 1:]:
        cells = line.split("\t")
        if len(cells) < len(names):
            continue
        col = dict(zip(names, (c.strip() for c in cells)))
        serial, stamp = num(col.get("serial no.")), num(col.get("time stamp"))
        if serial is None or stamp is None:
            continue
        rows.append({"serial": int(serial), "t": stamp - LABVIEW_EPOCH, "col": col})
    return rows


def values(row):
    return {k: num(row["col"].get(c)) for k, c in CORE.items()}


def water_of(row):
    return {k: num(row["col"].get(c)) for k, c in WATER.items() if num(row["col"].get(c)) is not None}


def sample_of(row):
    col = row["col"]
    out = {"at": iso(row["t"]), "serial": row["serial"], **values(row)}
    valves = {}
    for i in range(1, 10):
        v = col.get("v%d status" % i)
        if v not in (None, ""):
            valves["V%d" % i] = num(v) if num(v) is not None else v
    out["valves"] = valves
    out["rotary_pump"] = col.get("rotary pump")
    out["water"] = water_of(row)
    return out


def points_of(rows, step):
    """per `step` seconds: how many rows and [avg, min, max, n] of every value, water flows and temperatures included
    (every row of the log, so a dip of a few seconds stays in the hourly min / max for good)"""
    buckets = {}
    for r in rows:
        buckets.setdefault(int(r["t"] // step) * step, []).append(r)
    out = []
    for at, rs in sorted(buckets.items()):
        vals = [values(r) for r in rs]
        every = [{**v, **water_of(r)} for r, v in zip(rs, vals)]
        stats = {}
        for k in [*CORE, *WATER]:
            xs = [v[k] for v in every if v.get(k) is not None]
            if xs:
                stats[k] = [round(sum(xs) / len(xs), 4), min(xs), max(xs), len(xs)]
        out.append({"at": iso(at), "n": len(rs), "first_serial": min(r["serial"] for r in rs),
                    "last_serial": max(r["serial"] for r in rs), "stats": stats, "latest": vals[-1]})
    return out


def new_rows(rows, last_serial):
    """rows not sent yet; a file that restarted its numbering (or a new one) sends only its recent part"""
    if not rows:
        return []
    newest = rows[-1]["t"]
    if last_serial is None or rows[-1]["serial"] < last_serial:
        return [r for r in rows if r["t"] > newest - FIRST_S]
    return [r for r in rows if r["serial"] > last_serial and r["t"] > newest - BACKFILL_S]


# ── alarms ──────────────────────────────────────────────────────────────────────────────────────────────
def alarm_time(date, clock):
    d, mon, y = date.strip().split("-")
    hms, ap = clock.strip().split()
    h, m, s = (int(x) for x in hms.split(":"))
    h = h % 12 + (12 if ap.upper() == "PM" else 0)
    return datetime(2000 + int(y) % 100, MONTHS[mon[:3].lower()], int(d), h, m, s, tzinfo=IST)


def parse_alarms(lines, since):
    """newest first in, stops at the first line older than `since` (unix seconds) -> [(unix, message)] newest first"""
    out = []
    for line in lines:
        cells = line.strip("\r\n").split("\t")
        if len(cells) < 3:
            continue
        try:
            t = alarm_time(cells[0], cells[1]).timestamp()
        except (ValueError, KeyError):
            continue
        if t < since:
            break
        msg = "\t".join(cells[2:]).strip()
        if msg:
            out.append((t, msg))
    return out


def alarm_files(data_dir):
    p = os.path.join(data_dir, "Alam_logs")  # spelled like that on the reactor PC
    if os.path.isfile(p):
        return [p]
    if os.path.isdir(p):
        files = [e.path for e in os.scandir(p) if e.is_file() and not e.name.startswith(".")]
        return sorted(files, key=os.path.getmtime)[-2:]
    return []


def new_alarms(data_dir, state, now):
    """alarm lines not sent yet, oldest first; moves the state on"""
    last = state.get("alarm_t")
    since = last if last is not None else now - 48 * 3600
    found = []
    for path in alarm_files(data_dir):
        with open_shared(path) as f:
            text = f.read(2 * 1024 * 1024).decode("latin-1")  # newest are on top
        found += parse_alarms(text.splitlines(), since)
    seen = set(state.get("alarm_seen", []))
    # oldest first; lines of the same second stay in the log's own order (it is newest on top)
    fresh = sorted(dict.fromkeys((t, m) for t, m in reversed(found) if not (t == last and m in seen)), key=lambda x: x[0])
    if last is None:
        fresh = fresh[-MAX_ALARMS:]
    if fresh:
        top = fresh[-1][0]
        state["alarm_seen"] = sorted({m for t, m in fresh if t == top} | (seen if top == last else set()))
        state["alarm_t"] = top
    return [{"at": iso(t), "message": m, "cleared": m.lower().startswith("no alarm")} for t, m in fresh]


# ── state, queue, sending ───────────────────────────────────────────────────────────────────────────────
def load_json(path, default):
    try:
        with open(path, encoding="utf-8-sig") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_atomic(path, text):
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        f.write(text)
        f.flush()
        os.fsync(f.fileno())
    os.replace(path + ".tmp", path)


def spool_read(path):
    try:
        with open(path, encoding="utf-8") as f:
            return [l for l in f.read().split("\n") if l]
    except OSError:
        return []


def spool_write(path, lines):
    write_atomic(path, "".join(l + "\n" for l in lines[-SPOOL_MAX:]))


def post(cfg, body):
    """-> (http status, 0 when the server was not reached; answer text)"""
    req = urllib.request.Request(cfg["api_url"], data=body.encode("utf-8"), method="POST", headers={
        "Authorization": "Bearer " + cfg["token"], "Content-Type": "application/json", "User-Agent": "pearl-collector/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            check_clock(r.headers.get("Date"))
            return r.status, r.read(2000).decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read(500).decode("utf-8", "replace")
    except Exception as e:  # no network, DNS, TLS, time-out
        return 0, str(e)


def check_clock(date_header):
    try:
        drift = abs(time.time() - parsedate_to_datetime(date_header).timestamp())
    except (TypeError, ValueError):
        return
    if drift > 120:
        log.warning("this PC's clock is %d s off: turn on automatic time, or the app will show the data as old", drift)


def flush(cfg, spool, send=post):
    """send the queue oldest first; stops at the first failure that may pass, drops what can never be accepted"""
    lines = spool_read(spool)
    done = 0
    for line in lines:
        status, text = send(cfg, line)
        if 200 <= status < 300:
            done += 1
        elif status in (400, 413):
            log.error("the server refused one payload for good (%s %s); moved to rejected.jsonl", status, text)
            with open(os.path.join(os.path.dirname(spool), "rejected.jsonl"), "a", encoding="utf-8") as f:
                f.write(line + "\n")
            done += 1
        else:
            log.warning("not sent (%s %s); %d waiting", status or "offline", text[:200], len(lines) - done)
            break
    if done:
        spool_write(spool, lines[done:])
    return done


class Collector:
    def __init__(self, cfg, home):
        self.cfg = cfg
        self.state_path = os.path.join(home, "state.json")
        self.spool = os.path.join(home, "spool.jsonl")
        self.state = load_json(self.state_path, {})
        self.run_due = 0.0
        self.beat = 0.0

    def run_part(self, now):
        """the run file's news: {source_file, interval_s, sample, points} or None"""
        path = find_run_file(self.cfg["data_dir"])
        if not path:
            return None
        st = os.stat(path)
        name = os.path.basename(path)
        step = 300 if st.st_size >= SLOW_BYTES else 60
        self.run_due = now + step - 5
        if [name, st.st_size, st.st_mtime_ns] == self.state.get("seen"):
            return None  # nothing written since the last look
        for attempt in range(3):
            try:
                text, size = read_run(path)
                rows = parse_log(text)
                break
            except (Unreadable, OSError) as e:
                if attempt == 2:
                    log.warning("%s: %s", name, e)
                    self.run_due = 0  # look again next minute
                    return None
                time.sleep(0.7)
        last = self.state.get("last_serial") if self.state.get("source_file") == name else None
        fresh = new_rows(rows, last)
        self.state["seen"] = [name, st.st_size, st.st_mtime_ns]
        if not fresh:
            return None
        self.state["source_file"], self.state["last_serial"] = name, fresh[-1]["serial"]
        return {"source_file": name, "interval_s": step, "sample": sample_of(fresh[-1]), "points": points_of(fresh, step)}

    def tick(self, now=None, send=post):
        now = now or time.time()
        payload = {"v": 1, "machine": self.cfg["machine"]}
        alarms = []
        try:
            alarms = new_alarms(self.cfg["data_dir"], self.state, now)
        except OSError as e:
            log.warning("Alam_logs: %s", e)
        run = None
        if now >= self.run_due:
            try:
                run = self.run_part(now)
            except OSError as e:
                log.warning("data folder: %s", e)
        if run:
            payload.update(run)
        if run or alarms:
            queue = spool_read(self.spool)
            chunks = [alarms[i:i + MAX_ALARMS] for i in range(0, len(alarms), MAX_ALARMS)] or [[]]
            for i, chunk in enumerate(chunks):
                body = dict(payload) if i == len(chunks) - 1 else {"v": 1, "machine": self.cfg["machine"]}
                body["alarms"] = chunk
                queue.append(json.dumps(body, separators=(",", ":")))
            # queued on disk before the position moves on: a crash here sends twice (the server ignores it), never loses
            spool_write(self.spool, queue)
            write_atomic(self.state_path, json.dumps(self.state))
        sent = flush(self.cfg, self.spool, send)
        if run or alarms or sent:
            self.beat = now
        elif now - self.beat >= BEAT_S and not spool_read(self.spool):
            send(self.cfg, json.dumps({"v": 1, "machine": self.cfg["machine"]}))  # never queued: an old "I am here" says nothing
            self.beat = now
        return sent


def lower_priority():
    if os.name == "nt":
        import ctypes
        k32 = ctypes.windll.kernel32
        k32.GetCurrentProcess.restype = ctypes.c_void_p
        k32.SetPriorityClass.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        k32.SetPriorityClass(k32.GetCurrentProcess(), 0x00004000)  # below normal
    else:
        os.nice(10)


def main(argv=None):
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default=os.path.join(here, "config.json"))
    ap.add_argument("--once", action="store_true", help="one look, send, exit")
    ap.add_argument("--check", action="store_true", help="read the files and print what would be sent; sends nothing")
    args = ap.parse_args(argv)
    cfg = load_json(args.config, None)
    if not cfg or not all(cfg.get(k) for k in ("machine", "api_url", "token")):
        sys.exit("config.json is missing or incomplete (see config.example.json): %s" % args.config)
    if not cfg["api_url"].startswith("https://") and not cfg["api_url"].startswith("http://localhost"):
        sys.exit("api_url must start with https://")
    cfg.setdefault("data_dir", r"C:\MPCVD\Data")
    home = os.path.dirname(os.path.abspath(args.config))
    handlers = [logging.handlers.RotatingFileHandler(os.path.join(home, "collector.log"), maxBytes=1_000_000, backupCount=2, encoding="utf-8")]
    if sys.stderr:  # pythonw has none
        handlers.append(logging.StreamHandler())
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", handlers=handlers)
    lower_priority()
    if args.check:
        path = find_run_file(cfg["data_dir"])
        print("run file:", path)
        if path:
            text = read_run(path)[0]
            rows = parse_log(text)
            print("columns:", " | ".join(column_names(text)))   # what the log really holds (set points are not in it as far as known)
            print("rows:", len(rows), "\nlast reading:", json.dumps(sample_of(rows[-1]), indent=2) if rows else None)
        print("alarm lines (48 h):", json.dumps(new_alarms(cfg["data_dir"], {}, time.time())[-5:], indent=2))
        return
    c = Collector(cfg, home)
    log.info("started for %s, reading %s", cfg["machine"], cfg["data_dir"])
    while True:
        started = time.time()
        try:
            c.tick()
        except Exception:  # never stop for one bad minute
            log.exception("tick failed")
        if args.once:
            return
        time.sleep(max(5.0, 60.0 - (time.time() - started)))


if __name__ == "__main__":
    main()
