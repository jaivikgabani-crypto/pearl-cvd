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


RCP_HEAD = "Step\tDuration\tH2\tCH4\tN2\tCO2\tAr\tRamp/Rate\tPressure\tPower"


def rcp(*steps):
    """a .rcp as LabVIEW writes it; a step = (h2, ch4, n2, co2, ar, pressure, power)"""
    lines = [RCP_HEAD] + ["%d\t00:10:00\t%s\t%s\t%s\t%s\t%s\t1\t%s\t%s" % ((i,) + s) for i, s in enumerate(steps, 1)]
    return encode("\r\n".join(lines) + "\r\n")


GROW = {"k1": (500, 25, 0.5, 0, 0, 103, 7900), "m1": (500, 30, 0.5, 0, 0, 103, 7900), "Treatment Run": (500, 0, 0, 0, 0, 60, 4000),
        "stage clean": (200, 0, 0, 10, 50, 40, 2500)}


def live(h2=500, ch4=25, n2=0.5, co2=0, ar=0, pressure=103, power=7900):
    return {"h2": h2, "ch4": ch4, "n2": n2, "co2": co2, "ar": ar, "pressure": pressure, "power": power}


class Recipe(Folder):
    def recipes(self, books=GROW, mtime=None):
        for name, step in books.items():
            self.write(name + ".rcp", rcp(step), mtime)
        return c.Recipes(self.data)

    def test_single_match(self):
        got = c.detect(live(), self.recipes().load())
        self.assertEqual(got, {"detected_recipe_name": "k1", "h2_sp": 500, "ch4_sp": 25, "n2_sp": 0.5, "co2_sp": 0, "ar_sp": 0})
        books = self.recipes().load()
        self.assertEqual(c.detect(live(h2=500, ch4=0.1, n2=0, pressure=60.5, power=3990), books)["detected_recipe_name"], "Treatment Run")
        self.assertEqual(c.detect(live(h2=201, ch4=0, n2=0, co2=10, ar=49.6, pressure=40, power=2500), books)["detected_recipe_name"], "stage clean")

    def test_one_drifting_or_clogged_mfc_still_names_the_recipe(self):
        books = self.recipes().load()
        for bad in (dict(ch4=23), dict(ch4=26.6), dict(n2=0.4), dict(h2=440)):
            got = c.detect(live(**bad), books)
            self.assertEqual((got["detected_recipe_name"], got["ch4_sp"]), ("k1", 25), bad)
        self.assertEqual(c.detect(live(ch4=28.5), books)["detected_recipe_name"], "m1")  # the closest one
        only = {"k1": books["k1"]}
        self.assertEqual(c.detect(live(n2=0), only)["detected_recipe_name"], "k1")  # nothing flows where a flow is asked
        self.assertEqual(c.detect(live(ch4=0), only)["ch4_sp"], 25)

    def test_a_leak_on_a_gas_set_to_zero_still_names_the_recipe(self):
        books = self.recipes().load()
        for leak in (dict(ar=30), dict(co2=0.8)):
            got = c.detect(live(**leak), books)
            self.assertEqual((got["detected_recipe_name"], got["ar_sp"], got["co2_sp"]), ("k1", 0, 0), leak)
        # a step that asks for that gas wins over calling it a leak
        books = self.recipes({"k1": GROW["k1"], "y1": (500, 25, 0.5, 0, 30, 103, 7900)}).load()
        self.assertEqual(c.detect(live(ar=30), books)["detected_recipe_name"], "y1")

    def test_ties(self):
        books = self.recipes({"k1": GROW["k1"], "m1": GROW["k1"]}).load()
        got = c.detect(live(), books)
        self.assertEqual((got["detected_recipe_name"], got["ch4_sp"]), ("k1 / m1", 25))
        books = self.recipes({"k1": (500, 24, 0.5, 0, 0, 103, 7900), "m1": (500, 26, 0.5, 0, 0, 103, 7900)}).load()
        got = c.detect(live(), books)
        self.assertEqual(got["detected_recipe_name"], "k1 / m1")
        self.assertNotIn("ch4_sp", got)  # they disagree: no made-up set point
        self.assertEqual(got["h2_sp"], 500)

    def test_heavy_drift_anchors_to_the_nearest_step(self):
        books = self.recipes().load()
        for odd in (dict(ch4=60), dict(ch4=20, h2=420), dict(ar=30, ch4=20), dict(ar=30, co2=10), dict(pressure=150), dict(power=6000)):
            got = c.detect(live(**odd), books)
            self.assertIn("ch4_sp", got, odd)
            self.assertNotIn("Manual", got["detected_recipe_name"])
        for ch4 in (60, 5, 0):  # one gas far off: the recipe and its set point go out, so the app shows the %
            got = c.detect(live(ch4=ch4), {"k1": books["k1"]})
            self.assertEqual((got["detected_recipe_name"], got["ch4_sp"], got["h2_sp"]), ("k1", 25, 500), ch4)
        self.assertIsNone(c.detect(live(ch4=None), books))
        self.assertIsNone(c.detect(live(), {}))

    def test_plasma_off_says_nothing(self):
        books = self.recipes().load()
        memory = {"names": ["k1"]}
        self.assertIsNone(c.detect(live(power=0), books, memory))  # gases still flowing
        self.assertEqual(memory, {})
        self.assertIsNone(c.detect(live(h2=0, ch4=0, n2=0, pressure=0.01, power=49), books))

    def test_the_last_match_of_the_run_holds_while_pressure_and_power_fit(self):
        books = self.recipes({"k1": GROW["k1"], "m1": GROW["m1"]}).load()
        memory = {}
        self.assertEqual(c.detect(live(), books, memory)["detected_recipe_name"], "k1")
        got = c.detect(live(ch4=60), books, memory)
        self.assertEqual((got["detected_recipe_name"], got["ch4_sp"]), ("k1", 25))
        self.assertEqual(c.detect(live(ch4=60), books)["detected_recipe_name"], "m1")  # nothing remembered: the nearest
        self.assertEqual(memory, {"names": ["k1"]})  # a guess is never remembered as a match

    def test_mid_ramp(self):
        down = [(500, 25, 0.5, 0, 0, 103, 7900), (500, 0, 0, 0, 0, 20, 1000)]
        self.write("Pre-Shutdown.rcp", rcp(*down))
        books = c.Recipes(self.data).load()
        got = c.detect(live(ch4=12.5, n2=0.25, pressure=61.5, power=4450), books)  # half way down
        self.assertEqual((got["detected_recipe_name"], got["ch4_sp"], got["n2_sp"], got["h2_sp"]), ("Pre-Shutdown", 12.5, 0.25, 500))
        got = c.detect(live(h2=350, ch4=12.5, n2=0.25, pressure=61.5, power=4450), books)
        self.assertEqual((got["detected_recipe_name"], got["h2_sp"], got["ch4_sp"]), ("Pre-Shutdown", 500, 12.5))

    def test_a_drifting_gas_is_never_read_as_a_ramp(self):
        self.write("start.rcp", rcp((500, 0, 0, 0, 0, 103, 7900), (500, 25, 0, 0, 0, 103, 7900)))
        books = c.Recipes(self.data).load()
        got = c.detect(live(ch4=15, n2=0), books)
        self.assertEqual(got["ch4_sp"], 25)

    def test_bytes_left_over_from_a_longer_recipe(self):
        good = rcp(GROW["k1"])
        self.write("k1.rcp", good + b"\x00" * 832)
        self.write("cut.rcp", good[:-1])
        with self.assertLogs("collector", "WARNING") as seen:
            books = c.Recipes(self.data).load()
        self.assertEqual((list(books), books["k1"][0]["ch4"]), (["k1"], 25))
        self.assertIn("cut.rcp: size does not match", "\n".join(seen.output))
        with self.assertRaises(c.Unreadable):  # a run log stays strict
            c.read_run(self.write("PE01_run", good + b"\x00" * 16))

    def test_heading_kw_and_bad_files(self):
        self.write("kw.rcp", rcp((500, 25, 0.5, 0, 0, 103, 7.9)))
        self.write("broken.rcp", b"\x00\x00\x00\x09half")
        self.write("notes.txt", b"not a recipe")
        books = c.Recipes(self.data).load()
        self.assertEqual(list(books), ["kw"])
        self.assertEqual(len(books["kw"]), 1)
        self.assertEqual(books["kw"][0]["power"], 7900)
        self.assertEqual(c.Recipes(os.path.join(self.data, "nowhere")).load(), {})

    def test_reload_on_change(self):
        book = self.recipes({"k1": GROW["k1"]}, mtime=T0)
        self.assertEqual(c.detect(live(), book.load())["ch4_sp"], 25)
        self.write("k1.rcp", rcp((500, 26, 0.5, 0, 0, 103, 7900)), T0 + 60)
        self.assertEqual(c.detect(live(), book.load())["ch4_sp"], 26)
        self.write("k1.rcp", b"\x00\x00", T0 + 120)  # caught half written: what it said before stays
        self.assertEqual(c.detect(live(), book.load())["ch4_sp"], 26)
        self.write("y1.rcp", rcp((500, 25, 0.5, 0, 0, 103, 7900)), T0 + 180)
        self.assertEqual(c.detect(live(), book.load())["detected_recipe_name"], "y1")
        os.remove(os.path.join(self.data, "y1.rcp"))
        self.assertEqual(c.detect(live(), book.load())["detected_recipe_name"], "k1")

    def test_sent_with_the_sample(self):
        folder = os.path.join(self.tmp.name, "Part A Recipe")
        os.makedirs(folder)
        with open(os.path.join(folder, "k1.rcp"), "wb") as f:
            f.write(rcp((500, 25, 0.5, 0, 0, 103, 7900)))
        self.write("PE01_run", encode(text([row(1, T0)])))
        cfg = {"machine": "PE01", "data_dir": self.data, "recipe_dir": folder, "api_url": "http://localhost", "token": "t"}
        sample = c.Collector(cfg, self.home).run_part(T0 + 5)["sample"]
        self.assertEqual((sample["detected_recipe_name"], sample["ch4_sp"], sample["h2_sp"]), ("k1", 25, 500))
        col = c.Collector(cfg, self.home)
        col.run_part(T0 + 5)
        self.assertEqual(col.state["recipe"], {"names": ["k1"]})  # saved with the position, so it survives a restart
        other = tempfile.mkdtemp(dir=self.tmp.name)
        plain = c.Collector({**cfg, "recipe_dir": os.path.join(self.tmp.name, "none")}, other).run_part(T0 + 5)["sample"]
        self.assertNotIn("detected_recipe_name", plain)


if __name__ == "__main__":
    unittest.main()
