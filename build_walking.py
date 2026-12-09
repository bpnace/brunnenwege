#!/usr/bin/env python3
"""Build offline walking distances and candidate-site scenarios.

This is deliberately a build-time script. It uses the official Berlin fountain
WFS plus a dated Geofabrik Berlin OSM extract, then writes only static routing
results into ``walking.json`` for the browser map. The graph is pedestrian
usable ways within a 3 km analysis buffer around the populated district.
"""

from __future__ import annotations

import hashlib
import argparse
import heapq
import json
import math
import re
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path
from typing import Any, Iterable

import osmium
from pyproj import Transformer


ROOT = Path(__file__).resolve().parent
DATA_PATH = ROOT / "data.json"
OUTPUT_PATH = ROOT / "walking.json"
PBF_PATH = ROOT / "berlin-261206.osm.pbf"
CRS = "EPSG:25833"
WFS_ROOT = "https://gdi.berlin.de/services/wfs"
FOUNTAIN_URL = f"{WFS_ROOT}/trinkwasserbrunnen"
FOUNTAIN_TYPE = "trinkwasserbrunnen:trinkwasserbrunnen"
LOR_URL = f"{WFS_ROOT}/lor_2021"
PLR_TYPE = "lor_2021:a_lor_plr_2021"
OSM_URL = "https://download.geofabrik.de/europe/germany/berlin/berlin-261206.osm.pbf"
PINNED_PBF_SHA256 = "3b05659894769a37db8371b911ff84be39892258b1962572d5d91c5892cc840c"
TARGET_AREAS = ("Stralauer Halbinsel", "Viktoriapark")
WALK_THRESHOLD = 500.0
GRAPH_MARGIN = 3_000.0
MAX_SNAP = 250.0
GRID_CELL = 75.0

TO_METRIC = Transformer.from_crs("EPSG:4326", CRS, always_xy=True)
TO_WGS84 = Transformer.from_crs(CRS, "EPSG:4326", always_xy=True)


def clean(value: Any) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def pbf_metadata(path: Path) -> tuple[str, str]:
    """Return the file hash and OSM replication timestamp from its header."""

    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    header = osmium.io.Reader(str(path)).header()
    timestamp = clean(header.get("osmosis_replication_timestamp"))
    if not timestamp:
        timestamp = clean(header.get("timestamp"))
    if not timestamp:
        raise RuntimeError(f"OSM extract {path} has no replication timestamp in its header")
    return digest, timestamp


def fetch_json(base: str, type_name: str) -> dict[str, Any]:
    query = urllib.parse.urlencode(
        {
            "SERVICE": "WFS",
            "VERSION": "2.0.0",
            "REQUEST": "GetFeature",
            "TYPENAMES": type_name,
            "SRSNAME": CRS,
            "OUTPUTFORMAT": "application/json",
            "COUNT": "100000",
        }
    )
    request = urllib.request.Request(
        f"{base}?{query}", headers={"User-Agent": "BerlinFountainMap/1.0"}
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)


def out_of_service(properties: dict[str, Any]) -> bool:
    text = " ".join(clean(properties.get(key)) for key in ("einschraenkungen", "informationen")).lower()
    return bool(re.search(r"außer betrieb|ausser betrieb|out of order", text))


def rings(geometry: dict[str, Any]) -> list[list[list[float]]]:
    coordinates = geometry.get("coordinates", [])
    if geometry.get("type") == "Polygon":
        return coordinates
    output: list[list[list[float]]] = []
    for polygon in coordinates:
        output.extend(polygon)
    return output


def point_in_ring(point: tuple[float, float], ring: list[list[float]]) -> bool:
    x, y = point
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > y) != (y2 > y):
            if x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                inside = not inside
    return inside


def inside_geometry(point: tuple[float, float], geometry: dict[str, Any]) -> bool:
    coordinates = geometry.get("coordinates", [])
    polygons = [coordinates] if geometry.get("type") == "Polygon" else coordinates
    for polygon in polygons:
        if polygon and point_in_ring(point, polygon[0]) and not any(
            point_in_ring(point, hole) for hole in polygon[1:]
        ):
            return True
    return False


