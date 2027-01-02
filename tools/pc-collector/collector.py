#!/usr/bin/env python3
"""Pearl CVD reactor PC collector (owner 28-12-2026). Reads C:\\MPCVD\\Data READ ONLY and posts readings and alarms to the app.

Run log: [uint32 BE N][N pairs of BE float64 (real, imag)] = FFT of (tab-separated ASCII log * 4). The text is real, so the
spectrum is conjugate-symmetric and the first N//2+1 pairs are enough: irfft, divide by 4, round.
Alam_logs: "28-Dec-26<TAB>11:16:22 AM<TAB>msg,msg," newest at the top, India time.
Recipes (owner 29-12-2026): "C:\\MPCVD\\Part A Recipe\\*.rcp", the same FFT format, one step a line:
Step Duration H2 CH4 N2 CO2 Ar Ramp/Rate Pressure Power (tabs). LabVIEW keeps the running recipe's name in memory only, so it
is found by matching the live gases, pressure and power against every step and the ramps between steps. A shorter recipe saved
over a longer one keeps the old bytes at its end: only the first 4 + 16*N bytes of a .rcp count. In a .rcp 0.00 means "leave
as it is" and a negative number (-0.01) means OFF (checked against every recipe on PE02, 31-12-2026).
Online (31-12-2026): "Data\\Online", the same FFT format, no header, written every ~3 s whether or not the operator made a run
file: used only while the run log is standing still.

PLC and MW generator (2027-01-02): LabVIEW already asks the PLC (Siemens S7-1200) and the microwave generator over Modbus TCP
on the cabinet switch. With Windows' own pktmon (needs an elevated task) their answers are LISTENED TO for 2 s a minute and
read here: true set points, actuals, gas inlet pressures, MW power and temperatures, with or without a run file. The PLC takes
ONE Modbus client and that is LabVIEW, so this program never opens a connection to port 502. No pktmon or no PLC answer seen:
the text logs above, as before. Nothing is written under C:\\MPCVD.

Usage: python collector.py [--config config.json] [--once] [--check]
Needs only numpy. No secret is kept in this file: machine, address and token come from config.json (outside git)."""
import argparse
import json
import logging
import logging.handlers
import os
import shutil
import struct
import subprocess
import sys
import tempfile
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
STALE_S = 180                  # a run log not written for this long is standing still: look at Online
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
# Data\Online has no header: its columns by place. 0 = row number, 1 = LabVIEW time; 7 is a second pressure (not the plenum)
ONLINE_COLS = {2: "tpr270", 3: "temperature", 4: "fp", 5: "rp", 6: "pres. chamber", 8: "h2", 9: "ch4", 10: "n2", 11: "co2", 12: "ar"}
log = logging.getLogger("collector")

# ── Modbus TCP seen on the cabinet switch (never asked for: LabVIEW asks, we listen) ────────────────────
MODBUS_PORT = 502
PLC_IP, MW_IP = "192.168.0.1", "192.168.0.3"
PLC_UNIT, MW_UNIT = 0, 1
CAPTURE_S = 2.0
IDLE_TORR = 5.0            # below this the chamber is not holding a plasma: a silent MW generator is switched off
# PLC holding registers from 0, each value a Float32 big endian (ABCD) in two registers: name -> first register
PLC_FLOATS = {"h2_sp": 0, "ch4_sp": 2, "n2_sp": 4, "co2_sp": 6, "ar_sp": 8, "pres_chamber_sp": 10, "pres_plenum_sp": 12,
              "h2": 14, "ch4": 16, "n2": 18, "co2": 20, "ar": 22, "pres_chamber_torr": 24, "pres_plenum_torr": 26,
              "h2_inlet_psia": 28, "ch4_inlet_psia": 30, "n2_inlet_psia": 32, "co2_inlet_psia": 34, "ar_inlet_psia": 36,
              "tpr270_v": 38, "cda_bar": 40, "temperature_c": 42, "stage_flow": 44, "stage_out_c": 46, "chamber_flow": 48,
              "mw_flow": 50}
