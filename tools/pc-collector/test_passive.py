"""python -m unittest -v: the passive Modbus capture. The register images are BUILT from the values read on PE04 (idle) and
PE06 (running) on 1 Jan 2027; they are not recorded packets."""
import os
import struct
import tempfile
import unittest

import collector as c

PE06 = {"h2_sp": 500, "ch4_sp": 35, "n2_sp": 0.15, "co2_sp": 0.50, "ar_sp": 0, "pres_chamber_sp": 95, "pres_plenum_sp": 40,
        "h2": 500, "ch4": 35, "n2": 0.1494, "co2": 0.50, "ar": 0.001, "pres_chamber_torr": 95, "pres_plenum_torr": 40,
        "h2_inlet_psia": 38.75, "ch4_inlet_psia": 58.5, "n2_inlet_psia": 48.75, "co2_inlet_psia": 51.5, "ar_inlet_psia": 78,
        "tpr270_v": 8.468, "cda_bar": 5.94, "temperature_c": 982.31, "stage_flow": 6.03, "stage_out_c": 30.35,
        "chamber_flow": 12.53, "mw_flow": 12.13}
PE04 = {**PE06, "pres_chamber_sp": 10, "pres_plenum_sp": 5, "pres_chamber_torr": 0.30, "pres_plenum_torr": 0.69,
        "h2": 0, "ch4": 0, "n2": 0, "co2": 0, "ar": 0, "ch4_inlet_psia": 204.0, "tpr270_v": 3.155, "cda_bar": 6.48,
        "temperature_c": 474.86, "stage_flow": 7.31, "stage_out_c": 22.36, "chamber_flow": 10.0, "mw_flow": 10.13}
MW06 = {4224: [30, 609], 4288: [22 << 8 | 23, 29], 4320: [22 << 8 | 25, 0]}
PC, PLC, MW = "192.168.0.201", "192.168.0.1", "192.168.0.3"


def image(values, status):
    regs = [0] * 70
    for k, n in c.PLC_FLOATS.items():
        regs[n], regs[n + 1] = struct.unpack(">HH", struct.pack(">f", values[k]))
    regs[53] = status
    return regs


def frame(src, sport, dst, dport, seq, payload, pad=0):
    ip = struct.pack(">BBHHHBBH4s4s", 0x45, 0, 40 + len(payload), 1, 0, 64, 6, 0,
                     bytes(map(int, src.split("."))), bytes(map(int, dst.split("."))))
    tcp = struct.pack(">HHIIBBHHH", sport, dport, seq, 0, 5 << 4, 0x18, 1024, 0, 0)
    return b"\0" * 12 + b"\x08\x00" + ip + tcp + payload + b"\0" * pad


def adu(tx, unit, pdu):
    return struct.pack(">HHHB", tx, 0, len(pdu) + 1, unit) + pdu


def read(server, unit, start, regs, tx, seq):
    ask = adu(tx, unit, struct.pack(">BHH", 3, start, len(regs)))
    answer = adu(tx, unit, struct.pack(">BB%dH" % len(regs), 3, 2 * len(regs), *regs))
    return [frame(PC, 50000, server, 502, seq, ask, pad=4), frame(server, 502, PC, 50000, seq + 7, answer)]


def block(kind, body, end="<"):
    body += b"\0" * (-len(body) % 4)
    return struct.pack(end + "II", kind, len(body) + 12) + body + struct.pack(end + "I", len(body) + 12)


def pcapng(frames, end="<"):
    out = block(0x0A0D0D0A, struct.pack(end + "IHHq", 0x1A2B3C4D, 1, 0, -1), end) + block(1, struct.pack(end + "HHI", 1, 0, 0), end)
    for f in frames:
        out += block(6, struct.pack(end + "IIIII", 0, 0, 0, len(f), len(f)) + f, end)
    return out


def plc_frames(values, status):
    return read(PLC, 0, 0, image(values, status), 7, 1000)


def mw_frames(regs):
    return [f for i, (start, r) in enumerate(sorted(regs.items())) for f in read(MW, 1, start, r, 20 + i, 5000 + 100 * i)]


class Decode(unittest.TestCase):
    def test_pe06_running(self):
        f = plc_frames(PE06, 0xEF30) + mw_frames(MW06)
        regs = c.modbus_registers(pcapng(f + f))  # every packet seen twice (going in and out)
        p, m = c.plc_values(regs[(PLC, 0)]), c.mw_values(regs[(MW, 1)], 12000)
        self.assertEqual([p[k] for k in ("h2_sp", "ch4_sp", "n2_sp", "co2_sp", "ar_sp")], [500, 35, 0.15, 0.5, 0])
        self.assertEqual((p["pres_chamber_sp"], p["pres_plenum_sp"], p["temperature_c"]), (95, 40, 982.31))
        self.assertEqual([p[k + "_inlet_psia"] for k in c.GASES], [38.75, 58.5, 48.75, 51.5, 78])
        self.assertEqual((p["status_bitmask"], round(p["tpr270_torr"])), (0xEF30, 697))
        self.assertEqual((m["fp_w"], m["cpu_in_c"], m["cpu_out_c"], m["mw_head_c"], m["mw_head_in_c"], m["mw_head_out_c"]),
                         (7308.0, 22, 23, 29, 22, 25))

    def test_pe04_idle_generator_off(self):
        regs = c.modbus_registers(pcapng(plc_frames(PE04, 0x6026), end=">"))
        self.assertNotIn((MW, 1), regs)
        p = c.plc_values(regs[(PLC, 0)])
        self.assertEqual((p["ch4_inlet_psia"], p["status_bitmask"], round(p["tpr270_torr"], 5)), (204.0, 0x6026, 0.00339))
        s = c.plc_sample(p, c.mw_values({}, 6000), None, "2027-01-01T00:00:00Z")
        self.assertEqual((s["fp_w"], s["rp_w"]), (0, 0))
        self.assertNotIn("mw_head_c", s["water"])

    def test_silent_generator_with_a_plasma_says_nothing(self):
        s = c.plc_sample(c.plc_values(dict(enumerate(image(PE06, 1)))), {}, None, "x")
        self.assertNotIn("fp_w", s)

    def test_junk_half_packets_and_an_unasked_answer(self):
        good = pcapng(plc_frames(PE06, 1))
        self.assertEqual(c.modbus_registers(b""), {})
        self.assertEqual(c.modbus_registers(os.urandom(500)), {})
        self.assertEqual(c.modbus_registers(good[:-30]), {})
        self.assertEqual(c.modbus_registers(pcapng(plc_frames(PE06, 1)[1:])), {})