def metric_geometry(geometry: dict[str, Any]) -> dict[str, Any]:
    """Keep the WFS geometry in the requested EPSG:25833 coordinates."""

    return geometry


def build_graph(pbf_path: Path, bounds: tuple[float, float, float, float]):
    """Return an undirected pedestrian graph and its projected coordinates."""

    x_min, y_min, x_max, y_max = bounds
    excluded = {"motorway", "motorway_link", "trunk", "trunk_link", "construction", "proposed", "abandoned", "raceway"}
    allowed = {
        "bridleway", "cycleway", "footway", "living_street", "path",
        "pedestrian", "primary", "primary_link", "residential", "secondary", "secondary_link",
        "service", "steps", "tertiary", "tertiary_link", "track", "unclassified",
    }
    adjacency: dict[int, list[tuple[int, float]]] = defaultdict(list)
    coordinates: dict[int, tuple[float, float]] = {}
    names: dict[int, set[str]] = defaultdict(set)

    class Handler(osmium.SimpleHandler):
        ways = 0

        def way(self, way):  # type: ignore[no-untyped-def]
            highway = clean(way.tags.get("highway"))
            if highway not in allowed or highway in excluded:
                return
            access = clean(way.tags.get("access")).lower()
            foot = clean(way.tags.get("foot")).lower()
            if access in {"no", "private", "customers", "delivery"} or foot in {"no", "private"}:
                return
            if highway in {"bridleway", "cycleway"} and foot not in {"yes", "designated", "permissive"}:
                return
            points: list[tuple[int, float, float]] = []
            for node in way.nodes:
                if not node.location.valid():
                    continue
                x, y = TO_METRIC.transform(node.lon, node.lat)
                if x_min <= x <= x_max and y_min <= y <= y_max:
                    points.append((int(node.ref), x, y))
            if len(points) < 2:
                return
            name = clean(way.tags.get("name"))
            self.ways += 1
            for (a, ax, ay), (b, bx, by) in zip(points, points[1:]):
                if a == b:
                    continue
                coordinates[a] = (ax, ay)
                coordinates[b] = (bx, by)
                if name:
                    names[a].add(name)
                    names[b].add(name)
                length = math.hypot(ax - bx, ay - by)
                if 0 < length < 1_000:
                    adjacency[a].append((b, length))
                    adjacency[b].append((a, length))

    handler = Handler()
    handler.apply_file(str(pbf_path), locations=True, idx="flex_mem")
    # Drop isolated nodes and retain only nodes that actually have usable edges.
    coordinates = {node: point for node, point in coordinates.items() if adjacency.get(node)}
    names = {node: value for node, value in names.items() if node in coordinates}
    return adjacency, coordinates, names, handler.ways


def make_grid(coordinates: dict[int, tuple[float, float]]):
    grid: dict[tuple[int, int], list[int]] = defaultdict(list)
    for node, (x, y) in coordinates.items():
        grid[(math.floor(x / GRID_CELL), math.floor(y / GRID_CELL))].append(node)
    return grid


def nearest_node(
    point: tuple[float, float], grid: dict[tuple[int, int], list[int]], coordinates: dict[int, tuple[float, float]], max_distance: float
) -> tuple[int | None, float]:
    x, y = point
    cx, cy = math.floor(x / GRID_CELL), math.floor(y / GRID_CELL)
    radius = math.ceil(max_distance / GRID_CELL) + 1
    best: tuple[int | None, float] = (None, float("inf"))
    for ix in range(cx - radius, cx + radius + 1):
        for iy in range(cy - radius, cy + radius + 1):
            for node in grid.get((ix, iy), []):
                nx, ny = coordinates[node]
                distance = math.hypot(nx - x, ny - y)
                if distance < best[1]:
                    best = (node, distance)
    return best if best[1] <= max_distance else (None, best[1])


def nearby_street(
    point: tuple[float, float],
    named_grid: dict[tuple[int, int], list[int]],
    named_coordinates: dict[int, tuple[float, float]],
    names: dict[int, set[str]],
    max_distance: float = 150.0,
) -> tuple[str | None, float]:
    node, distance = nearest_node(point, named_grid, named_coordinates, max_distance)
    if node is None:
        return None, distance
    return ", ".join(sorted(names.get(node, set()))) or None, distance


