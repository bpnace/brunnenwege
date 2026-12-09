#!/usr/bin/env python3
"""Extract clipped Berlin water surfaces and named waterways for the atlas."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import struct
from pathlib import Path
from typing import Any

import osmium
from pyproj import Transformer


ROOT = Path(__file__).resolve().parent
DATA_PATH = ROOT / "data.json"
OUTPUT_PATH = ROOT / "water.json"
DEFAULT_PBF = ROOT / "berlin-261206.osm.pbf"
CRS = "EPSG:25833"
OSM_URL = "https://download.geofabrik.de/europe/germany/berlin/berlin-261206.osm.pbf"
TO_METRIC = Transformer.from_crs("EPSG:4326", CRS, always_xy=True)
MARGIN = 350.0


def bbox_from_data(data: dict[str, Any]) -> tuple[float, float, float, float]:
    points = [point for block in data["blocks"] for ring in block["rings"] for point in ring]
    xs = [point[0] for point in points]
    ys = [point[1] for point in points]
    return min(xs) - MARGIN, min(ys) - MARGIN, max(xs) + MARGIN, max(ys) + MARGIN


def clip_point(point: tuple[float, float], axis: int, value: float, keep_greater: bool) -> bool:
    return point[axis] >= value if keep_greater else point[axis] <= value


def clip_ring(ring: list[list[float]], bounds: tuple[float, float, float, float]) -> list[list[float]]:
    """Clip one closed ring to the rectangular atlas window."""
    xmin, ymin, xmax, ymax = bounds
    output = [(float(point[0]), float(point[1])) for point in ring]
    if output and output[0] != output[-1]:
        output.append(output[0])
    for axis, value, keep_greater in ((0, xmin, True), (0, xmax, False), (1, ymin, True), (1, ymax, False)):
        if not output:
            break
        clipped: list[tuple[float, float]] = []
        previous = output[-1]
        previous_inside = clip_point(previous, axis, value, keep_greater)
        for current in output:
            current_inside = clip_point(current, axis, value, keep_greater)
            if current_inside != previous_inside:
                delta = current[axis] - previous[axis]
                if delta:
                    ratio = (value - previous[axis]) / delta
                    intersection = (
                        previous[0] + ratio * (current[0] - previous[0]),
                        previous[1] + ratio * (current[1] - previous[1]),
                    )
                    clipped.append(intersection)
            if current_inside:
                clipped.append(current)
            previous, previous_inside = current, current_inside
        output = clipped
    if len(output) < 4:
        return []
    output[0] = output[-1]
    return [[round(x, 2), round(y, 2)] for x, y in output]


def ring_area(ring: list[list[float]]) -> float:
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:])) / 2)


def parse_wkb_geometry(raw: bytes, offset: int = 0) -> tuple[list[list[list[tuple[float, float]]]], int]:
    """Parse the Polygon/MultiPolygon WKB emitted by osmium's WKBFactory."""
    endian = "<" if raw[offset] == 1 else ">"
    geometry_type = struct.unpack_from(endian + "I", raw, offset + 1)[0] & 0xFF
    offset += 5
    if geometry_type == 6:  # MultiPolygon
        count = struct.unpack_from(endian + "I", raw, offset)[0]
        offset += 4
        polygons: list[list[list[tuple[float, float]]]] = []
        for _ in range(count):
            parsed, offset = parse_wkb_geometry(raw, offset)
            polygons.extend(parsed)
        return polygons, offset
    if geometry_type != 3:  # Polygon
        raise ValueError(f"Unsupported WKB geometry type {geometry_type}")
    ring_count = struct.unpack_from(endian + "I", raw, offset)[0]
    offset += 4
    polygon: list[list[tuple[float, float]]] = []
    for _ in range(ring_count):
        point_count = struct.unpack_from(endian + "I", raw, offset)[0]
        offset += 4
        ring: list[tuple[float, float]] = []
        for _ in range(point_count):
            x, y = struct.unpack_from(endian + "dd", raw, offset)
            offset += 16
            ring.append((x, y))
        polygon.append(ring)
    return [polygon], offset


def clip_area(raw: bytes, bounds: tuple[float, float, float, float]) -> list[tuple[list[list[float]], str]]:
    polygons, _ = parse_wkb_geometry(raw)
    output: list[tuple[list[list[float]], str]] = []
    for polygon in polygons:
        for index, ring in enumerate(polygon):
            metric_ring = [list(TO_METRIC.transform(x, y)) for x, y in ring]
            clipped = clip_ring(metric_ring, bounds)
            if clipped and ring_area(clipped) >= 4:
                output.append((clipped, "outer" if index == 0 else "hole"))
    return output