PLC_STATUS = 52            # two registers, the bit mask in the low word
MW_RP, MW_FP, MW_CPU, MW_HEAD, MW_HEAD_WATER = 4224, 4225, 4288, 4289, 4320
PLC_WATER = ("stage_flow", "stage_out_c", "chamber_flow", "mw_flow")
PLC_EXTRA = ("pres_chamber_sp", "pres_plenum_sp", "h2_inlet_psia", "ch4_inlet_psia", "n2_inlet_psia", "co2_inlet_psia",
             "ar_inlet_psia", "status_bitmask")


def pcapng_frames(data):
    """-> Ethernet frames of every Enhanced Packet Block; a cut or unknown block is left out"""
    i, end, links = 0, "<", []
    while i + 12 <= len(data):
        if data[i:i + 4] == b"\x0a\x0d\x0d\x0a":  # section header: says the byte order
            end, links = ("<" if data[i + 8:i + 12] == b"\x4d\x3c\x2b\x1a" else ">"), []
        kind, size = struct.unpack_from(end + "II", data, i)
        if size < 12 or size % 4 or i + size > len(data):
            return
        body = data[i + 8:i + size - 4]
        if kind == 1 and len(body) >= 2:
            links.append(struct.unpack_from(end + "H", body)[0])
        elif kind == 6 and len(body) >= 20:
            iface, _, _, got, _ = struct.unpack_from(end + "IIIII", body)
            if (links[iface] if iface < len(links) else 1) == 1:  # Ethernet
                yield body[20:20 + got]
        i += size


def tcp_of(frame):
    """Ethernet / IPv4 / TCP -> (src, sport, dst, dport, seq, payload) or None"""
    if len(frame) < 14:
        return None
    at, kind = 14, struct.unpack_from(">H", frame, 12)[0]
    if kind == 0x8100 and len(frame) >= 18:
        at, kind = 18, struct.unpack_from(">H", frame, 16)[0]
    if kind != 0x0800 or len(frame) < at + 20:
        return None
    ihl, total, proto = (frame[at] & 15) * 4, struct.unpack_from(">H", frame, at + 2)[0], frame[at + 9]
    if proto != 6 or frame[at] >> 4 != 4:
        return None
    end = at + total if total else len(frame)  # 0 = left to the network card; else this cuts Ethernet padding
    t = at + ihl
    if len(frame) < t + 20:
        return None
    sport, dport, seq = struct.unpack_from(">HHI", frame, t)
    src, dst = (".".join(map(str, frame[at + o:at + o + 4])) for o in (12, 16))
    return src, sport, dst, dport, seq, frame[t + (frame[t + 12] >> 4) * 4:end]


def modbus_registers(data):
    """a capture -> {(server ip, unit): {register: value}} from FC03 question / answer pairs; the newest answer wins.
    An answer does not say which registers it holds, so one whose question was not captured is left out."""
    asked, seen, out = {}, set(), {}
    for frame in pcapng_frames(data):
        p = tcp_of(frame)
        if not p:
            continue
        src, sport, dst, dport, seq, body = p
        if MODBUS_PORT not in (sport, dport):
            continue
        i = 0
        while i + 8 <= len(body):
            tx, proto, length, unit, fc = struct.unpack_from(">HHHBB", body, i)
            if proto != 0 or length < 2 or i + 6 + length > len(body):
                break
            pdu = body[i + 8:i + 6 + length]
            i += 6 + length
            key = (src, seq, tx, dst)  # the same packet seen going in and out of a network part
            if key in seen or fc != 3:
                continue
            if dport == MODBUS_PORT and len(pdu) == 4:
                asked[(src, sport, dst, tx, unit)] = struct.unpack(">HH", pdu)
            elif sport == MODBUS_PORT and pdu:
                q = asked.pop((dst, dport, src, tx, unit), None)
                if not q or pdu[0] != q[1] * 2 or len(pdu) != 1 + pdu[0]:
                    continue
                regs = struct.unpack(">%dH" % q[1], pdu[1:])
                out.setdefault((src, unit), {}).update((q[0] + k, v) for k, v in enumerate(regs))
            else:
                continue
            seen.add(key)
    return out


def float_at(regs, n):
    if n not in regs or n + 1 not in regs:
        return None
    v = struct.unpack(">f", struct.pack(">HH", regs[n], regs[n + 1]))[0]
    return round(v, 4) if v == v and abs(v) < 1e7 else None


