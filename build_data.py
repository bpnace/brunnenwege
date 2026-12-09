#!/usr/bin/env python3
"""Build Friedrichshain-Kreuzberg drinking-fountain gap data.

The browser map consumes the generated data.json only. Network access is
limited to this build step, which pulls public Berlin WFS services.
"""

from __future__ import annotations

import json
import math
import re
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any


CRS = "EPSG:25833"
WFS_ROOT = "https://gdi.berlin.de/services/wfs"
OUTPUT = Path(__file__).with_name("data.json")

POP_URL = f"{WFS_ROOT}/ua_einwohnerdichte_2025"
FOUNTAIN_URL = f"{WFS_ROOT}/trinkwasserbrunnen"
LOR_URL = f"{WFS_ROOT}/lor_2021"

POP_TYPE = "ua_einwohnerdichte_2025:ua_einwohnerdichte_2025"
FOUNTAIN_TYPE = "trinkwasserbrunnen:trinkwasserbrunnen"
PLR_TYPE = "lor_2021:a_lor_plr_2021"

# This includes a narrow buffer around the district, so fountains just outside
# its boundary can be used as the nearest supply point.
DISTRICT_BBOX = (388_000, 5_814_000, 399_000, 5_823_000)
TARGET_DISTRICT = "02 - Friedrichshain-Kreuzberg"


def fetch_json(base: str, type_name: str, **extra: str) -> dict[str, Any]:
    params = {
        "SERVICE": "WFS",
        "VERSION": "2.0.0",
        "REQUEST": "GetFeature",
        "TYPENAMES": type_name,
        "OUTPUTFORMAT": "application/json",
        "COUNT": "100000",
    }
    params.update(extra)
    url = f"{base}?{urllib.parse.urlencode(params)}"
    request = urllib.request.Request(url, headers={"User-Agent": "BerlinFountainMap/1.0"})
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)


def fetch_population() -> tuple[list[dict[str, Any]], int]:
    x1, y1, x2, y2 = DISTRICT_BBOX
    result = fetch_json(
        POP_URL,
        POP_TYPE,
        BBOX=f"{x1},{y1},{x2},{y2},{CRS}",
    )
    return result["features"], int(result.get("numberMatched", len(result["features"])))


def fetch_fountains() -> tuple[list[dict[str, Any]], int]:
    result = fetch_json(FOUNTAIN_URL, FOUNTAIN_TYPE)
    return result["features"], int(result.get("numberMatched", len(result["features"])))


def fetch_plr() -> tuple[list[dict[str, Any]], int]:
    result = fetch_json(LOR_URL, PLR_TYPE)
    return result["features"], int(result.get("numberMatched", len(result["features"])))


def area_and_centroid(ring: list[list[float]]) -> tuple[float, tuple[float, float]]:
    """Return signed area and centroid for one closed linear ring."""
    if len(ring) < 4:
        return 0.0, tuple(ring[0]) if ring else (0.0, 0.0)
    area2 = 0.0
    cx = 0.0
    cy = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        cross = x1 * y2 - x2 * y1
        area2 += cross
        cx += (x1 + x2) * cross
        cy += (y1 + y2) * cross
    if abs(area2) < 1e-9:
        return 0.0, (
            sum(p[0] for p in ring) / len(ring),
            sum(p[1] for p in ring) / len(ring),
        )
    return area2 / 2.0, (cx / (3.0 * area2), cy / (3.0 * area2))


def point_in_ring(point: tuple[float, float], ring: list[list[float]]) -> bool:
    x, y = point
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > y) != (y2 > y):
            crossing_x = (x2 - x1) * (y - y1) / (y2 - y1) + x1
            if x < crossing_x:
                inside = not inside
    return inside


def scanline_intersections(ring: list[list[float]], y: float) -> list[float]:
    """Return x intersections for a horizontal scanline.

    The half-open y rule avoids counting a vertex twice when the scanline
    crosses polygon corners.
    """
    intersections: list[float] = []
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if y1 == y2:
            continue
        if (y1 <= y < y2) or (y2 <= y < y1):
            intersections.append(x1 + (y - y1) * (x2 - x1) / (y2 - y1))
    return sorted(intersections)


def point_in_polygon(point: tuple[float, float], polygon: list[list[list[float]]]) -> bool:
    if not polygon or not point_in_ring(point, polygon[0]):
        return False
    return not any(point_in_ring(point, hole) for hole in polygon[1:])


def polygons(geometry: dict[str, Any]) -> list[list[list[list[float]]]]:
    coords = geometry.get("coordinates", [])
    if geometry.get("type") == "Polygon":
        return [coords]
    return coords


