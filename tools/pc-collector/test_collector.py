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


def rcp_lines(*steps):
    """a step = (h2, ch4, n2, co2, ar, pressure, power)"""
    return [RCP_HEAD] + ["%d\t00:10:00\t%s\t%s\t%s\t%s\t%s\t1\t%s\t%s" % ((i,) + s) for i, s in enumerate(steps, 1)]


def rcp(*steps):
    """a .rcp as LabVIEW writes it"""
    return encode("\r\n".join(rcp_lines(*steps)) + "\r\n")


def only(h2=0, ch4=0, n2=0, co2=0, ar=0, p=0, w=0):
    """one step's cells: 0 = leave as it is, -0.01 = off"""
    return (h2, ch4, n2, co2, ar, p, w)


OFF = -0.01
CLEAN_END = [only(co2=OFF), only(co2=OFF, p=10, w=1200)]
# PE02's eleven recipes as they were read off the PC on 31-12-2026
PE02 = {
    "m1": [only(ch4=35), only(n2=0.15), only(co2=0.5)],
    "k1": [only(ch4=35), only(n2=0.15)],
    "p1": [only(ch4=37), only(n2=0.2), only(co2=1)],
    "Main Run": [only(ch4=35), only(n2=0.1)],
    "Seed Growth": [only(ch4=35), only(n2=0.6)],
    "Interface Run": [only(ch4=28), only(n2=0.5), only(co2=3)],
    "y1": [only(ch4=15)],
    "Treatment Run": [only(co2=5), only(co2=5), only(co2=OFF)],
    "Pre-Shutdown": [only(n2=OFF), only(ch4=OFF), only()],
    "Auto Moly Clean": [only(h2=300), only(h2=500, p=100, w=8000), only(co2=20), only(co2=20), *CLEAN_END],
    "stage clean": [only(h2=300), only(h2=500, p=70, w=8000), only(co2=20, ar=20), only(co2=20, ar=20), only(ar=OFF), CLEAN_END[1]],
}


def live(h2=500, ch4=35, n2=0.15, co2=0.5, ar=0, pressure=90, power=5400):
    """the reading PE02 showed: LabVIEW said m1"""
    return {"h2": h2, "ch4": ch4, "n2": n2, "co2": co2, "ar": ar, "pressure": pressure, "power": power}


def books(*names):
    return {n: c.parse_recipe("\r\n".join(rcp_lines(*PE02[n]))) for n in names or PE02}


def sps(got):
    return {k[:-3]: v for k, v in got.items() if k.endswith("_sp")}