def tpr270_torr(volts):
    """the gauge's signal (V) -> Torr"""
    return None if volts is None or not 0 < volts <= 11 else float("%.4g" % (10 ** (volts - 5.5) / 1.33322))


def plc_values(regs):
    out = {k: float_at(regs, n) for k, n in PLC_FLOATS.items()}
    out = {k: v for k, v in out.items() if v is not None}
    t = tpr270_torr(out.pop("tpr270_v", None))
    if t is not None:
        out["tpr270_torr"] = t
    lo, hi = regs.get(PLC_STATUS + 1), regs.get(PLC_STATUS)
    if lo is not None:
        out["status_bitmask"] = lo or hi or 0
    return out


def mw_values(regs, rated_w):
    """MW generator (HMS Anybus): power as a share of the rating in thousandths, temperatures two to a register"""
    out = {}
    for k, n in (("rp_w", MW_RP), ("fp_w", MW_FP)):
        if rated_w and n in regs and regs[n] <= 1100:
            out[k] = round(regs[n] / 1000.0 * rated_w, 1)
    if MW_CPU in regs:
        out["cpu_in_c"], out["cpu_out_c"] = regs[MW_CPU] >> 8, regs[MW_CPU] & 255
    if MW_HEAD in regs:
        out["mw_head_c"] = regs[MW_HEAD] & 255
    if MW_HEAD_WATER in regs:
        out["mw_head_in_c"], out["mw_head_out_c"] = regs[MW_HEAD_WATER] >> 8, regs[MW_HEAD_WATER] & 255
    return out


def reactor_config(cfg):
    """IP addresses and rated MW watts from LabVIEW's MASTER file (one tab separated line, read only); config.json's
    rated_kw wins; no file or a value that cannot be right = the defaults, and no rating"""
    out = {"plc_ip": PLC_IP, "mw_ip": MW_IP, "rated_w": None}
    try:
        with open_shared(cfg.get("master_path") or r"C:\MPCVD\Config\MASTER") as f:
            cells = [c.strip() for c in f.read(65536).decode("latin-1").splitlines()[0].split("\t")]
    except (OSError, IndexError):
        cells = []
    for key, col in (("mw_ip", 1), ("plc_ip", 3)):
        parts = cells[col].split(".") if len(cells) > col else []
        if len(parts) == 4 and all(x.isdigit() and int(x) < 256 for x in parts):
            out[key] = cells[col]
    rated = num(cells[18]) if len(cells) > 18 else None
    own = num(cfg.get("rated_kw"))
    if own is not None and 1 <= own <= 100:
        rated = own * 1000
    out["rated_w"] = rated if rated is not None and 1000 <= rated <= 100000 else None
    return out


def pktmon_capture(seconds=CAPTURE_S, run=None, sleep=time.sleep, workdir=None):
    """listen to TCP 502 for a moment with Windows' pktmon -> pcapng bytes, None = not possible here.
    Filters, the session and both temporary files are removed whatever happens."""
    if run is None:
        if os.name != "nt":
            return None

        def run(args):
            exe = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "pktmon.exe")  # never one found on PATH
            return subprocess.run([exe] + args, capture_output=True, timeout=30, creationflags=0x08000000).returncode

    def quiet(args):
        try:
            return run(args)
        except (OSError, subprocess.SubprocessError):
            return -1
    tmp = tempfile.mkdtemp(prefix="pearl-pm-", dir=workdir)
    etl, pcap = os.path.join(tmp, "c.etl"), os.path.join(tmp, "c.pcapng")
    try:
        quiet(["stop"])
        quiet(["filter", "remove"])
        if quiet(["filter", "add", "PearlModbus", "-t", "TCP", "-p", str(MODBUS_PORT)]) != 0:
            return None  # not there, or not elevated. Never capture without the filter
        # the whole packet (the default keeps 128 bytes, an answer is about 200). Newer Windows, then 1809's words
        if all(quiet(a) != 0 for a in (["start", "--capture", "--comp", "nics", "--pkt-size", "0", "--file-name", etl],
                                       ["start", "--capture", "--pkt-size", "0", "--file-name", etl],
                                       ["start", "--etw", "-p", "0", "-f", etl])):
            return None
        sleep(seconds)
        quiet(["stop"])
        if quiet(["etl2pcap", etl, "--out", pcap]) != 0 and quiet(["pcapng", etl, "-o", pcap]) != 0:
            return None
        with open(pcap, "rb") as f:
            return f.read(20 * 1024 * 1024)
    except OSError:
        return None
    finally:
        quiet(["stop"])
        quiet(["filter", "remove"])
        shutil.rmtree(tmp, ignore_errors=True)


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