def representative_point(geometry: dict[str, Any]) -> tuple[float, float]:
    choices: list[tuple[float, tuple[float, float]]] = []
    for polygon in polygons(geometry):
        if not polygon:
            continue
        signed_area, centroid = area_and_centroid(polygon[0])
        outer_area = abs(signed_area)
        if point_in_polygon(centroid, polygon):
            choices.append((outer_area, centroid))
            continue

        # A centroid can fall outside a concave block or inside a hole. Scan
        # several horizontal slices and choose the midpoint of a valid span.
        ys = [point[1] for point in polygon[0]]
        low, high = min(ys), max(ys)
        found = False
        if high > low:
            for fraction in (0.13, 0.27, 0.41, 0.53, 0.65, 0.77, 0.89):
                y = low + (high - low) * fraction
                outer_x = scanline_intersections(polygon[0], y)
                for left, right in zip(outer_x[::2], outer_x[1::2]):
                    candidate = ((left + right) / 2.0, y)
                    if point_in_polygon(candidate, polygon):
                        choices.append((outer_area, candidate))
                        found = True
                        break
                if found:
                    break
        if not found:
            # Last-resort edge walk. This still verifies the candidate rather
            # than emitting a point that lies outside the exterior ring.
            for point in polygon[0][:-1]:
                for other in polygon[0][:-1]:
                    candidate = (
                        point[0] * 0.25 + other[0] * 0.75,
                        point[1] * 0.25 + other[1] * 0.75,
                    )
                    if point_in_polygon(candidate, polygon):
                        choices.append((outer_area, candidate))
                        found = True
                        break
                if found:
                    break
    if not choices:
        return (0.0, 0.0)
    return max(choices, key=lambda item: item[0])[1]


def outer_rings(geometry: dict[str, Any]) -> list[list[list[float]]]:
    """Flatten MultiPolygon geometry into its exterior rings."""
    return [polygon[0] for polygon in polygons(geometry) if polygon and polygon[0]]


def all_rings(
    geometry: dict[str, Any],
    primary_point: tuple[float, float] | None = None,
) -> tuple[list[list[list[float]]], list[str]]:
    """Flatten rings while keeping the selected polygon first.

    The parallel ring_types array lets the browser use even-odd filling
    while still knowing which rings are exterior boundaries.
    """
    ordered = polygons(geometry)
    if primary_point is not None:
        ordered = sorted(
            ordered,
            key=lambda polygon: not point_in_polygon(primary_point, polygon),
        )
    rings: list[list[list[float]]] = []
    ring_types: list[str] = []
    for polygon in ordered:
        for index, ring in enumerate(polygon):
            if ring:
                rings.append(ring)
                ring_types.append("outer" if index == 0 else "hole")
    return rings, ring_types


def geometry_bbox(geometry: dict[str, Any]) -> tuple[float, float, float, float]:
    points = [point for ring in outer_rings(geometry) for point in ring]
    return (
        min(point[0] for point in points),
        min(point[1] for point in points),
        max(point[0] for point in points),
        max(point[1] for point in points),
    )


def find_plr(point: tuple[float, float], plrs: list[dict[str, Any]]) -> dict[str, Any] | None:
    for feature in plrs:
        geometry = feature["geometry"]
        x1, y1, x2, y2 = geometry_bbox(geometry)
        if not x1 <= point[0] <= x2 or not y1 <= point[1] <= y2:
            continue
        for polygon in polygons(geometry):
            if not polygon or not point_in_ring(point, polygon[0]):
                continue
            if any(point_in_ring(point, hole) for hole in polygon[1:]):
                continue
            return feature
    return None


def clean_text(value: Any) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def is_out_of_service(feature: dict[str, Any]) -> bool:
    props = feature.get("properties", {})
    text = " ".join(
        clean_text(props.get(key))
        for key in ("einschraenkungen", "informationen")
    ).lower()
    return bool(re.search(r"außer betrieb|ausser betrieb|out of order", text))


def round_ring(ring: list[list[float]]) -> list[list[float]]:
    return [[round(point[0], 2), round(point[1], 2)] for point in ring]


