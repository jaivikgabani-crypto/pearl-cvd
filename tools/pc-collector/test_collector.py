"""python -m unittest -v (needs numpy)"""
import json
import os
import struct
import tempfile
import unittest

import numpy as np

import collector as c

COLS = ["Serial No.", "Time Stamp", "TPR270", "Temperature", "FP", "RP", "Pres. Chamber", "Pres. Plenum", "H2", "CH4", "N2", "CO2", "Ar",
        "V1 Status", "V2 Status", "V3 Status", "V4 Status", "V5 Status", "V6 Status", "V7 Status", "V8 Status", "V9 Status",
        "Rotary Pump ", "Chamber Water FLow", "Stage Water Flow", "MW Water Flow", "Stage Out Water Temp.", "MW Head Temp.",
        "MW Head IN Water Temp.", "MW Head OUT Water Temp.", "MW CPU IN Water Temp.", "MW CPU OUT Water Temp.", "CDA Air Pressure"]
T0 = 1798434000  # unix


def row(serial, t, temp=972.0, fp=7900.0):
    v = [str(serial), "%.3f" % (t + c.LABVIEW_EPOCH), "0.002", "%.2f" % temp, "%.2f" % fp, "24.00", "103.00", "32.00", "500", "25", "0.5", "0", "0"]
    v += ["1", "0", "0", "0", "0", "0", "0", "0", "1"] + ["ON"] + ["4.1", "3.9", "5.2", "31.5", "28.0", "24.1", "27.3", "23.9", "26.0"] + ["5.8"]
    return "\t".join(v)


def text(rows):
    return "\t".join(COLS) + "\r\n" + "".join(r + "\r\n" for r in rows)


def encode(s):
    """the reactor PC's format: N, then the full complex FFT of the bytes times 4, big endian"""
    a = np.frombuffer(s.encode("latin-1"), dtype=np.uint8).astype(np.float64) * 4
    f = np.fft.fft(a)
    pairs = np.empty(2 * len(a), dtype=">f8")
    pairs[0::2], pairs[1::2] = f.real, f.imag
    return struct.pack(">I", len(a)) + pairs.tobytes()


class Folder(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.data = os.path.join(self.tmp.name, "Data")
        self.home = os.path.join(self.tmp.name, "home")
        os.makedirs(self.data)
        os.makedirs(self.home)

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, name, content, mtime=None):
        p = os.path.join(self.data, name)
        with open(p, "wb") as f:
            f.write(content)
        if mtime:
            os.utime(p, (mtime, mtime))
        return p


class Decoder(Folder):
    def test_round_trip_both_parities(self):
        for extra in ("", "x"):  # even and odd N
            s = text([row(1, T0), row(2, T0 + 2)]) + extra
            got, size = c.read_run(self.write("PE01_run", encode(s)))
            self.assertEqual(got, s)
            self.assertEqual(size, 4 + 16 * len(s))

    def test_large_and_exact(self):
        s = text([row(i, T0 + 2 * i) for i in range(1, 3001)])
        self.assertEqual(c.read_run(self.write("PE01_big", encode(s)))[0], s)

    def test_half_written_and_torn(self):
        good = encode(text([row(i, T0 + 2 * i) for i in range(1, 40)]))
        with self.assertRaises(c.Unreadable):
            c.read_run(self.write("cut", good[:-100]))
        torn = bytearray(good)
        torn[4 + 16 * 5: 4 + 16 * 25] = os.urandom(8) * 40  # part of an older write
        with self.assertRaises(c.Unreadable):
            c.read_run(self.write("torn", bytes(torn)))
        with self.assertRaises(c.Unreadable):
            c.read_run(self.write("empty", b""))

    def test_columns_and_labview_time(self):
        self.assertEqual(len(COLS), 33)
        r = c.parse_log(text([row(7, T0, temp=961.5)]) + "8\t12")[0:]
        self.assertEqual(len(r), 1)  # the cut last line is left out
        self.assertEqual(r[0]["t"], T0)
        s = c.sample_of(r[0])
        self.assertEqual(s["at"], c.iso(T0))
        self.assertEqual((s["temperature_c"], s["fp_w"], s["rotary_pump"], s["water"]["chamber_flow"], s["cda_bar"]), (961.5, 7900.0, "ON", 4.1, 5.8))
        self.assertEqual(s["valves"]["V9"], 1.0)
        self.assertEqual(c.iso(3876336000 - c.LABVIEW_EPOCH), "2026-11-01T00:00:00Z")

    def test_points_and_new_rows(self):
        rows = c.parse_log(text([row(i, T0 + 2 * i, temp=900 + i) for i in range(1, 61)]))
        p = c.points_of(rows, 60)
        self.assertEqual(sum(x["n"] for x in p), 60)
        self.assertEqual((p[0]["first_serial"], p[-1]["last_serial"]), (1, 60))
        self.assertEqual(p[0]["stats"]["temperature_c"][1], 901)
        self.assertEqual([r["serial"] for r in c.new_rows(rows, 58)], [59, 60])
        self.assertEqual(len(c.new_rows(rows, 900)), 60)  # numbering started again

    def test_water_min_max_from_every_row(self):
        lines = [row(i, T0 + 2 * i) for i in range(1, 31)]
        cells = lines[7].split("\t")
        cells[COLS.index("MW Water Flow")] = "0.4"  # a dip of one row
        lines[7] = "\t".join(cells)
        p = c.points_of(c.parse_log(text(lines)), 60)
        stats = {}
        for x in p:
            for k, v in x["stats"].items():
                stats.setdefault(k, []).append(v)
        self.assertEqual(min(v[1] for v in stats["mw_flow"]), 0.4)
        self.assertEqual(max(v[2] for v in stats["mw_flow"]), 5.2)
        self.assertEqual(set(c.WATER) - set(stats), set())
        self.assertEqual(set(p[0]["latest"]), set(c.CORE))  # unchanged for the server

    def test_column_names(self):
        self.assertEqual(c.column_names(text([])), [x.strip() for x in COLS])

    def test_picks_the_newest_run(self):
        self.write("PE01_old", b"x", 1000)
        self.write("PE01_new", b"x", 2000)
        for name in ("Online", "Alam_logs", "_meta", "._PE01_new", "notes.txt"):
            self.write(name, b"x", 9000)
        self.assertEqual(os.path.basename(c.find_run_file(self.data)), "PE01_new")