def read_run(path, trailing=False):
    """-> (text, size); reads only the half that is needed. trailing: bytes past the header's N are left over, not an error"""
    with open_shared(path) as f:
        before = os.fstat(f.fileno())
        head = f.read(4)
        if len(head) < 4:
            raise Unreadable("empty")
        n = struct.unpack(">I", head)[0]
        need = 4 + 16 * n
        if n < 2 or before.st_size < need or (before.st_size > need and not trailing):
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


# ── which recipe is running ─────────────────────────────────────────────────────────────────────────────
GASES = ("h2", "ch4", "n2", "co2", "ar")
DOPANTS = GASES[1:]
FIELDS = GASES + ("pressure", "power")
OFF_SCCM = {"h2": 5.0, "ch4": 0.5, "n2": 0.5, "co2": 0.5, "ar": 0.5}  # below this a gas is off (an idle MFC reads a little)
OFF_RECIPE = 5.0 / 100     # a gas further than this from its set point is the "bad" one (the app's Alert)
PROCESS_TOL = 10.0 / 100   # pressure and power must be this close: they say which step it is
ANCHOR_TOL = 25.0 / 100    # an overlay has no pressure or power: at least one of its gases must be about where it asks
OVER_MAX = 1.5             # a bad gas reading more than this times its set point is not a match
PLASMA_W = 50.0            # forward power from this on = plasma on (the same as 0200's run signals)
RAMP_COST = 0.02           # a step that fits about as well as a point on a ramp is the likelier of the two
TIE = 0.005                # closer together than this = equally good


def parse_recipe(text):
    """-> [{h2, ch4, n2, co2, ar, pressure, power}] per step; a heading or a cut line is left out.
    A negative cell is OFF (0.0). A cell of 0.00 leaves the value as the step before left it; None = this .rcp never sets it."""
    steps, now = [], dict.fromkeys(FIELDS)
    for line in text.splitlines():
        cells = [x.strip() for x in line.split("\t")]
        if len(cells) < 10:
            continue
        v = [num(x) for x in cells[2:7] + cells[8:10]]
        if any(x is None for x in v):
            continue
        for k, x in zip(FIELDS, v):
            if x < 0:
                now[k] = 0.0
            elif x > 0:
                now[k] = x * 1000 if k == "power" and x < 100 else x  # written in kW: the log's power is W
        steps.append(dict(now))
    return steps


def is_full(steps):
    """a whole process (it sets pressure or power), not an overlay that only changes gases on top of what is running"""
    return any(s["pressure"] is not None or s["power"] is not None for s in steps)


def off_limits(recipes):
    """per gas: below this the gas is off; never above half the smallest set point any recipe asks"""
    out = {}
    for g in GASES:
        small = [s[g] for steps in recipes.values() for s in steps if s[g]]
        out[g] = min([OFF_SCCM[g]] + [x / 2 for x in small])
    return out


def rel_error(actual, sp, zero):
    """how far from the set point, as a share of it; a set point of 0 wants a reading under `zero`"""
    if sp > 0:
        return abs(actual - sp) / sp
    return 0.0 if abs(actual) < zero else 1.0