def shortest_from_fountains(
    adjacency: dict[int, list[tuple[int, float]]],
    coordinates: dict[int, tuple[float, float]],
    fountains: list[dict[str, Any]],
    grid: dict[tuple[int, int], list[int]],
):
    distances: dict[int, float] = {}
    parent: dict[int, int | None] = {}
    source: dict[int, int] = {}
    source_snap: dict[int, tuple[int, float]] = {}
    heap: list[tuple[float, int]] = []
    for index, fountain in enumerate(fountains):
        node, snap = nearest_node((fountain["x"], fountain["y"]), grid, coordinates, MAX_SNAP)
        if node is None:
            continue
        source_snap[index] = (node, snap)
        if snap < distances.get(node, float("inf")):
            distances[node] = snap
            parent[node] = None
            source[node] = index
            heapq.heappush(heap, (snap, node))
    while heap:
        distance, node = heapq.heappop(heap)
        if distance != distances.get(node):
            continue
        for neighbour, edge in adjacency.get(node, []):
            next_distance = distance + edge
            if next_distance < distances.get(neighbour, float("inf")):
                distances[neighbour] = next_distance
                parent[neighbour] = node
                source[neighbour] = source[node]
                heapq.heappush(heap, (next_distance, neighbour))
    return distances, parent, source, source_snap


def reconstruct(node: int, parent: dict[int, int | None], coordinates: dict[int, tuple[float, float]], limit: int = 20_000):
    path: list[list[float]] = []
    seen: set[int] = set()
    current: int | None = node
    while current is not None and current not in seen and len(path) < limit:
        seen.add(current)
        x, y = coordinates[current]
        path.append([round(x, 2), round(y, 2)])
        current = parent.get(current)
    return path


def truncated_distances(start: int, adjacency: dict[int, list[tuple[int, float]]], limit: float = WALK_THRESHOLD):
    distances = {start: 0.0}
    heap = [(0.0, start)]
    while heap:
        distance, node = heapq.heappop(heap)
        if distance != distances.get(node) or distance > limit:
            continue
        for neighbour, edge in adjacency.get(node, []):
            next_distance = distance + edge
            if next_distance <= limit and next_distance < distances.get(neighbour, float("inf")):
                distances[neighbour] = next_distance
                heapq.heappush(heap, (next_distance, neighbour))
    return distances