def clip_segment(a: tuple[float, float], b: tuple[float, float], bounds: tuple[float, float, float, float]) -> tuple[tuple[float, float], tuple[float, float]] | None:
    xmin, ymin, xmax, ymax = bounds
    dx, dy = b[0] - a[0], b[1] - a[1]
    t0, t1 = 0.0, 1.0
    for p, q in ((-dx, a[0] - xmin), (dx, xmax - a[0]), (-dy, a[1] - ymin), (dy, ymax - a[1])):
        if p == 0:
            if q < 0:
                return None
            continue
        t = q / p
        if p < 0:
            t0 = max(t0, t)
        else:
            t1 = min(t1, t)
        if t0 > t1:
            return None
    return (a[0] + t0 * dx, a[1] + t0 * dy), (a[0] + t1 * dx, a[1] + t1 * dy)


def clip_path(points: list[tuple[float, float]], bounds: tuple[float, float, float, float]) -> list[list[float]]:
    output: list[list[float]] = []
    for a, b in zip(points, points[1:]):
        clipped = clip_segment(a, b, bounds)
        if not clipped:
            continue
        start, end = clipped
        if not output or math.dist(output[-1], start) > 0.01:
            output.append([round(start[0], 2), round(start[1], 2)])
        output.append([round(end[0], 2), round(end[1], 2)])
    return output if len(output) >= 2 else []


def extract(pbf: Path) -> dict[str, Any]:
    data = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    bounds = bbox_from_data(data)
    factory = osmium.geom.WKBFactory()
    rings: list[list[list[float]]] = []
    ring_types: list[str] = []
    areas: list[dict[str, Any]] = []
    waterways: list[dict[str, Any]] = []
    seen_areas: set[tuple[tuple[tuple[float, float], ...], ...]] = set()

    class Handler(osmium.SimpleHandler):
        def way(self, way):  # type: ignore[no-untyped-def]
            waterway = str(way.tags.get("waterway", ""))
            if waterway not in {"river", "canal"}:
                return
            points = []
            for node in way.nodes:
                if node.location.valid():
                    points.append(TO_METRIC.transform(node.lon, node.lat))
            path = clip_path(points, bounds)
            if path:
                waterways.append({
                    "id": int(way.id),
                    "name": str(way.tags.get("name", "")),
                    "kind": waterway,
                    "path": path,
                })

        def area(self, area):  # type: ignore[no-untyped-def]
            tags = area.tags
            if tags.get("natural") != "water" and tags.get("waterway") not in {"riverbank", "canal", "river"} and tags.get("landuse") != "reservoir":
                return
            try:
                raw = bytes.fromhex(factory.create_multipolygon(area))
                clipped = clip_area(raw, bounds)
            except (RuntimeError, ValueError):
                return
            if not clipped:
                return
            # The area assembler can expose the same relation and member area.
            # Deduplicate the clipped rings before flattening them for SVG.
            geometry_key = tuple(tuple(tuple(point) for point in ring) for ring, _kind in clipped)
            if geometry_key in seen_areas:
                return
            seen_areas.add(geometry_key)
            start = len(rings)
            for ring, kind in clipped:
                rings.append(ring)
                ring_types.append(kind)
            areas.append({
                "id": int(area.id),
                "name": str(tags.get("name", "")),
                "start": start,
                "count": len(clipped),
                "kind": str(tags.get("waterway") or tags.get("natural") or tags.get("landuse") or "water"),
            })

    handler = Handler()
    handler.apply_file(str(pbf), locations=True, idx="flex_mem")
    # SimpleHandler's apply_file pass covers ways. Area geometries need the
    # FileProcessor area assembler, which resolves closed ways and relations.
    for item in osmium.FileProcessor(str(pbf)).with_locations("flex_mem").with_areas():
        if item.is_area():
            handler.area(item)
    header = osmium.io.Reader(str(pbf)).header()
    timestamp = str(header.get("osmosis_replication_timestamp", ""))
    output = {
        "rings": rings,
        "ringTypes": ring_types,
        "areas": areas,
        "waterways": waterways,
        "bbox": [round(x, 2) for x in bounds],
        "crs": CRS,
        "source": "© OpenStreetMap-Mitwirkende, Berlin-Auszug von Geofabrik",
        "sourceUrl": "https://download.geofabrik.de/europe/germany/berlin/berlin-261206.osm.pbf",
        "license": "Open Database License 1.0",
        "osmSourceDate": timestamp[:10],
        "osmSourceTimestamp": timestamp,
        "osmExtractSha256": hashlib.sha256(pbf.read_bytes()).hexdigest(),
        "areaCount": len(areas),
        "waterwayCount": len(waterways),
    }
    OUTPUT_PATH.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return output


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pbf", type=Path, default=DEFAULT_PBF)
    args = parser.parse_args()
    if not args.pbf.exists():
        raise SystemExit(f"Missing {args.pbf}. Provide the dated Berlin Geofabrik extract with --pbf.")
    result = extract(args.pbf)
    print(json.dumps({key: result[key] for key in ("areaCount", "waterwayCount", "bbox", "osmSourceTimestamp")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