def compare(live, step, off):
    """one reading against one set of set points; only what the step sets is judged
    -> {fits (pressure and power), over, unset (dopants flowing that it says nothing about), tier, bad, anchored, distance}"""
    r = {"fits": True, "over": False, "unset": 0, "tier": 0, "bad": 0, "anchored": False, "distance": 0.0}
    for k, zero in (("pressure", 2), ("power", 100)):
        if step[k] is None:
            continue
        e = rel_error(live[k], step[k], zero)
        r["fits"] = r["fits"] and e <= PROCESS_TOL
        r["distance"] += e
    for g in GASES:
        a, sp = live[g], step[g]
        on = a >= off[g]
        if sp is None:
            r["unset"] += on and g in DOPANTS
            continue
        e = rel_error(a, sp, off[g])
        if on and sp <= 0:
            r["tier"] = 2  # asked off but flowing: a stuck or leaking MFC
            r["bad"] += 1
        elif sp > 0 and not on:
            r["tier"] = max(r["tier"], 1)  # asked but not flowing: a shut or clogged MFC
            r["bad"] += 1
        elif sp > 0:
            r["over"] = r["over"] or a > sp * OVER_MAX
            r["bad"] += e > OFF_RECIPE
            r["anchored"] = r["anchored"] or (g in DOPANTS and e <= ANCHOR_TOL)
        r["distance"] += e
    return r


def points(live, steps):
    """-> [(set points, extra distance)]: every step, and on a pressure or power ramp between two steps the point where the
    reading is now. Only pressure and power place it there, so a drifting gas can never pass as "half way up a ramp", and
    only a value both steps set can ramp."""
    out = [(s, 0.0) for s in steps]
    for a, b in zip(steps, steps[1:]):
        for k in ("pressure", "power"):
            if a[k] is None or b[k] is None or abs(b[k] - a[k]) <= PROCESS_TOL * max(a[k], b[k]):
                continue  # not a ramp
            t = (live[k] - a[k]) / (b[k] - a[k])
            if 0 < t < 1:
                out.append(({x: b[x] if a[x] is None else round(a[x] + t * (b[x] - a[x]), 2) for x in b}, RAMP_COST))
    return out


def detect(live, recipes, memory=None, exact=False):
    """live: {h2, ch4, n2, co2, ar, pressure, power}; recipes: {name: steps}; memory: kept by the caller for one run
    -> None (no recipes, a value missing, plasma off, nothing matches) or {"detected_recipe_name", "<gas>_sp"…}.
    A full recipe matches a step when pressure and power are within 10 %. An overlay matches on its gases alone, one of which
    must be about right; a step that only switches gases off never matches by itself. Either way: at most one thing wrong (a
    bad gas, or a dopant flowing that the step says nothing about) and no gas far over. Best = fewest unexplained dopants,
    then the gas pattern, then fewest bad gases, a full recipe before an overlay, then the recipe that asks for no gas which
    is not flowing, then the closest. Nothing matches = the run's last matched recipe if it can still be the one (full:
    pressure and power fit; overlay: one of its gases still flows), else no answer. Recipes that fit equally well are all
    named; a set point they disagree on, or none of them sets, is not sent.
    exact: the gases given are the PLC's own set points, so not one may differ from what the step asks."""
    memory = {} if memory is None else memory
    if not recipes or any(live.get(k) is None for k in FIELDS):
        return None
    if live["power"] < PLASMA_W:
        memory.clear()
        return None
    off = off_limits(recipes)
    flowing = {g for g in DOPANTS if live[g] >= off[g]}
    matched, held = {}, {}  # name -> (rank, set points)
    for name, steps in recipes.items():
        full = is_full(steps)
        used = {g for s in steps for g in DOPANTS if s[g]}
        for step, cost in points(live, steps):
            asked = {g for g in DOPANTS if step[g]}
            if full and (step["pressure"] is None or step["power"] is None):
                continue  # before the recipe has set its process: nothing to place it by
            r = compare(live, step, off)
            if not r["fits"] or (exact and (r["bad"] or r["tier"])):
                continue
            extra = len(used - flowing - asked)
            rank = (r["unset"], r["tier"], r["bad"], 0 if full else 1, extra, r["distance"] + cost)
            found = []
            if (full or r["anchored"]) and not r["over"] and r["bad"] + r["unset"] <= 1:
                found.append(matched)
            if name in memory.get("names", []) and (full or (asked & flowing if asked else not flowing)):
                found.append(held)
            for best in found:
                if name not in best or rank < best[name][0]:
                    best[name] = (rank, step)
    best = matched or held
    if not best:
        return None
    top = min(rank for rank, _ in best.values())
    tied = sorted(n for n, (rank, _) in best.items() if rank[:-1] == top[:-1] and rank[-1] - top[-1] <= TIE)
    if matched:
        memory["names"] = tied
    out = {"detected_recipe_name": (" / ".join(tied[:3]) + (" / …" if len(tied) > 3 else ""))[:80]}
    for g in GASES:
        sps = {best[n][1][g] for n in tied}
        if len(sps) == 1 and None not in sps:
            out[g + "_sp"] = sps.pop()
    return out