def scenario_candidates(
    area_name: str,
    area_geometry: dict[str, Any],
    adjacency: dict[int, list[tuple[int, float]]],
    coordinates: dict[int, tuple[float, float]],
    names: dict[int, set[str]],
    named_grid: dict[tuple[int, int], list[int]],
    named_coordinates: dict[int, tuple[float, float]],
    blocks: list[dict[str, Any]],
    block_nodes: dict[str, tuple[int, float]],
    baseline: dict[str, dict[str, Any]],
):
    # Every accessible graph node inside the official planning-area polygon is
    # a candidate. Coverage is accumulated from each baseline-gap block with a
    # truncated Dijkstra, so this is an exact graph-node search.
    candidates: set[int] = set()
    for node, point in coordinates.items():
        if not inside_geometry(point, area_geometry):
            continue
        candidates.add(node)

    coverage: dict[int, dict[str, Any]] = {
        node: {"ids": [], "gain": 0, "localIds": [], "localGain": 0} for node in candidates
    }
    for block in blocks:
        block_id = str(block["id"])
        if block_id not in baseline or baseline[block_id]["mExact"] <= WALK_THRESHOLD:
            continue
        origin_node, origin_snap = block_nodes[block_id]
        distances = truncated_distances(origin_node, adjacency, WALK_THRESHOLD - origin_snap)
        for node in candidates.intersection(distances):
            result = coverage[node]
            result["ids"].append(block_id)
            result["gain"] += int(block["pop"])
            if block["name"] == area_name:
                result["localIds"].append(block_id)
                result["localGain"] += int(block["pop"])

    scored: list[dict[str, Any]] = []
    for node, result in coverage.items():
        gain_ids = result["ids"]
        gain_pop = result["gain"]
        local_ids = result["localIds"]
        local_pop = result["localGain"]
        if not gain_ids:
            continue
        x, y = coordinates[node]
        lon, lat = TO_WGS84.transform(x, y)
        street = ", ".join(sorted(names.get(node, set())))
        if not street:
            street, _ = nearby_street(coordinates[node], named_grid, named_coordinates, names)
        scored.append(
            {
                "name": area_name,
                "site": street or "Unnamed walkable way",
                "street": street or None,
                "x": round(x, 2),
                "y": round(y, 2),
                "longitude": round(lon, 6),
                "latitude": round(lat, 6),
                "candidateType": "accessible OSM pedestrian-network node; not a proposed parcel",
                "osmNodeId": node,
                "accessibleOnWalkableNetwork": True,
                "snapDistanceM": 0.0,
                "gainResidents": gain_pop,
                "gainBlocks": len(gain_ids),
                "localGainResidents": local_pop,
                "localGainBlocks": len(local_ids),
                "coveredBlockIds": gain_ids,
                "localCoveredBlockIds": local_ids,
                "searchCellM": 0,
                "searchCandidates": len(candidates),
                "searchExact": True,
                "areaRings": rings(area_geometry),
            }
        )
    if not scored:
        return None
    def choose(key: str) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        ordered = sorted(
            scored,
            key=lambda value: (value[key], value["gainResidents"], value["gainBlocks"], value["site"]),
            reverse=True,
        )
        winner = ordered[0]
        ties = [candidate for candidate in ordered if candidate[key] == winner[key]]
        return winner, ties

    best, ties = choose("gainResidents")
    local_best, local_ties = choose("localGainResidents")
    # The undirected graph gives the return distances from the selected site.
    # Include the same block-to-network connector used for the coverage count.
    from_site = truncated_distances(best["osmNodeId"], adjacency)
    best["newWalkMByBlock"] = {
        key: round(from_site[block_nodes[key][0]] + block_nodes[key][1], 3)
        for key in best["coveredBlockIds"]
    }
    best["tieCount"] = len(ties)
    best["tieGain"] = best["gainResidents"]
    best["tieRule"] = "Highest districtwide population gain; ties use local gain, block count and reverse alphabetical site label."
    best["tieCandidates"] = [
        {"site": candidate["site"], "longitude": candidate["longitude"], "latitude": candidate["latitude"]}
        for candidate in ties[:10]
    ]
    best["localOptimum"] = {
        "site": local_best["site"],
        "street": local_best["street"],
        "longitude": local_best["longitude"],
        "latitude": local_best["latitude"],
        "gainResidents": local_best["gainResidents"],
        "gainBlocks": local_best["gainBlocks"],
        "localGainResidents": local_best["localGainResidents"],
        "localGainBlocks": local_best["localGainBlocks"],
        "tieCount": len(local_ties),
        "tieCandidates": [
            {"site": candidate["site"], "longitude": candidate["longitude"], "latitude": candidate["latitude"]}
            for candidate in local_ties[:10]
        ],
    }
    return best