class Config(unittest.TestCase):
    def master(self, cells):
        f = tempfile.NamedTemporaryFile("w", delete=False)
        f.write("\t".join(cells))
        f.close()
        self.addCleanup(os.remove, f.name)
        return f.name

    def test_master_and_config(self):
        cells = [""] * 19
        cells[1], cells[3], cells[18] = "192.168.0.9", "192.168.0.8", "12000.00"
        p = self.master(cells)
        self.assertEqual(c.reactor_config({"master_path": p}), {"plc_ip": "192.168.0.8", "mw_ip": "192.168.0.9", "rated_w": 12000})
        self.assertEqual(c.reactor_config({"master_path": p, "rated_kw": 6})["rated_w"], 6000)
        self.assertEqual(c.reactor_config({"master_path": p + ".none"}), {"plc_ip": PLC, "mw_ip": MW, "rated_w": None})
        self.assertNotIn("fp_w", c.mw_values({4224: 0, 4225: 609}, None))


class Pktmon(unittest.TestCase):
    def run_it(self, fail=()):
        calls, made = [], {}

        def run(args):
            calls.append(args)
            if args[0] in fail:
                return 1
            if args[0] == "etl2pcap":
                made["tmp"] = os.path.dirname(args[-1])
                with open(args[-1], "wb") as f:
                    f.write(b"abc")
            return 0
        return c.pktmon_capture(run=run, sleep=lambda s: None), calls, made

    def test_filtered_whole_packets_and_cleaned_up(self):
        data, calls, made = self.run_it()
        self.assertEqual(data, b"abc")
        self.assertEqual(calls[:3], [["stop"], ["filter", "remove"], ["filter", "add", "PearlModbus", "-t", "TCP", "-p", "502"]])
        self.assertEqual(calls[3][calls[3].index("--pkt-size") + 1], "0")
        self.assertEqual(calls[-2:], [["stop"], ["filter", "remove"]])
        self.assertFalse(os.path.exists(made["tmp"]))

    def test_no_filter_no_capture(self):
        data, calls, _ = self.run_it(fail=("filter",))
        self.assertIsNone(data)
        self.assertFalse([a for a in calls if a[0] == "start"])

    def test_never_opens_the_plc_port(self):
        with open(c.__file__, encoding="utf-8") as f:
            source = f.read()
        self.assertNotIn("import socket", source)


class Tick(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.data = os.path.join(self.tmp.name, "Data")
        self.rcp = os.path.join(self.tmp.name, "rcp")
        os.makedirs(self.data)
        os.makedirs(self.rcp)
        self.cfg = {"machine": "PE06", "api_url": "https://x", "token": "t", "data_dir": self.data, "recipe_dir": self.rcp,
                    "rated_kw": 12, "master_path": os.path.join(self.tmp.name, "none")}

    def send(self, frames, recipes=None):
        import json
        sent = []
        col = c.Collector(self.cfg, self.tmp.name, capture=lambda: pcapng(frames) if frames is not None else None)
        if recipes:
            col.recipes.load = lambda: recipes
        col.tick(now=1798800000, send=lambda cfg, body: (sent.append(json.loads(body)), (200, ""))[1])
        return sent

    def test_no_run_file_still_a_reading_and_a_point(self):
        step = {"h2": 500, "ch4": 35, "n2": 0.15, "co2": 0.5, "ar": 0.0, "pressure": 95, "power": 7300}
        body, = self.send(plc_frames(PE06, 0xEF30) + mw_frames(MW06), {"m1": [step]})
        s = body["sample"]
        self.assertEqual((body["source_file"], s["fp_w"], s["pres_chamber_sp"], s["detected_recipe_name"], s["ch4_sp"]),
                         ("PLC", 7308.0, 95, "m1", 35))
        self.assertEqual(body["points"][0]["stats"]["fp_w"], [7308.0, 7308.0, 7308.0, 1])

    def test_a_mix_of_ones_own_has_no_name(self):
        step = {"h2": 500, "ch4": 25, "n2": None, "co2": None, "ar": None, "pressure": 95, "power": 7300}
        body, = self.send(plc_frames(PE06, 1) + mw_frames(MW06), {"other": [step]})
        self.assertNotIn("detected_recipe_name", body["sample"])
        self.assertEqual(body["sample"]["ch4_sp"], 35)

    def test_nothing_heard_leaves_the_text_logs_to_it(self):
        for frames in (None, [], mw_frames(MW06)):
            self.assertFalse([b for b in self.send(frames) if "sample" in b])


if __name__ == "__main__":
    unittest.main()