class Recipes:
    """every .rcp in the folder, read only, read again when a file is added, removed or written"""

    def __init__(self, folder):
        self.folder = folder
        self.files = {}  # file name -> ((size, mtime_ns), steps)

    def load(self):
        """-> {recipe name: steps}. A file caught half written keeps what it last said and is tried again."""
        try:
            with os.scandir(self.folder) as it:
                found = {e.name: e for e in it if e.name.lower().endswith(".rcp") and not e.name.startswith(".") and e.is_file()}
        except OSError:
            found = {}
        for name in set(self.files) - set(found):
            del self.files[name]
        for name, e in found.items():
            try:
                st = os.stat(e.path)
                sig = (st.st_size, st.st_mtime_ns)
                if name in self.files and self.files[name][0] == sig:
                    continue
                self.files[name] = (sig, parse_recipe(read_run(e.path, trailing=True)[0]))
                log.info("recipe %s: %d steps", name, len(self.files[name][1]))
            except (Unreadable, OSError) as err:
                log.warning("recipe %s: %s", name, err)
        return {os.path.splitext(n)[0]: steps for n, (_, steps) in self.files.items() if steps}


def detect_plc(sample, recipes, memory=None):
    """the PLC's set points and chamber set point with the power measured: which recipe asks exactly this? Only the name:
    the set points sent are the PLC's. Nothing asks it = no name (a mix of the operator's own)."""
    live = {g: sample.get(g + "_sp") for g in GASES}
    live["pressure"], live["power"] = sample.get("pres_chamber_sp"), sample.get("fp_w")
    name = (detect(live, recipes, memory, exact=True) or {}).get("detected_recipe_name")
    return {"detected_recipe_name": name} if name else {}


def plc_sample(plc, mw, logged, at):
    """one reading from the PLC and the MW generator; the run log, when it is being written, fills what they do not say
    (valves, rotary pump, and MW values without a generator answer). -> the sample the app takes"""
    base = dict(logged or {})
    for g in GASES:  # a recipe match from the log's actuals is not this reading's
        base.pop(g + "_sp", None)
    base.pop("detected_recipe_name", None)
    water = dict(base.get("water") or {})
    water.update({k: plc[k] for k in PLC_WATER if k in plc})
    water.update({k: v for k, v in mw.items() if k not in ("fp_w", "rp_w")})
    out = {**base, "at": at, "water": water}
    out.update({k: v for k, v in plc.items() if k not in PLC_WATER})
    if "fp_w" in mw or "rp_w" in mw:
        out.update({k: mw[k] for k in ("fp_w", "rp_w") if k in mw})
    elif not mw and plc.get("pres_chamber_torr", IDLE_TORR) < IDLE_TORR:
        out["fp_w"] = out["rp_w"] = 0  # switched off between runs
    out.setdefault("valves", None)
    out.setdefault("rotary_pump", None)
    return out


def detect_sample(sample, recipes, memory=None):
    """the latest reading against the recipes"""
    live = {g: sample.get(g) for g in GASES}
    live["pressure"], live["power"] = sample.get("pres_chamber_torr"), sample.get("fp_w")
    return detect(live, recipes, memory)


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