ALARMS = ("28-Dec-26\t11:16:22 AM\tCH4 Inlet Pressure LO,N2 Inlet Pressure LO,CO2 Inlet Pressure LO,\r\n"
          "28-Dec-26\t12:05:00 AM\tNo Alarm\r\n27-Dec-26\t11:00:00 PM\tWater Flow LO,\r\n")


class Alarms(Folder):
    def test_times_are_india_time(self):
        self.assertEqual(c.iso(c.alarm_time("28-Dec-26", "11:16:22 AM").timestamp()), "2026-12-28T05:46:22Z")
        self.assertEqual(c.alarm_time("28-Dec-26", "12:05:00 AM").hour, 0)
        self.assertEqual(c.alarm_time("28-Dec-26", "12:05:00 PM").hour, 12)

    def test_only_new_lines(self):
        now = c.alarm_time("28-Dec-26", "11:30:00 AM").timestamp()
        self.write("Alam_logs", ALARMS.encode())
        state = {}
        got = c.new_alarms(self.data, state, now)
        self.assertEqual([a["cleared"] for a in got], [False, True, False])  # oldest first
        self.assertEqual(c.new_alarms(self.data, state, now), [])
        same_second = "28-Dec-26\t11:16:22 AM\tPlasma OFF,\r\n" + ALARMS
        self.write("Alam_logs", same_second.encode())
        self.assertEqual([a["message"] for a in c.new_alarms(self.data, state, now)], ["Plasma OFF,"])
        self.assertEqual(c.new_alarms(self.data, state, now), [])


class Queue(Folder):
    def collector(self):
        return c.Collector({"machine": "PE01", "api_url": "https://x", "token": "t", "data_dir": self.data}, self.home)

    def test_quiet_pc_says_it_is_there(self):
        sent = []
        col = self.collector()
        send = lambda cfg, b: (sent.append(json.loads(b)), (200, "ok"))[1]
        col.tick(now=T0, send=send)
        col.tick(now=T0 + 60, send=send)
        col.tick(now=T0 + 400, send=send)
        self.assertEqual(sent, [{"v": 1, "machine": "PE01"}] * 2)

    def test_offline_then_flush_in_order(self):
        sent = []
        col = self.collector()
        self.write("PE01_run", encode(text([row(i, T0 + 2 * i) for i in range(1, 11)])))
        col.tick(now=T0 + 60, send=lambda cfg, b: (0, "no network"))
        self.write("PE01_run", encode(text([row(i, T0 + 2 * i) for i in range(1, 41)])))
        col.tick(now=T0 + 120, send=lambda cfg, b: (503, "not yet"))
        self.assertEqual(len(c.spool_read(col.spool)), 2)
        col = self.collector()  # restarted: the queue and the position are on disk
        col.tick(now=T0 + 180, send=lambda cfg, b: sent.append(json.loads(b)) or (200, "{}"))
        self.assertEqual([(p["points"][0]["first_serial"], p["sample"]["serial"]) for p in sent], [(1, 10), (11, 40)])
        self.assertEqual(c.spool_read(col.spool), [])

    def test_a_refused_payload_does_not_block_the_queue(self):
        spool = os.path.join(self.home, "spool.jsonl")
        c.spool_write(spool, ["bad", "good"])
        self.assertEqual(c.flush({}, spool, send=lambda cfg, b: (400, "no") if b == "bad" else (200, "ok")), 2)
        self.assertEqual(c.spool_read(spool), [])
        self.assertEqual(c.spool_read(os.path.join(self.home, "rejected.jsonl")), ["bad"])
        c.spool_write(spool, ["kept"])
        self.assertEqual(c.flush({}, spool, send=lambda cfg, b: (401, "token")), 0)
        self.assertEqual(c.spool_read(spool), ["kept"])


if __name__ == "__main__":
    unittest.main()