def main() -> None:
    population, population_matched = fetch_population()
    all_fountains, fountains_matched = fetch_fountains()
    all_plrs, plr_matched = fetch_plr()
    plrs = [
        feature
        for feature in all_plrs
        if feature.get("properties", {}).get("bez") == TARGET_DISTRICT
    ]
    active = [feature for feature in all_fountains if not is_out_of_service(feature)]

    district_blocks: list[dict[str, Any]] = []
    for feature in population:
        props = feature.get("properties", {})
        pop = int(round(float(props.get("ew2025") or 0)))
        if pop <= 0:
            continue
        point = representative_point(feature["geometry"])
        plr = find_plr(point, plrs)
        if plr is None:
            continue
        plr_props = plr["properties"]
        nearest = min(
            active,
            key=lambda fountain: math.hypot(
                point[0] - fountain["geometry"]["coordinates"][0],
                point[1] - fountain["geometry"]["coordinates"][1],
            ),
        )
        nearest_props = nearest["properties"]
        distance = math.hypot(
            point[0] - nearest["geometry"]["coordinates"][0],
            point[1] - nearest["geometry"]["coordinates"][1],
        )
        area_ha = float(props.get("ha") or 0)
        density = float(props.get("ew_ha_2025") or 0)
        rings, ring_types = all_rings(feature["geometry"], point)
        district_blocks.append(
            {
                "id": feature.get("id") or props.get("schluessel"),
                "name": clean_text(plr_props.get("plr_name")) or "Friedrichshain-Kreuzberg",
                "x": round(point[0], 2),
                "y": round(point[1], 2),
                "rings": [round_ring(ring) for ring in rings],
                "ringTypes": ring_types,
                "distance": round(distance, 1),
                "fountain": clean_text(nearest_props.get("standort")) or f"Fountain {nearest_props.get('nummer')}",
                "pop": pop,
                "density": round(density, 2),
                "areaHa": round(area_ha, 3),
            }
        )

    # Keep the display layer legible while still showing nearby cross-boundary
    # supply points used by the nearest-distance calculation.
    district_bounds = (
        min(block["x"] for block in district_blocks),
        min(block["y"] for block in district_blocks),
        max(block["x"] for block in district_blocks),
        max(block["y"] for block in district_blocks),
    )
    margin = 1_500
    display_fountains: list[dict[str, Any]] = []
    for feature in active:
        x, y = feature["geometry"]["coordinates"]
        if (
            district_bounds[0] - margin <= x <= district_bounds[2] + margin
            and district_bounds[1] - margin <= y <= district_bounds[3] + margin
        ):
            props = feature["properties"]
            display_fountains.append(
                {
                    "id": props.get("nummer"),
                    "name": clean_text(props.get("standort")) or f"Fountain {props.get('nummer')}",
                    "x": round(x, 2),
                    "y": round(y, 2),
                    "district": clean_text(props.get("bezirk")),
                    "season": "May–October",
                }
            )

    excluded = [
        {
            "id": feature["properties"].get("nummer"),
            "name": clean_text(feature["properties"].get("standort")),
            "district": clean_text(feature["properties"].get("bezirk")),
            "reason": clean_text(feature["properties"].get("einschraenkungen")),
        }
        for feature in all_fountains
        if is_out_of_service(feature)
    ]

    district_blocks.sort(key=lambda block: block["distance"], reverse=True)
    output = {
        "blocks": district_blocks,
        "fountains": display_fountains,
        "sources": [
            {
                "name": "Trinkwasserbrunnen (WFS)",
                "url": "https://daten.berlin.de/datensaetze/trinkwasserbrunnen-wfs-47dba2c3",
                "service": f"{FOUNTAIN_URL}?SERVICE=WFS&REQUEST=GetFeature&TYPENAMES={FOUNTAIN_TYPE}&OUTPUTFORMAT=application/json",
                "credit": "Berliner Wasserbetriebe with Berlin Senate support",
                "license": "Datenlizenz Deutschland – Zero – Version 2.0",
            },
            {
                "name": "Einwohnerdichte 2025 (Umweltatlas) (WFS)",
                "url": "https://daten.berlin.de/datensaetze/einwohnerdichte-2025-umweltatlas-wfs-b2654f6b",
                "service": f"{POP_URL}?SERVICE=WFS&REQUEST=GetFeature&TYPENAMES={POP_TYPE}&OUTPUTFORMAT=application/json",
                "credit": "Amt für Statistik Berlin-Brandenburg / Einwohnerdichte 2025 (Umweltatlas)",
                "license": "Creative Commons Attribution 3.0 Germany",
            },
            {
                "name": "Lebensweltlich orientierte Räume (LOR) 2021 (WFS)",
                "url": "https://daten.berlin.de/datensaetze/lebensweltlich-orientierte-raume-lor-01-01-2021-wfs-34c86848",
                "service": f"{LOR_URL}?SERVICE=WFS&REQUEST=GetFeature&TYPENAMES={PLR_TYPE}&OUTPUTFORMAT=application/json",
                "credit": "Amt für Statistik Berlin-Brandenburg / Lebensweltlich orientierte Räume",
                "license": "Creative Commons Attribution 3.0 Germany",
            },
        ],
        "meta": {
            "district": "Friedrichshain-Kreuzberg",
            "crs": CRS,
            "populationReference": "Registered residents at 31 December 2025, ISU5 block or block-part level",
            "fountainCatalogObserved": "2026-12-07",
            "fountainCatalogCount": len(all_fountains),
            "fountainNumberMatched": fountains_matched,
            "activeFountainCount": len(active),
            "excludedOutOfService": excluded,
            "displayFountainCount": len(display_fountains),
            "populationNumberMatched": population_matched,
            "lorNumberMatched": plr_matched,
            "inhabitedBlockCount": len(district_blocks),
            "analysis": "Nearest active catalog fountain to each inhabited ISU5 block representative point; distance is straight-line EPSG:25833 distance.",
            "fountainSeason": "May–October",
        },
    }
    OUTPUT.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(
        f"Wrote {OUTPUT} with {len(district_blocks)} inhabited blocks, "
        f"{len(display_fountains)} display fountains, {len(excluded)} excluded catalog records."
    )


if __name__ == "__main__":
    main()