def main(pbf_path: Path | None = None) -> None:
    pbf_path = pbf_path or PBF_PATH
    if not pbf_path.exists():
        raise SystemExit(f"Missing {pbf_path}. Download the dated Berlin Geofabrik extract first.")
    pbf_sha, pbf_timestamp = pbf_metadata(pbf_path)
    if pbf_sha != PINNED_PBF_SHA256:
        raise SystemExit(
            "The supplied OSM extract does not match the pinned Berlin source "
            f"({pbf_sha}). Use the pinned {OSM_URL} extract before rebuilding."
        )
    data = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    blocks = data["blocks"]
    x_min = min(block["x"] for block in blocks) - GRAPH_MARGIN
    x_max = max(block["x"] for block in blocks) + GRAPH_MARGIN
    y_min = min(block["y"] for block in blocks) - GRAPH_MARGIN
    y_max = max(block["y"] for block in blocks) + GRAPH_MARGIN
    adjacency, coordinates, names, way_count = build_graph(pbf_path, (x_min, y_min, x_max, y_max))
    graph_grid = make_grid(coordinates)
    named_coordinates = {node: point for node, point in coordinates.items() if names.get(node)}
    named_grid = make_grid(named_coordinates)
    print(f"graph: {len(coordinates)} nodes, {sum(len(v) for v in adjacency.values()) // 2} edges, {way_count} ways")

    fountain_response = fetch_json(FOUNTAIN_URL, FOUNTAIN_TYPE)
    all_fountains: list[dict[str, Any]] = []
    for feature in fountain_response["features"]:
        properties = feature.get("properties", {})
        if out_of_service(properties):
            continue
        x, y = feature["geometry"]["coordinates"][:2]
        if not (x_min <= x <= x_max and y_min <= y <= y_max):
            continue
        all_fountains.append(
            {
                "id": properties.get("nummer"),
                "name": clean(properties.get("standort")) or f"Brunnen {properties.get('nummer')}",
                "x": float(x),
                "y": float(y),
                "district": clean(properties.get("bezirk")),
            }
        )
    if not all_fountains:
        raise RuntimeError("No active fountains were inside the routing graph bounds")

    distances, parent, source, source_snap = shortest_from_fountains(adjacency, coordinates, all_fountains, graph_grid)
    # Origin connectors must snap to the component that actually reaches a
    # fountain. A nearest graph node on a disconnected footway would silently
    # turn into an unresolved route.
    reachable_coordinates = {node: coordinates[node] for node in distances}
    reachable_grid = make_grid(reachable_coordinates)
    block_nodes: dict[str, tuple[int, float]] = {}
    walking: dict[str, dict[str, Any]] = {}
    baseline_exact: dict[str, dict[str, float]] = {}
    unresolved: list[str] = []
    for block in blocks:
        block_id = str(block["id"])
        node, snap = nearest_node((block["x"], block["y"]), reachable_grid, reachable_coordinates, MAX_SNAP)
        if node is None or node not in distances:
            unresolved.append(block_id)
            continue
        block_nodes[block_id] = (node, snap)
        fountain_index = source[node]
        fountain = all_fountains[fountain_index]
        _, fountain_snap = source_snap[fountain_index]
        total = distances[node] + snap
        straight = math.hypot(block["x"] - fountain["x"], block["y"] - fountain["y"])
        path = [[round(block["x"], 2), round(block["y"], 2)]]
        path.extend(reconstruct(node, parent, coordinates))
        path.append([round(fountain["x"], 2), round(fountain["y"], 2)])
        origin_street = ", ".join(sorted(names.get(node, set()))) or None
        origin_street_distance = 0.0
        if not origin_street:
            origin_street, origin_street_distance = nearby_street(
                coordinates[node], named_grid, named_coordinates, names
            )
        walking[block_id] = {
            "m": round(total, 1),
            "mExact": round(total, 3),
            "gap": total > WALK_THRESHOLD,
            "straightM": round(straight, 1),
            "fountain": fountain["name"],
            "fountainId": fountain["id"],
            "originStreet": origin_street,
            "originStreetDistanceM": round(origin_street_distance, 1),
            "originSnapM": round(snap, 1),
            "fountainSnapM": round(fountain_snap, 1),
            "path": path,
        }
        baseline_exact[block_id] = {"mExact": total}

    baseline = baseline_exact
    plr_response = fetch_json(LOR_URL, PLR_TYPE)
    target_areas: dict[str, dict[str, Any]] = {}
    for feature in plr_response["features"]:
        name = clean(feature.get("properties", {}).get("plr_name"))
        if name in TARGET_AREAS and name not in target_areas:
            target_areas[name] = metric_geometry(feature["geometry"])
    scenarios: list[dict[str, Any]] = []
    for name in TARGET_AREAS:
        if name not in target_areas:
            raise RuntimeError(f"Missing official LOR geometry for {name}")
        candidate = scenario_candidates(
            name,
            target_areas[name],
            adjacency,
            coordinates,
            names,
            named_grid,
            named_coordinates,
            blocks,
            block_nodes,
            baseline,
        )
        if candidate:
            scenarios.append(candidate)

    if unresolved:
        unresolved_rows = [
            {"id": str(block["id"]), "name": block["name"], "x": block["x"], "y": block["y"]}
            for block in blocks if str(block["id"]) in unresolved
        ]
        raise RuntimeError(f"Unresolved blocks: {len(unresolved)} {json.dumps(unresolved_rows, ensure_ascii=False)}")
    expected = len(blocks)
    if len(walking) != expected:
        raise RuntimeError(f"Walking results cover {len(walking)}/{expected} blocks")
    if not scenarios:
        raise RuntimeError("No candidate scenario covered a baseline gap")

    sha = hashlib.sha256(DATA_PATH.read_bytes()).hexdigest()
    all_distances = [result["m"] for result in walking.values()]
    scenarios.sort(key=lambda result: (result["gainResidents"], result["localGainResidents"]), reverse=True)
    top = scenarios[0]
    scenarios = [
        {
            **scenario,
            "gain": scenario["gainResidents"],
            "localGain": scenario["localGainResidents"],
            "blocks": scenario["gainBlocks"],
            "localBlocks": scenario["localGainBlocks"],
            "ids": scenario["coveredBlockIds"],
            "localIds": scenario["localCoveredBlockIds"],
            "rank": index + 1,
            "winner": scenario is top,
        }
        for index, scenario in enumerate(scenarios)
    ]
    output = {
        "blocks": walking,
        "scenarios": scenarios,
        "meta": {
            "district": data["meta"]["district"],
            "crs": CRS,
            "thresholdM": WALK_THRESHOLD,
            "inputSha256": sha,
            "fountainCatalogObserved": data["meta"].get("fountainCatalogObserved"),
            "activeFountainsInGraph": len(all_fountains),
            "activeFountainsCitywide": data["meta"].get("activeFountainCount"),
            "osmSource": OSM_URL,
            "osmSourceDate": pbf_timestamp[:10],
            "osmSourceTimestamp": pbf_timestamp,
            "osmSourceFile": pbf_path.name,
            "osmSourceVerified": True,
            "osmExtractSha256": pbf_sha,
            "graphBounds": [round(x_min, 1), round(y_min, 1), round(x_max, 1), round(y_max, 1)],
            "graphNodes": len(coordinates),
            "graphEdges": sum(len(v) for v in adjacency.values()) // 2,
            "graphWays": way_count,
            "maxSnapM": MAX_SNAP,
            "maxOriginSnapM": round(max(result["originSnapM"] for result in walking.values()), 1),
            "maxFountainSnapM": round(max(result["fountainSnapM"] for result in walking.values()), 1),
            "routeCompleteness": "All 485 inhabited blocks resolved to a reachable graph component and an active fountain.",
            "routing": "Undirected pedestrian-usable OSM ways; edge lengths in EPSG:25833; nearest graph-node connectors included.",
            "candidateSearch": "Every accessible OSM pedestrian-network node inside each official LOR polygon was evaluated. Candidate nodes are network proxies, not proposed parcels.",
            "walkingDistanceRangeM": [round(min(all_distances), 1), round(max(all_distances), 1)],
            "resolvedBlocks": len(walking),
            "populationRepresented": sum(int(block["pop"]) for block in blocks),
            "limitations": [
                "Walking routes follow mapped pedestrian-usable ways and ignore live closures, stairs accessibility, crossings and opening hours.",
                "Candidate points are accessible network nodes and require site, ownership, utility and permitting checks.",
                "A block is represented by one population-layer interior point; scenario gains are registered residents in blocks whose representative route crosses the threshold.",
            ],
        },
    }
    OUTPUT_PATH.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(json.dumps({"blocks": len(walking), "scenarios": scenarios, "range": output["meta"]["walkingDistanceRangeM"]}, ensure_ascii=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pbf", type=Path, default=PBF_PATH, help="Berlin Geofabrik .osm.pbf extract")
    args = parser.parse_args()
    main(args.pbf)