class Recipe(Folder):
    def name(self, reading, recipes=None, memory=None):
        got = c.detect(reading, books() if recipes is None else recipes, memory)
        return got and got["detected_recipe_name"]

    def test_zero_keeps_the_step_before_and_negative_is_off(self):
        m1 = books("m1")["m1"]
        self.assertEqual([(s["ch4"], s["n2"], s["co2"]) for s in m1], [(35, None, None), (35, 0.15, None), (35, 0.15, 0.5)])
        self.assertEqual({s[k] for s in m1 for k in ("h2", "ar", "pressure", "power")}, {None})
        shut = books("Pre-Shutdown")["Pre-Shutdown"]
        self.assertEqual([(s["n2"], s["ch4"]) for s in shut], [(0, None), (0, 0), (0, 0)])  # the row is never dropped
        clean = books("stage clean")["stage clean"]
        self.assertEqual([s["ar"] for s in clean], [None, None, 20, 20, 0, 0])
        self.assertEqual([(s["pressure"], s["power"]) for s in clean[:3]], [(None, None), (70, 8000), (70, 8000)])
        self.assertEqual([c.is_full(x) for x in books().values()], [False] * 9 + [True] * 2)

    def test_the_reading_that_showed_auto_moly_clean_is_m1(self):
        got = c.detect(live(), books())
        self.assertEqual(got, {"detected_recipe_name": "m1", "ch4_sp": 35, "n2_sp": 0.15, "co2_sp": 0.5})  # no H2 or Ar set point

    def test_every_recipe_is_named_from_what_it_sets(self):
        for name, reading, want in (
                ("k1", live(co2=0), {"ch4": 35, "n2": 0.15}),
                ("m1", live(), {"ch4": 35, "n2": 0.15, "co2": 0.5}),
                ("p1", live(ch4=37, n2=0.2, co2=1), {"ch4": 37, "n2": 0.2, "co2": 1}),
                ("Main Run", live(n2=0.1, co2=0), {"ch4": 35, "n2": 0.1}),
                ("Seed Growth", live(n2=0.6, co2=0), {"ch4": 35, "n2": 0.6}),
                ("Interface Run", live(ch4=28, n2=0.5, co2=3), {"ch4": 28, "n2": 0.5, "co2": 3}),
                ("y1", live(ch4=15, n2=0, co2=0), {"ch4": 15}),
                ("Treatment Run", live(ch4=0, n2=0, co2=5), {"co2": 5}),
                ("Treatment Run", live(ch4=0, n2=0, co2=5, pressure=100, power=8000), {"co2": 5}),
                ("Auto Moly Clean", live(ch4=0, n2=0, co2=0, pressure=100, power=8000), {"h2": 500}),
                ("Auto Moly Clean", live(ch4=0, n2=0, co2=20, pressure=100, power=8000), {"h2": 500, "co2": 20}),
                ("stage clean", live(ch4=0, n2=0, co2=0, pressure=70, power=8000), {"h2": 500}),
                ("stage clean", live(ch4=0, n2=0, co2=20, ar=20, pressure=70, power=8000), {"h2": 500, "co2": 20, "ar": 20})):
            got = c.detect(reading, books())
            self.assertIsNotNone(got, name)
            self.assertEqual((got["detected_recipe_name"], sps(got)), (name, want), reading)

    def test_one_drifting_or_clogged_gas_still_names_it(self):
        for bad in (dict(ch4=32), dict(n2=0.12), dict(co2=0.4), dict(co2=0.65), dict(ch4=0)):
            got = c.detect(live(**bad), books())
            self.assertEqual((got["detected_recipe_name"], got["ch4_sp"]), ("m1", 35), bad)
        self.assertEqual(c.detect(live(ch4=0, n2=0, co2=4.5), books())["co2_sp"], 5)  # Treatment, 10 % low
        got = c.detect(live(ch4=0, n2=0, co2=0, h2=420, pressure=100, power=8000), books())
        self.assertEqual((got["detected_recipe_name"], got["h2_sp"]), ("Auto Moly Clean", 500))

    def test_nothing_matches_means_no_recipe(self):
        for odd in (live(ch4=60), live(ch4=20, n2=0.4, co2=2), live(ch4=0, n2=0, co2=0),  # hydrogen alone at 90 Torr
                    live(ar=30, ch4=20), live(ch4=5, n2=0, co2=0), live(ch4=0, n2=0, co2=20),
                    live(n2=0.4, co2=2, ar=10)):
            self.assertIsNone(c.detect(odd, books()), odd)
        # a full recipe needs its pressure and power, whatever the gases say
        self.assertIsNone(c.detect(live(ch4=0, n2=0, co2=20), books("Auto Moly Clean", "stage clean")))
        self.assertIsNone(c.detect(live(), books("Auto Moly Clean", "stage clean", "Pre-Shutdown")))
        self.assertIsNone(c.detect(live(ch4=None), books()))
        self.assertIsNone(c.detect(live(), {}))

    def test_only_offs_never_hijack(self):
        for p in (100, 70):
            want = "Auto Moly Clean" if p == 100 else "stage clean"
            self.assertEqual(self.name(live(ch4=0, n2=0, co2=0, pressure=p, power=8000)), want)
        self.assertIsNone(c.detect(live(ch4=0, n2=0, co2=0), books("Pre-Shutdown")))

    def test_mid_run_drift_stays_on_the_last_match(self):
        recipes, memory = books(), {}
        self.assertEqual(self.name(live(), recipes, memory), "m1")
        got = c.detect(live(ch4=60, n2=0.4), recipes, memory)
        self.assertEqual((got["detected_recipe_name"], got["ch4_sp"], got["n2_sp"]), ("m1", 35, 0.15))
        self.assertEqual(memory, {"names": ["m1"]})
        self.assertIsNone(c.detect(live(ch4=60, n2=0.4), recipes))  # nothing remembered: no guess
        self.assertIsNone(c.detect(live(power=0), recipes, memory))  # plasma off forgets
        self.assertEqual(memory, {})
        self.assertIsNone(c.detect(live(ch4=60, n2=0.4), recipes, memory))

    def test_an_overlay_is_not_held_once_its_gases_are_gone(self):
        recipes, memory = books("m1", "Treatment Run"), {}
        self.assertEqual(self.name(live(), recipes, memory), "m1")
        self.assertIsNone(c.detect(live(ch4=0, n2=0, co2=0), recipes, memory))

    def test_a_full_recipe_is_held_only_while_pressure_and_power_fit(self):
        recipes, memory = books("Auto Moly Clean"), {}
        clean = dict(ch4=0, n2=0, co2=20, pressure=100, power=8000)
        self.assertEqual(self.name(live(**clean), recipes, memory), "Auto Moly Clean")
        self.assertEqual(self.name(live(**{**clean, "h2": 200, "co2": 60}), recipes, memory), "Auto Moly Clean")
        self.assertIsNone(c.detect(live(**{**clean, "pressure": 40}), recipes, memory))

    def test_ties(self):
        recipes = books("k1")
        recipes["copy"] = recipes["k1"]
        got = c.detect(live(co2=0), recipes)
        self.assertEqual((got["detected_recipe_name"], got["ch4_sp"]), ("copy / k1", 35))
        recipes = {n: c.parse_recipe("\r\n".join(rcp_lines(only(ch4=x)))) for n, x in (("a", 34), ("b", 36))}
        got = c.detect(live(n2=0, co2=0), recipes)
        self.assertEqual((got["detected_recipe_name"], sps(got)), ("a / b", {}))  # they disagree: no made-up set point

    def test_a_ramp_only_between_two_steps_that_both_say(self):
        recipes = books("Auto Moly Clean")
        # half way down the clean's last step: 100 -> 10 Torr, 8000 -> 1200 W
        got = c.detect(live(ch4=0, n2=0, co2=0, pressure=55, power=4600), recipes)
        self.assertEqual((got["detected_recipe_name"], got["h2_sp"]), ("Auto Moly Clean", 500))
        # step 1 sets no pressure: there is no ramp from it into step 2
        self.assertEqual(len(c.points(live(pressure=50), recipes["Auto Moly Clean"])), 8)  # 6 steps + 100 -> 10 and 8000 -> 1200
        self.assertEqual(len(c.points(live(), books("m1")["m1"])), 3)

    def test_a_drifting_gas_is_never_read_as_a_ramp(self):
        recipes = {"start": c.parse_recipe("\r\n".join(rcp_lines(only(h2=500, p=103, w=7900), only(ch4=25))))}
        got = c.detect(live(ch4=15, n2=0, co2=0, pressure=103, power=7900), recipes)
        self.assertEqual(got["ch4_sp"], 25)

    def test_bytes_left_over_from_a_longer_recipe(self):
        good = rcp(only(ch4=25))
        self.write("k1.rcp", good + b"\x00" * 832)
        self.write("cut.rcp", good[:-1])
        with self.assertLogs("collector", "WARNING") as seen:
            recipes = c.Recipes(self.data).load()
        self.assertEqual((list(recipes), recipes["k1"][0]["ch4"]), (["k1"], 25))
        self.assertIn("cut.rcp: size does not match", "\n".join(seen.output))
        with self.assertRaises(c.Unreadable):  # a run log stays strict
            c.read_run(self.write("PE01_run", good + b"\x00" * 16))

    def test_heading_kw_and_bad_files(self):
        self.write("kw.rcp", rcp(only(h2=500, p=103, w=7.9)))
        self.write("broken.rcp", b"\x00\x00\x00\x09half")
        self.write("notes.txt", b"not a recipe")
        recipes = c.Recipes(self.data).load()
        self.assertEqual(list(recipes), ["kw"])
        self.assertEqual((len(recipes["kw"]), recipes["kw"][0]["power"]), (1, 7900))
        self.assertEqual(c.Recipes(os.path.join(self.data, "nowhere")).load(), {})

    def test_reload_on_change(self):
        reading = live(ch4=25, n2=0, co2=0)
        self.write("k1.rcp", rcp(only(ch4=25)), T0)
        book = c.Recipes(self.data)
        self.assertEqual(c.detect(reading, book.load())["ch4_sp"], 25)
        self.write("k1.rcp", rcp(only(ch4=26)), T0 + 60)
        self.assertEqual(c.detect(reading, book.load())["ch4_sp"], 26)
        self.write("k1.rcp", b"\x00\x00", T0 + 120)  # caught half written: what it said before stays
        self.assertEqual(c.detect(reading, book.load())["ch4_sp"], 26)
        self.write("y1.rcp", rcp(only(ch4=25)), T0 + 180)
        self.assertEqual(c.detect(reading, book.load())["detected_recipe_name"], "y1")
        os.remove(os.path.join(self.data, "y1.rcp"))
        self.assertEqual(c.detect(reading, book.load())["detected_recipe_name"], "k1")

    def test_sent_with_the_sample(self):
        folder = os.path.join(self.tmp.name, "Part A Recipe")
        os.makedirs(folder)
        with open(os.path.join(folder, "k1.rcp"), "wb") as f:
            f.write(rcp(only(ch4=25), only(n2=0.5)))
        self.write("PE01_run", encode(text([row(1, T0)])))
        cfg = {"machine": "PE01", "data_dir": self.data, "recipe_dir": folder, "api_url": "http://localhost", "token": "t"}
        sample = c.Collector(cfg, self.home).run_part(T0 + 5)["sample"]
        self.assertEqual((sample["detected_recipe_name"], sample["ch4_sp"], sample["n2_sp"]), ("k1", 25, 0.5))
        self.assertNotIn("h2_sp", sample)
        col = c.Collector(cfg, self.home)
        col.run_part(T0 + 5)
        self.assertEqual(col.state["recipe"], {"names": ["k1"]})  # saved with the position, so it survives a restart
        other = tempfile.mkdtemp(dir=self.tmp.name)
        plain = c.Collector({**cfg, "recipe_dir": os.path.join(self.tmp.name, "none")}, other).run_part(T0 + 5)["sample"]
        self.assertNotIn("detected_recipe_name", plain)


