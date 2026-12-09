"""Konsistenzprüfung der veröffentlichten Wege und Standortszenarien."""

import json
import math
import unittest
from pathlib import Path


class Wegeausgabe(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        project = Path(__file__).parent
        data = json.loads((project / "data.json").read_text())
        cls.blocks = {b["id"]: b for b in data["blocks"]}
        cls.walking = json.loads((project / "walking.json").read_text())

    def test_fusswege_beginnen_am_block_und_sind_mindestens_so_lang_wie_luftlinie(self):
        self.assertEqual(self.blocks.keys(), self.walking["blocks"].keys())
        for key, route in self.walking["blocks"].items():
            with self.subTest(block=key):
                block = self.blocks[key]
                if route["m"] is None:
                    self.assertFalse(route["path"])
                    continue
                self.assertGreaterEqual(route["m"] + 1, block["distance"])
                self.assertLess(math.dist(route["path"][0], (block["x"], block["y"])), 1)
                self.assertGreater(len(route["path"]), 1)
                length = sum(math.dist(a, b) for a, b in zip(route["path"], route["path"][1:]))
                self.assertAlmostEqual(length, route["m"], delta=1)

    def test_standortgewinn_zaehlt_neu_erreichte_bloecke_genau_einmal(self):
        scenarios = self.walking["scenarios"]
        self.assertEqual({s["name"] for s in scenarios}, {"Stralauer Halbinsel", "Viktoriapark"})
        for scenario in scenarios:
            ids = scenario["ids"]
            self.assertEqual(len(ids), len(set(ids)))
            blocks = [self.blocks[key] for key in ids]
            self.assertEqual(sum(b["pop"] for b in blocks), scenario["gain"])
            self.assertEqual(sum(b["pop"] for b in blocks if b["name"] == scenario["name"]), scenario["localGain"])
            for key in ids:
                self.assertGreaterEqual(self.walking["blocks"][key]["m"], 500)

    def test_szenariowege_decken_alle_neu_versorgten_bloecke_ab(self):
        threshold = self.walking['meta']['thresholdM']
        for site in self.walking['scenarios']:
            after = site['newWalkMByBlock']
            self.assertEqual(set(after), set(site['coveredBlockIds']))
            for block_id, distance in after.items():
                block = self.blocks[block_id]
                direct = math.hypot(site['x'] - block['x'], site['y'] - block['y'])
                self.assertGreaterEqual(distance + 0.02, direct)
                self.assertLessEqual(distance, threshold)
                self.assertGreater(self.walking['blocks'][block_id]['mExact'], threshold)