def parse_online(text):
    """Data\\Online: no header, the columns by place -> rows like parse_log's, oldest first; a cut line is left out"""
    rows = []
    for line in text.splitlines():
        cells = line.split("\t")
        if len(cells) < 13:
            continue
        serial, stamp = num(cells[0]), num(cells[1])
        if serial is None or stamp is None or stamp <= LABVIEW_EPOCH:
            continue
        rows.append({"serial": int(serial), "t": stamp - LABVIEW_EPOCH, "col": {c: cells[i].strip() for i, c in ONLINE_COLS.items()}})
    return sorted(rows, key=lambda r: r["t"])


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
    def __init__(self, cfg, home, capture=None):
        self.cfg = cfg
        self.home = home
        self.capture = capture or (lambda: pktmon_capture(workdir=home))
        self.listening = None  # so a change is logged once
        self.state_path = os.path.join(home, "state.json")
        self.spool = os.path.join(home, "spool.jsonl")
        self.state = load_json(self.state_path, {})
        self.run_due = 0.0
        self.beat = 0.0
        self.recipes = Recipes(cfg.get("recipe_dir") or r"C:\MPCVD\Part A Recipe")
        self.latest = None  # the run log's last reading

    def run_part(self, now):
        """the machine's news: {source_file, interval_s, sample, points} or None. The run log; while that stands still
        (the operator did not start a new one), Data\\Online."""
        path = find_run_file(self.cfg["data_dir"])
        st = os.stat(path) if path else None
        if path:
            run = self.log_part(now, path, st)
            if run or now - st.st_mtime <= STALE_S:
                return run
        return self.online_part(now)

    def listen(self):
        """-> (PLC values, MW values) seen this minute, or None: then the text logs are all there is"""
        if self.cfg.get("passive_capture") is False:
            return None
        try:
            who = reactor_config(self.cfg)
            data = self.capture()
            regs = modbus_registers(data) if data else {}
            plc = plc_values(regs.get((who["plc_ip"], PLC_UNIT), {}))
            mw = mw_values(regs.get((who["mw_ip"], MW_UNIT), {}), who["rated_w"])
        except Exception:  # listening must never stop the text logs
            log.exception("passive capture failed")
            return None
        state = "no capture" if not data else "no PLC answers seen" if not plc else "listening"
        if state != self.listening:
            log.info("PLC / MW: %s", state)
            self.listening = state
        return (plc, mw) if "h2_sp" in plc and "pres_chamber_torr" in plc else None

    def with_plc(self, run, heard, now):
        """this minute's news with the PLC's reading as the latest one; without a run file being written the reading
        is also the minute's point, so the history goes on"""
        plc, mw = heard
        latest = None
        try:  # what the log says, only while it is being written
            path = find_run_file(self.cfg["data_dir"])
            if path and now - os.stat(path).st_mtime <= STALE_S:
                latest = self.latest or None
        except OSError:
            pass
        sample = plc_sample(plc, mw, latest, iso(int(now)))
        sample["serial"] = run["sample"]["serial"] if run else int(now)
        try:
            sample.update(detect_plc(sample, self.recipes.load(), self.state.setdefault("plc_recipe", {})))
        except Exception:
            log.exception("recipe detection failed")
        if run:
            return {**run, "sample": sample}
        if latest:  # the run log is alive, only nothing new this minute: its rows will bring their own point
            return {"source_file": self.state.get("source_file") or "PLC", "interval_s": 60, "sample": sample, "points": []}
        water = sample["water"]
        vals = {k: sample.get(k) for k in CORE}
        stats = {k: [v, v, v, 1] for k, v in {**vals, **water}.items() if isinstance(v, (int, float))}
        point = {"at": iso(int(now // 60) * 60), "n": 1, "first_serial": int(now), "last_serial": int(now), "stats": stats, "latest": vals}
        return {"source_file": "PLC", "interval_s": 60, "sample": sample, "points": [point]}

    def read_rows(self, path, parse, **how):
        """the rows of a file that may be written at this very moment: tried three times, None = look again next minute"""
        for attempt in range(3):
            try:
                return parse(read_run(path, **how)[0])
            except (Unreadable, OSError) as e:
                if attempt == 2:
                    log.warning("%s: %s", os.path.basename(path), e)
                    self.run_due = 0
                    return None
                time.sleep(0.7)

    def log_part(self, now, path, st):
        name = os.path.basename(path)
        step = 300 if st.st_size >= SLOW_BYTES else 60
        self.run_due = now + step - 5
        if [name, st.st_size, st.st_mtime_ns] == self.state.get("seen"):
            return None  # nothing written since the last look
        rows = self.read_rows(path, parse_log)
        if rows is None:
            return None
        last = self.state.get("last_serial") if self.state.get("source_file") == name else None
        fresh = new_rows(rows, last)
        if last is None and self.state.get("online"):  # these minutes already went out from Online
            fresh = [r for r in fresh if r["t"] > self.state.get("last_t", 0)]
        self.state["seen"] = [name, st.st_size, st.st_mtime_ns]
        if not fresh:
            return None
        if self.state.get("source_file") != name:
            self.state.pop("recipe", None)  # another run: what was matched before says nothing
        self.state["source_file"], self.state["last_serial"] = name, fresh[-1]["serial"]
        self.state.pop("online", None)
        return self.news(name, step, fresh)

    def online_part(self, now):
        path = os.path.join(self.cfg["data_dir"], "Online")
        if not os.path.isfile(path):
            return None
        st = os.stat(path)
        step = 300 if st.st_size >= SLOW_BYTES else 60
        self.run_due = now + step - 5
        if [st.st_size, st.st_mtime_ns] == self.state.get("online_seen") or now - st.st_mtime > STALE_S:
            return None
        rows = self.read_rows(path, parse_online, trailing=True)
        if rows is None:
            return None
        self.state["online_seen"] = [st.st_size, st.st_mtime_ns]
        if not rows:
            return None
        newest, last = rows[-1]["t"], self.state.get("last_t")
        since = newest - FIRST_S if last is None else max(last, newest - BACKFILL_S)
        fresh = [r for r in rows if r["t"] > since]
        if not fresh:
            return None
        self.state["online"] = True
        return self.news("Online", step, fresh)

    def news(self, name, step, fresh):
        """one point a minute (avg / min / max of every row in it) and the latest reading with its recipe"""
        self.state["last_t"] = fresh[-1]["t"]
        sample = sample_of(fresh[-1])
        self.latest = dict(sample)
        try:
            sample.update(detect_sample(sample, self.recipes.load(), self.state.setdefault("recipe", {})) or {})
        except Exception:  # the readings go out whatever the recipe folder holds
            log.exception("recipe detection failed")
        return {"source_file": name, "interval_s": step, "sample": sample, "points": points_of(fresh, step)}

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
        heard = self.listen()
        if heard:
            run = self.with_plc(run, heard, now)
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
    cfg.setdefault("recipe_dir", r"C:\MPCVD\Part A Recipe")
    home = os.path.dirname(os.path.abspath(args.config))
    handlers = [logging.handlers.RotatingFileHandler(os.path.join(home, "collector.log"), maxBytes=1_000_000, backupCount=2, encoding="utf-8")]
    if sys.stderr:  # pythonw has none
        handlers.append(logging.StreamHandler())
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", handlers=handlers)
    lower_priority()
    if args.check:
        path = find_run_file(cfg["data_dir"])
        print("run file:", path)
        recipes = Recipes(cfg["recipe_dir"]).load()
        print("recipes:", ", ".join("%s (%d steps)" % (n, len(s)) for n, s in sorted(recipes.items())) or "none found in " + cfg["recipe_dir"])
        if path:
            text = read_run(path)[0]
            rows = parse_log(text)
            print("columns:", " | ".join(column_names(text)))   # what the log really holds (set points are not in it as far as known)
            print("rows:", len(rows), "\nlast reading:", json.dumps(sample_of(rows[-1]), indent=2) if rows else None)
            if rows:
                print("recipe match:", json.dumps(detect_sample(sample_of(rows[-1]), recipes)))
        online = os.path.join(cfg["data_dir"], "Online")
        if os.path.isfile(online):
            rows = parse_online(read_run(online, trailing=True)[0])
            print("Online rows:", len(rows), "last:", json.dumps(sample_of(rows[-1])) if rows else None)
        who = reactor_config(cfg)
        data = pktmon_capture()
        regs = modbus_registers(data) if data else {}
        print("PLC / MW:", json.dumps(who), "capture:", len(data) if data else "not possible (Windows 10 1809+, elevated)")
        print("PLC:", json.dumps(plc_values(regs.get((who["plc_ip"], PLC_UNIT), {}))))
        print("MW:", json.dumps(mw_values(regs.get((who["mw_ip"], MW_UNIT), {}), who["rated_w"])))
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