def online_row(i, t, temp=1019.0, ch4=35.0):
    """Data\\Online: 13 columns, no header"""
    return "\t".join(str(x) for x in (i, "%.3f" % (t + c.LABVIEW_EPOCH), 0.002, temp, 5364, 24, 90.0, 90.0, 500, ch4, 0.15, 0.5, 0))


def online(rows):
    return encode("".join(r + "\r\n" for r in rows)) + b"\x00" * 400  # left-over bytes of a longer write


class Online(Folder):
    def setUp(self):
        super().setUp()
        self.recipe_dir = os.path.join(self.tmp.name, "recipes")
        os.makedirs(self.recipe_dir)
        with open(os.path.join(self.recipe_dir, "m1.rcp"), "wb") as f:
            f.write(rcp(*PE02["m1"]))

    def collector(self):
        cfg = {"machine": "PE02", "data_dir": self.data, "recipe_dir": self.recipe_dir, "api_url": "http://localhost", "token": "t"}
        return c.Collector(cfg, self.home)

    def run_file(self, last, mtime):
        self.write("PE02_run", encode(text([row(i, T0 + 2 * i) for i in range(1, last + 1)])), mtime)

    def online_file(self, first, last, mtime):
        self.write("Online", online([online_row(i, T0 + 3 * i) for i in range(first, last + 1)]), mtime)

    def test_columns(self):
        r = c.parse_online(c.read_run(self.write("Online", online([online_row(1, T0)])), trailing=True)[0] + "2\t38")
        self.assertEqual(len(r), 1)  # the cut last line is left out
        s = c.sample_of(r[0])
        self.assertEqual((s["at"], s["serial"], s["temperature_c"], s["fp_w"], s["rp_w"], s["tpr270_torr"], s["pres_chamber_torr"]),
                         (c.iso(T0), 1, 1019.0, 5364.0, 24.0, 0.002, 90.0))
        self.assertEqual((s["h2"], s["ch4"], s["n2"], s["co2"], s["ar"]), (500, 35, 0.15, 0.5, 0))
        self.assertEqual((s["pres_plenum_torr"], s["cda_bar"], s["water"], s["valves"], s["rotary_pump"]), (None, None, {}, {}, None))

    def test_the_run_log_wins_while_it_is_written(self):
        self.run_file(10, T0 + 20)
        self.online_file(1, 100, T0 + 300)
        col = self.collector()
        self.assertEqual(col.run_part(T0 + 30)["source_file"], "PE02_run")
        self.assertIsNone(col.run_part(T0 + 90))  # nothing new, but not yet standing still

    def test_online_takes_over_and_hands_back(self):
        self.run_file(10, T0 + 20)
        col = self.collector()
        col.run_part(T0 + 30)
        self.online_file(1, 100, T0 + 300)
        got = col.run_part(T0 + 305)
        self.assertEqual((got["source_file"], got["sample"]["serial"], got["sample"]["detected_recipe_name"]), ("Online", 100, "m1"))
        self.assertEqual(got["points"][0]["first_serial"], 7)  # strictly after the run log's last reading (T0 + 20)
        self.assertEqual(len(got["points"]), 6)  # one a minute, not one every 3 s
        self.assertNotIn("pres_plenum_torr", got["points"][0]["stats"])
        self.assertNotIn("mw_flow", got["points"][0]["stats"])
        self.assertIsNone(col.run_part(T0 + 365))  # Online unchanged
        self.online_file(1, 120, T0 + 360)
        self.assertEqual(col.run_part(T0 + 425)["points"][0]["first_serial"], 101)  # only what is new
        # the run log is written again: it is primary at once, and nothing already sent from Online goes twice
        self.run_file(300, T0 + 600)
        back = col.run_part(T0 + 605)
        self.assertEqual((back["source_file"], back["points"][0]["first_serial"]), ("PE02_run", 11))

    def test_a_new_run_log_does_not_repeat_online_minutes(self):
        col = self.collector()
        self.online_file(1, 100, T0 + 300)
        self.assertEqual(col.run_part(T0 + 305)["source_file"], "Online")  # no run log at all
        self.write("PE02_next", encode(text([row(i, T0 + 2 * i) for i in range(1, 201)])), T0 + 400)
        got = col.run_part(T0 + 405)
        self.assertEqual((got["source_file"], got["points"][0]["first_serial"]), ("PE02_next", 151))

    def test_old_or_no_newer_online_is_left_alone(self):
        self.run_file(300, T0 + 600)
        col = self.collector()
        col.run_part(T0 + 605)
        self.online_file(1, 100, T0 + 700)  # its rows end before the run log's
        self.assertIsNone(col.run_part(T0 + 900))
        self.online_file(1, 250, T0 + 1000)
        self.assertIsNone(col.run_part(T0 + 2000))  # the file itself stopped: the PC or LabVIEW is off

    def test_caught_while_written_is_tried_again(self):
        self.online_file(1, 10, T0 + 30)
        calls, real, pause = [], c.read_run, c.time.sleep

        def flaky(path, trailing=False):
            calls.append(trailing)
            if len(calls) == 1:
                raise c.Unreadable("changed while it was read")
            return real(path, trailing)

        c.read_run, c.time.sleep = flaky, lambda s: None
        try:
            self.assertEqual(self.collector().run_part(T0 + 31)["sample"]["serial"], 10)
        finally:
            c.read_run, c.time.sleep = real, pause
        self.assertEqual(calls[:2], [True, True])

    def test_a_big_online_file_is_read_less_often(self):
        self.online_file(1, 10, T0 + 30)
        limit, c.SLOW_BYTES = c.SLOW_BYTES, 100
        try:
            col = self.collector()
            self.assertEqual(col.run_part(T0 + 31)["interval_s"], 300)
            self.assertEqual(col.run_due, T0 + 31 + 295)
        finally:
            c.SLOW_BYTES = limit


if __name__ == "__main__":
    unittest.main()
