#!/usr/bin/env python3
"""Regression checks for the committed offline walking snapshot."""

import hashlib
import json
import math
from pathlib import Path


ROOT = Path(__file__).resolve().parent
data = json.loads((ROOT / "data.json").read_text(encoding="utf-8"))
walking = json.loads((ROOT / "walking.json").read_text(encoding="utf-8"))

assert walking["meta"]["inputSha256"] == hashlib.sha256((ROOT / "data.json").read_bytes()).hexdigest()
assert len(data["blocks"]) == walking["meta"]["resolvedBlocks"] == 485
assert len(walking["blocks"]) == len(data["blocks"])
assert walking["meta"]["walkingDistanceRangeM"][0] > 0
assert walking["meta"]["walkingDistanceRangeM"][1] > walking["meta"]["walkingDistanceRangeM"][0]

data_by_id = {str(block["id"]): block for block in data["blocks"]}
for block_id, route in walking["blocks"].items():
    block = data_by_id[block_id]
    assert route["mExact"] + 0.1 >= route["straightM"], (block_id, route)
    assert 0 <= route["originSnapM"] <= walking["meta"]["maxOriginSnapM"]
    assert 0 <= route["fountainSnapM"] <= walking["meta"]["maxFountainSnapM"]
    assert math.dist(route["path"][0], [block["x"], block["y"]]) < 0.1
    path_length = sum(math.dist(a, b) for a, b in zip(route["path"], route["path"][1:]))
    assert abs(path_length - route["mExact"]) < 1.0, (block_id, path_length, route["mExact"])
    assert route["path"][-1] != route["path"][0]

for scenario in walking["scenarios"]:
    ids = scenario["ids"]
    assert scenario["gain"] == scenario["gainResidents"]
    assert scenario["localGain"] == scenario["localGainResidents"]
    assert scenario["blocks"] == len(ids)
    assert scenario["localBlocks"] <= scenario["blocks"]
    assert scenario["localGain"] <= scenario["gain"]
    assert scenario["accessibleOnWalkableNetwork"] is True
    assert scenario["candidateType"].startswith("accessible OSM")
    assert all(walking["blocks"][block_id]["gap"] for block_id in ids)
    assert all(data_by_id[block_id]["name"] == scenario["name"] for block_id in scenario["localIds"])
    assert scenario["gain"] == sum(data_by_id[block_id]["pop"] for block_id in ids)

assert len(walking["scenarios"]) == 2
assert walking["scenarios"][0]["gain"] >= walking["scenarios"][1]["gain"]
assert sum(1 for scenario in walking["scenarios"] if scenario["winner"]) == 1
print("walking snapshot checks passed")
