"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { ATLAS_DATA, type AtlasBlock, type AtlasData, type MapPoint } from "./atlas-data";
import "./map.css";

const VIEW_WIDTH = 1000;
const VIEW_HEIGHT = 700;
const PADDING = 26;
const MIN_VIEW_WIDTH = 140;
const CANDIDATE_RADIUS = 14;
const AERIAL_BBOX = { minX: 388000, maxX: 402000, minY: 5813000, maxY: 5822000 };

// Each window reveals the same georeferenced image as the map is moved or zoomed.
const tileSize = 100;
const aerialWindows = [
  "....xxx...",
  "..xxxx.xx.",
  ".xxx.xxxxx",
  "xxxxxxxx..",
  "x.xxxxxxxx",
  "xxxx.xxx.x",
  ".xxx..xx..",
].flatMap((row, y) => Array.from(row).flatMap((cell, x) =>
  cell === "x" ? [{ x: x * tileSize, y: y * tileSize }] : [],
));

export type MapMode = "walk" | "air";

export interface MapViewProps {
  mode: MapMode;
  scenarioIndex: number;
  selectedBlockId: string | null;
  rankedBlockIds: readonly string[];
  startPositions: ReadonlyMap<string, string>;
  thresholdM: number;
  onSelectBlock: (id: string) => void;
  data?: AtlasData;
}

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
  scale: number;
}

interface ViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface DragState {
  pointerId: number;
  x: number;
  y: number;
  view: ViewBox;
  moved: boolean;
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function project(point: MapPoint, bounds: Bounds): MapPoint {
  return [
    VIEW_WIDTH / 2 + (point[0] - (bounds.minX + bounds.maxX) / 2) * bounds.scale,
    VIEW_HEIGHT / 2 - (point[1] - (bounds.minY + bounds.maxY) / 2) * bounds.scale,
  ];
}

function pathForRings(rings: MapPoint[][], bounds: Bounds, fallback: MapPoint): string {
  const usable = rings.filter((ring) => ring.length > 2);
  if (!usable.length) {
    const [x, y] = project(fallback, bounds);
    return `M ${x - 3} ${y - 3} L ${x + 3} ${y - 3} L ${x + 3} ${y + 3} L ${x - 3} ${y + 3} Z`;
  }
  return usable
    .map((ring) => {
      const points = ring.map((point, index) => {
        const [x, y] = project(point, bounds);
        return `${index ? "L" : "M"} ${x.toFixed(2)} ${y.toFixed(2)}`;
      });
      return `${points.join(" ")} Z`;
    })
    .join(" ");
}

function pathForLine(points: MapPoint[], bounds: Bounds): string {
  return points
    .map((point, index) => {
      const [x, y] = project(point, bounds);
      return `${index ? "L" : "M"} ${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");
}

function formatMeters(value: number | undefined): string {
  if (!finite(value)) return "nicht berechnet";
  return `${Math.round(value).toLocaleString("de-DE")} m`;
}

function formatPeople(value: number | undefined): string {
  if (!finite(value)) return "";
  return value.toLocaleString("de-DE");
}

function calloutFor(point: MapPoint, text: string, detail: string, view: ViewBox, unit: number) {
  const [px, py] = point;
  if (px < view.x || px > view.x + view.width || py < view.y || py > view.y + view.height) return;
  const width = (Math.max(text.length * 8, detail.length * 6) + 16) * unit;
  const height = 42 * unit;
  const gap = 12 * unit;
  const desiredX = px < view.x + view.width / 2 ? px + gap : px - width - gap;
  const x = Math.max(view.x, Math.min(view.x + view.width - width, desiredX));
  const y = Math.max(view.y, Math.min(view.y + view.height - height, py - height - gap));
  return { point, text, detail, x, y, width, height, anchorX: x > px ? x : x + width, anchorY: y + height / 2 };
}

// Clip a route segment against the label rectangle, including a margin for the route casing.
function crossesLabel(a: DOMPoint, b: DOMPoint, label: DOMRect) {
  let first = 0;
  let last = 1;
  for (const [from, to, min, max] of [
    [a.x, b.x, label.left - 6, label.right + 6],
    [a.y, b.y, label.top - 6, label.bottom + 6],
  ]) {
    if (from === to) {
      if (from < min || from > max) return false;
      continue;
    }
    const t1 = (min - from) / (to - from);
    const t2 = (max - from) / (to - from);
    first = Math.max(first, Math.min(t1, t2));
    last = Math.min(last, Math.max(t1, t2));
  }
  return first <= last;
}

function boundsFor(data: AtlasData): Bounds {
  const coordinates: MapPoint[] = [];
  const add = (point: MapPoint) => {
    if (finite(point[0]) && finite(point[1])) coordinates.push(point);
  };
  data.blocks.forEach((block) => {
    add([block.x, block.y]);
    block.rings.forEach((ring) => ring.forEach(add));
  });
  // The frame follows the inhabited planning area. Citywide fountain records
  // and water geometries remain visible layers, but cannot create empty margins.
  data.scenarios.forEach((scenario) => add([scenario.x, scenario.y]));
  data.water.rings.forEach((ring) => ring.forEach(add));
  data.water.waterways.forEach((line) => line.path.forEach(add));
  if (!coordinates.length) {
    return { minX: 0, maxX: 1, minY: 0, maxY: 1, width: 1, height: 1, scale: 1 };
  }
  const xs = coordinates.map(([x]) => x);
  const ys = coordinates.map(([, y]) => y);
  const rawMinX = Math.min(...xs);
  const rawMaxX = Math.max(...xs);
  const rawMinY = Math.min(...ys);
  const rawMaxY = Math.max(...ys);
  const rawWidth = Math.max(rawMaxX - rawMinX, 1);
  const rawHeight = Math.max(rawMaxY - rawMinY, 1);
  const padding = Math.max(rawWidth, rawHeight) * 0.025;
  const minX = rawMinX - padding;
  const maxX = rawMaxX + padding;
  const minY = rawMinY - padding;
  const maxY = rawMaxY + padding;
  const width = maxX - minX;
  const height = maxY - minY;
  return {
    minX,
    maxX,
    minY,
    maxY,
    width,
    height,
    scale: Math.min((VIEW_WIDTH - PADDING * 2) / width, (VIEW_HEIGHT - PADDING * 2) / height),
  };
}

function clampView(next: ViewBox, base: ViewBox): ViewBox {
  const width = Math.max(MIN_VIEW_WIDTH, Math.min(base.width, next.width));
  const height = width * (base.height / base.width);
  const maxX = base.x + base.width - width;
  const maxY = base.y + base.height - height;
  return {
    x: Math.max(base.x, Math.min(maxX, next.x)),
    y: Math.max(base.y, Math.min(maxY, next.y)),
    width,
    height,
  };
}

function viewForSite([x, y]: MapPoint, current: ViewBox, base: ViewBox, radius: number): ViewBox {
  const markerFits = x - radius >= current.x && x + radius <= current.x + current.width
    && y - radius >= current.y && y + radius <= current.y + current.height;
  if (markerFits) return current;
  return clampView({ ...current, x: x - current.width / 2, y: y - current.height / 2 }, base);
}

function viewForRoute(points: MapPoint[], base: ViewBox): ViewBox {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const left = Math.min(...xs);
  const right = Math.max(...xs);
  const top = Math.min(...ys);
  const bottom = Math.max(...ys);
  const ratio = base.width / base.height;
  const span = Math.max(right - left, (bottom - top) * ratio);
  const padding = Math.max(34, span * 0.16);
  const width = Math.max(MIN_VIEW_WIDTH, Math.min(base.width, span + 2 * padding));
  const height = width / ratio;
  return clampView({ x: (left + right - width) / 2, y: (top + bottom - height) / 2, width, height }, base);
}

function zoomView(current: ViewBox, factor: number, anchor: MapPoint | undefined, base: ViewBox): ViewBox {
  const focus = anchor ?? [current.x + current.width / 2, current.y + current.height / 2];
  const width = Math.max(MIN_VIEW_WIDTH, Math.min(base.width, current.width * factor));
  if (width === current.width) return current;
  const ratio = width / current.width;
  return clampView({
    x: focus[0] - (focus[0] - current.x) * ratio,
    y: focus[1] - (focus[1] - current.y) * ratio,
    width,
    height: current.height * ratio,
  }, base);
}

function pointerInSvg(svg: SVGSVGElement, event: WheelEvent): MapPoint | undefined {
  const transform = svg.getScreenCTM();
  if (!transform) return undefined;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
  return [point.x, point.y];
}

function scenarioFor(data: AtlasData, index: number) {
  if (!data.scenarios.length) return undefined;
  const safeIndex = Math.max(0, Math.min(data.scenarios.length - 1, Math.round(index)));
  return data.scenarios[safeIndex];
}

function distanceFor(block: AtlasBlock, mode: MapMode, data: AtlasData): number {
  if (mode === "air") return block.distance;
  return data.walking[block.id]?.mExact ?? data.walking[block.id]?.m ?? block.distance;
}

function distanceClass(distance: number): "near" | "mid" | "far" {
  if (distance > 750) return "far";
  if (distance > 500) return "mid";
  return "near";
}

function useBaseView(): ViewBox {
  return useMemo(() => ({ x: 0, y: 0, width: VIEW_WIDTH, height: VIEW_HEIGHT }), []);
}

export default function MapView({
  mode,
  scenarioIndex,
  selectedBlockId,
  rankedBlockIds,
  startPositions,
  thresholdM,
  onSelectBlock,
  data = ATLAS_DATA,
}: MapViewProps) {
  const bounds = useMemo(() => boundsFor(data), [data]);
  const blockPaths = useMemo(() => new Map(data.blocks.map(block =>
    [block.id, pathForRings(block.rings, bounds, [block.x, block.y])],
  )), [bounds, data.blocks]);
  const waterGeometry = useMemo(() => <>
    {data.water.areas.map(area => <path key={`area-${area.id}`}
      d={pathForRings(data.water.rings.slice(area.start, area.start + area.count), bounds, [0, 0])}
      className="atlas-map__water-area" />)}
    {data.water.waterways.map(line => <path key={`line-${line.id}`}
      d={pathForLine(line.path, bounds)} className="atlas-map__waterway" />)}
  </>, [bounds, data.water]);
  const baseView = useBaseView();
  const routeKey = selectedBlockId ? `${mode}:${selectedBlockId}` : null;
  const [view, setView] = useState<ViewBox>(baseView);
  const [previousSelection, setPreviousSelection] = useState<{ routeKey: string | null; scenarioIndex: number }>({
    routeKey: null,
    scenarioIndex,
  });
  const viewRef = useRef<ViewBox>(baseView);
  const zoomAnimation = useRef<{
    frame: number;
    from: ViewBox;
    to: ViewBox;
    started: number;
  } | null>(null);
  const drag = useRef<DragState | null>(null);
  const suppressClick = useRef(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [viewport, setViewport] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setViewport({ width, height });
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);
  const pixelsPerUnit = viewport ? Math.min(viewport.width / view.width, viewport.height / view.height) : 1;
  const unit = 1 / pixelsPerUnit;
  const candidateRadius = Math.max(CANDIDATE_RADIUS, 9 * unit);
  const compact = viewport !== null && viewport.width < 520 && view.width > 600;
  const [aerialEnabled, setAerialEnabled] = useState(true);
  const scenario = scenarioFor(data, scenarioIndex);
  const scenarioPoint = scenario ? project([scenario.x, scenario.y], bounds) : undefined;
  const blocksById = useMemo(() => new Map(data.blocks.map((block) => [block.id, block])), [data.blocks]);
  const selectedBlock = selectedBlockId ? blocksById.get(selectedBlockId) : undefined;
  const setMapView = useCallback((next: ViewBox) => {
    viewRef.current = next;
    setView(next);
  }, []);
  const cancelZoomAnimation = useCallback(() => {
    if (zoomAnimation.current) cancelAnimationFrame(zoomAnimation.current.frame);
    zoomAnimation.current = null;
  }, []);
  const focusedView = view;

  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  useEffect(() => {
    cancelZoomAnimation();
  }, [cancelZoomAnimation, routeKey, scenarioIndex]);


  const fountains = useMemo(() => {
    const needed = new Set(
      data.blocks.flatMap((block) => [block.fountain, data.walking[block.id]?.fountain]),
    );
    return data.fountains.filter(
      (fountain) => fountain.district === data.district || needed.has(fountain.name),
    );
  }, [data]);
  const fountainByName = useMemo(() => new Map(data.fountains.map((fountain) => [fountain.name, fountain])), [data.fountains]);

  const getFountain = useCallback((block: AtlasBlock) => {
    const walkingName = data.walking[block.id]?.fountain;
    return fountainByName.get(mode === "walk" ? walkingName ?? block.fountain : block.fountain) ?? fountainByName.get(block.fountain);
  }, [data.walking, fountainByName, mode]);

  const selectedFountain = selectedBlock ? getFountain(selectedBlock) : undefined;
  const selectedWalking = selectedBlock ? data.walking[selectedBlock.id] : undefined;
  const routePoints = useMemo<MapPoint[]>(() => {
    if (mode === "walk") return selectedWalking?.path ?? [];
    if (!selectedBlock || !selectedFountain) return [];
    return [[selectedBlock.x, selectedBlock.y], [selectedFountain.x, selectedFountain.y]];
  }, [mode, selectedBlock, selectedFountain, selectedWalking]);
  const routeView = useMemo(() => routePoints.length > 1
    ? viewForRoute(routePoints.map(point => project(point, bounds)), baseView)
    : baseView, [baseView, bounds, routePoints]);
  if (routeKey !== previousSelection.routeKey || scenarioIndex !== previousSelection.scenarioIndex) {
    setPreviousSelection({ routeKey, scenarioIndex });
    if (routeKey !== previousSelection.routeKey) {
      setView(routeView);
    } else if (routeKey === null && scenarioPoint) {
      setView(viewForSite(scenarioPoint, view, baseView, candidateRadius));
    }
  }

  const animateView = useCallback((target: ViewBox) => {
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      cancelZoomAnimation();
      setMapView(target);
      return;
    }
    const active = zoomAnimation.current;
    if (active) {
      active.to = target;
      return;
    }
    const animation = { frame: 0, from: viewRef.current, to: target, started: performance.now() };
    const tick = (now: number) => {
      if (zoomAnimation.current !== animation) return;
      const progress = Math.max(0, Math.min(1, (now - animation.started) / 220));
      const eased = 1 - (1 - progress) ** 3;
      setMapView({
        x: animation.from.x + (animation.to.x - animation.from.x) * eased,
        y: animation.from.y + (animation.to.y - animation.from.y) * eased,
        width: animation.from.width + (animation.to.width - animation.from.width) * eased,
        height: animation.from.height + (animation.to.height - animation.from.height) * eased,
      });
      if (progress === 1) {
        zoomAnimation.current = null;
        return;
      }
      animation.frame = requestAnimationFrame(tick);
    };
    zoomAnimation.current = animation;
    animation.frame = requestAnimationFrame(tick);
  }, [cancelZoomAnimation, setMapView]);
  const reset = useCallback(() => {
    cancelZoomAnimation();
    setMapView(baseView);
  }, [baseView, cancelZoomAnimation, setMapView]);
  function showRoute() {
    cancelZoomAnimation();
    setMapView(routeView);
  }
  const zoom = useCallback((factor: number, anchor?: MapPoint) => {
    const current = zoomAnimation.current?.to ?? viewRef.current;
    animateView(zoomView(current, factor, anchor, baseView));
  }, [animateView, baseView]);

  function pan(dx: number, dy: number) {
    cancelZoomAnimation();
    const current = viewRef.current;
    setMapView(clampView({ ...current, x: current.x + dx * current.width / 4,
      y: current.y + dy * current.height / 4 }, baseView));
  }

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    cancelZoomAnimation();
    suppressClick.current = false;
    if (event.pointerType === "touch" && view.width >= baseView.width) return;
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, view: focusedView, moved: false };
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const start = drag.current;
    if (!start || start.pointerId !== event.pointerId) return;
    const touch = event.pointerType === "touch";
    const screenX = event.clientX - start.x;
    const screenY = event.clientY - start.y;
    if (!start.moved && Math.hypot(screenX, screenY) < 6) return;
    if (!start.moved && touch && Math.abs(screenY) >= Math.abs(screenX)) {
      drag.current = null;
      return;
    }
    const transform = event.currentTarget.getScreenCTM();
    if (!transform) return;
    const inverse = transform.inverse();
    const origin = new DOMPoint(start.x, start.y).matrixTransform(inverse);
    const pointer = new DOMPoint(event.clientX, event.clientY).matrixTransform(inverse);
    const dx = pointer.x - origin.x;
    const dy = touch ? 0 : pointer.y - origin.y;
    if (!start.moved) {
      start.moved = true;
      suppressClick.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    setMapView(clampView({ ...start.view, x: start.view.x - dx, y: start.view.y - dy }, baseView));
  };

  const onPointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null;
  };

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    let frame = 0;
    let pendingPixels = 0;
    let pendingAnchor: MapPoint | undefined;
    const onWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.deltaY === 0) return;
      event.preventDefault();
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? svg.clientHeight : 1;
      pendingPixels += event.deltaY * unit;
      pendingAnchor = pointerInSvg(svg, event) ?? pendingAnchor;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        const step = Math.max(-180, Math.min(180, pendingPixels));
        zoom(Math.exp(step * 0.001), pendingAnchor);
        pendingPixels = 0;
        pendingAnchor = undefined;
        frame = 0;
      });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      svg.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(frame);
      cancelZoomAnimation();
    };
  }, [cancelZoomAnimation, zoom]);

  const onBlockClick = (id: string) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    onSelectBlock(id);
  };

  const onBlockKeyDown = (event: ReactKeyboardEvent<SVGPathElement>, id: string) => {
    const key = event.key;
    if (key === "Enter" || key === " ") {
      event.preventDefault();
      onSelectBlock(id);
      return;
    }
    if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(key)) return;
    event.preventDefault();
    const index = rankedBlockIds.indexOf(id);
    const adjacent = index + (key === "ArrowRight" || key === "ArrowDown" ? 1 : -1);
    const next = key === "Home" ? 0 : key === "End" ? rankedBlockIds.length - 1
      : Math.max(0, Math.min(rankedBlockIds.length - 1, adjacent));
    const nextId = rankedBlockIds[next];
    onSelectBlock(nextId);
    document.getElementById(`atlas-block-${nextId}`)?.focus({ preventScroll: true });
  };

  const selectedRoute = routePoints.length > 1 ? pathForLine(routePoints, bounds) : "";
  const start = selectedRoute ? project(routePoints[0], bounds) : undefined;
  const end = selectedRoute ? project(routePoints[routePoints.length - 1], bounds) : undefined;
  const nearbyEnds = start && end && Math.hypot(end[0] - start[0], end[1] - start[1]) < 14 * unit;
  const locationNames = ["Viktoriapark", "Wrangelkiez", "Hausburgviertel", "Stralauer Halbinsel"];
  const locations = locationNames.flatMap((name) => {
    const matches = data.blocks.filter((block) => block.name === name);
    if (!matches.length) return [];
    const point: MapPoint = [matches.reduce((sum, block) => sum + block.x, 0) / matches.length, matches.reduce((sum, block) => sum + block.y, 0) / matches.length];
    return [{ name, point: project(point, bounds) }];
  });
  const waterLabels = ["Spree", "Landwehrkanal"].flatMap((name) => {
    const line = data.water.waterways.filter((item) => item.name === name).sort((a, b) => b.path.length - a.path.length)[0];
    if (!line?.path.length) return [];
    return [{ name, point: project(line.path[Math.floor(line.path.length / 2)], bounds) }];
  });
  const scenarioIds = new Set(scenario?.ids ?? []);
  const scaleMeters = 500 * bounds.scale * pixelsPerUnit > 100 ? 100 : 500;
  const scalePixels = scaleMeters * bounds.scale * pixelsPerUnit;
  const callout = scenario && scenarioPoint && !selectedBlockId
    ? calloutFor(scenarioPoint, `${formatPeople(scenario.gainResidents)} Menschen`, `neu in max. ${thresholdM} m Fußweg`, view, unit)
    : undefined;
  useLayoutEffect(() => {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix || !viewport) return;
    const canvas = svg.parentElement!;
    const frame = svg.getBoundingClientRect();
    const obstacles = Array.from(canvas.querySelectorAll(
      ".atlas-map__meter, .atlas-map__north, .atlas-map__callout rect, .atlas-map__candidate, " +
      ".atlas-map__route-start, .atlas-map__route-destination, .atlas-map__water-label",
    ), element => element.getBoundingClientRect());
    const route = routePoints.map(point => new DOMPoint(...project(point, bounds)).matrixTransform(matrix));
    const obstructed = (label: DOMRect) =>
      obstacles.some(box => label.left < box.right + 3 && label.right > box.left - 3 &&
        label.top < box.bottom + 3 && label.bottom > box.top - 3) ||
      route.some((point, index) => index > 0 && crossesLabel(route[index - 1], point, label));

    // getBBox ignores the label's own translation, so every resize or zoom starts at its true location.
    const displaced = [];
    for (const label of svg.querySelectorAll<SVGTextElement>(".atlas-map__place-label")) {
      const { x, y, width, height } = label.getBBox();
      const topLeft = new DOMPoint(x, y).matrixTransform(matrix);
      const original = new DOMRect(topLeft.x, topLeft.y, width * matrix.a, height * matrix.d);
      if (obstructed(original)) {
        displaced.push({ label, original });
      } else {
        label.removeAttribute("transform");
        label.removeAttribute("visibility");
        obstacles.push(original);
      }
    }
    for (const { label, original } of displaced) {
      const step = original.height + 5;
      const side = original.width / 2 + 6;
      const wide = original.width / 2 + step;
      const offsets = [
        [0, -step], [0, step], [-side, 0], [side, 0], [-wide, 0], [wide, 0], [-side, -step], [side, -step],
        [-side, step], [side, step], [0, -2 * step], [0, 2 * step],
      ];
      const offset = offsets.find(([dx, dy]) => {
        const moved = new DOMRect(original.x + dx, original.y + dy, original.width, original.height);
        if (moved.left < frame.left || moved.right > frame.right || moved.top < frame.top || moved.bottom > frame.bottom || obstructed(moved)) return false;
        obstacles.push(moved);
        return true;
      });
      if (offset === undefined) {
        label.setAttribute("visibility", "hidden");
      } else {
        label.removeAttribute("visibility");
        label.setAttribute("transform", `translate(${offset[0] / matrix.a} ${offset[1] / matrix.d})`);
      }
    }
  }, [bounds, routePoints, scenario, view, viewport]);
  const aerialTopLeft = project([AERIAL_BBOX.minX, AERIAL_BBOX.maxY], bounds);
  const aerialBottomRight = project([AERIAL_BBOX.maxX, AERIAL_BBOX.minY], bounds);
  const aerialWidth = aerialBottomRight[0] - aerialTopLeft[0];
  const aerialHeight = aerialBottomRight[1] - aerialTopLeft[1];

  return (
    <section className={`atlas-map${aerialEnabled ? " atlas-map--mosaic" : ""}${selectedRoute ? " atlas-map--route" : ""}`} aria-label={`Karte ${data.district}`}>
      <div className="atlas-map__toolbar">
        {selectedRoute
          ? <button type="button" className="atlas-map__layer-toggle" onClick={showRoute}>Ganze Strecke</button>
          : <span className="atlas-map__eyebrow">{mode === "walk" ? "Fußweg" : "Luftlinie"} je Block</span>}
        <div className="atlas-map__controls" role="group" aria-label="Kartenansicht" title="Kartenzoom mit + und − oder mit Strg/⌘ und Scrollen">
          <button type="button" className={`atlas-map__layer-toggle${aerialEnabled ? " is-active" : ""}`} aria-pressed={aerialEnabled} onClick={() => setAerialEnabled((enabled) => !enabled)}>Luftbild</button>
          <button type="button" className="atlas-map__control" onClick={() => zoom(0.74)} aria-label="Karte vergrößern">+</button>
          <button type="button" className="atlas-map__control" onClick={() => zoom(1.34)} aria-label="Karte verkleinern">−</button>
          <button type="button" className="atlas-map__control" onClick={reset} aria-label="Kartenausschnitt zurücksetzen">↺</button>
        </div>
      </div>
      <div className="atlas-map__canvas">
        <span className="atlas-map__north" aria-hidden="true">N ↑</span>
        {viewport && <span className="atlas-map__meter">
          <i style={{ width: scalePixels }} />{scaleMeters} m
        </span>}
        <svg
          ref={svgRef}
          className="atlas-map__svg"
          viewBox={`${focusedView.x} ${focusedView.y} ${focusedView.width} ${focusedView.height}`}
          role="group"
          aria-labelledby="atlas-map-title atlas-map-description"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <title id="atlas-map-title">{`Trinkbrunnen und Fußweg-Lücken in ${data.district}`}</title>
          <desc id="atlas-map-description">Blockflächen zeigen die Entfernung zum nächsten Brunnen. Gefüllte Punkte zeigen bestehende Brunnen. Der große Ring mit Punkt markiert den vorgeschlagenen Brunnen. Bei einer gewählten Route markiert der offene Kreis den Start und das Quadrat den Brunnen. Durchgezogene Linien zeigen Fußwege, gestrichelte Linien die Luftlinie. Mit den Pfeiltasten wechselst du zwischen Blöcken nach Entfernung.</desc>
          <defs>
            <clipPath id="atlas-aerial-windows">
              {aerialWindows.map(cell => <rect key={cell.x + "/" + cell.y} {...cell} width={tileSize} height={tileSize} />)}
            </clipPath>
            <pattern id="atlas-long-gap" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform={selectedRoute ? `scale(${unit})` : undefined}>
              <rect width="7" height="7" fill="#303030" />
              <path d="M1 6L5 2" stroke={selectedRoute ? "#777" : "#aaa"} strokeWidth="1.25" />
            </pattern>
            <pattern id="atlas-benefit-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(12)">
              <path d="M0 0V7" className="atlas-map__hatch" />
            </pattern>
          </defs>
          <g className="atlas-map__water" role="group" aria-label="Gewässer">
            {aerialEnabled && <g aria-hidden="true" pointerEvents="none">
              <rect width={VIEW_WIDTH} height={VIEW_HEIGHT} fill="#f2f2ef" />
              <g clipPath="url(#atlas-aerial-windows)">
                <image
                  href="/luftbild-berlin.jpg"
                  x={aerialTopLeft[0]}
                  y={aerialTopLeft[1]}
                  width={aerialWidth}
                  height={aerialHeight}
                  preserveAspectRatio="none"
                  className="atlas-map__aerial"
                />
              </g>
              <g className="atlas-map__tile-seams">
                {aerialWindows.map(cell => <rect key={cell.x + "/" + cell.y} {...cell} width={tileSize} height={tileSize} />)}
              </g>
            </g>}
            {waterGeometry}
          </g>
          <g className="atlas-map__blocks" role="group" aria-label="Bewohnte Blockflächen">
            {data.blocks.map((block, index) => {
              const distance = distanceFor(block, mode, data);
              const selected = block.id === selectedBlockId;
              const benefiting = scenarioIds.has(block.id) && !selectedBlockId;
              return (
                <path
                  key={block.id}
                  id={`atlas-block-${block.id}`}
                  d={blockPaths.get(block.id)}
                  className={`atlas-map__block atlas-map__block--${distanceClass(distance)}${selected ? " is-selected" : ""}${benefiting ? " is-benefiting" : ""}`}
                  tabIndex={selected || (!selectedBlockId && index === 0) ? 0 : -1}
                  role="button"
                  aria-pressed={selected}
                  aria-label={`${data.walking[block.id]?.originStreet || `Wohnblock ${block.id.split(".").pop()}`}, ${block.name}${startPositions.has(block.id) ? `, ${startPositions.get(block.id)}` : ""}, ${formatMeters(distance)} ${mode === "walk" ? "Fußweg" : "Luftlinie"} zum nächsten Brunnen`}
                  onClick={() => onBlockClick(block.id)}
                  onKeyDown={(event) => onBlockKeyDown(event, block.id)}
                />
              );
            })}
          </g>
          {scenario && !selectedBlockId && (
            <g className="atlas-map__scenario" role="group" aria-label={`Neuer Standort ${scenario.name}`}>
              {data.blocks.filter((block) => scenarioIds.has(block.id)).map((block) => <path key={`benefit-${block.id}`} d={blockPaths.get(block.id)} fill="url(#atlas-benefit-hatch)" className="atlas-map__benefit" />)}
              <circle cx={scenarioPoint?.[0]} cy={scenarioPoint?.[1]} r={candidateRadius} className="atlas-map__candidate" />
              <circle cx={scenarioPoint?.[0]} cy={scenarioPoint?.[1]} r={3 * unit} className="atlas-map__candidate-center" />

            </g>
          )}
          <g className="atlas-map__fountains" role="group" aria-label="Bestehende Trinkbrunnen">
            {fountains.map((fountain) => {
              if (selectedRoute && fountain.id === selectedFountain?.id) return null;
              const [cx, cy] = project([fountain.x, fountain.y], bounds);
              return <circle key={fountain.id} cx={cx} cy={cy} r={(selectedRoute ? 4 : 4.5) * unit} className="atlas-map__fountain"><title>{fountain.name}</title></circle>;
            })}
          </g>
          <g className="atlas-map__labels" role="group" aria-label="Ortsnamen">
            {locations.filter(({ name }) => !compact || ["Viktoriapark", "Stralauer Halbinsel"].includes(name)).map(({ name, point }) => {
              const halfWidth = name.length * 3.9 * unit;
              const labelX = point[0];
              const labelY = point[1] + 12 * unit;
              const inset = 5 * unit;
              if (selectedRoute && (labelX < view.x + inset || labelX > view.x + view.width - inset ||
                labelY < view.y + 13 * unit || labelY > view.y + view.height - inset)) return null;
              let anchor: "start" | "middle" | "end" = compact && name === "Stralauer Halbinsel" ? "end" : "middle";
              if (selectedRoute) {
                anchor = labelX + halfWidth > view.x + view.width - inset ? "end"
                  : labelX - halfWidth < view.x + inset ? "start" : "middle";
              }
              return <text key={name} x={labelX} y={labelY} style={{ fontSize: 12 * unit, strokeWidth: 3 * unit }}
                textAnchor={anchor} className="atlas-map__place-label">{name}</text>;
            })}
            {waterLabels.filter(({ name }) => !compact || name === "Spree").map(({ name, point }) =>
              <text key={name} x={point[0]} y={point[1]} style={{ fontSize: 11 * unit, strokeWidth: 3 * unit }}
                textAnchor="middle" className="atlas-map__water-label">{name}</text>)}
          </g>
          {start && end && selectedBlock && <g className={`atlas-map__route-group atlas-map__route-group--${mode}`} role="img" aria-label={`${mode === "walk" ? "Fußweg" : "Luftlinie"} zum nächsten Brunnen, ${formatMeters(distanceFor(selectedBlock, mode, data))}`}>
            <path d={selectedRoute} className="atlas-map__route-casing" />
            <path d={selectedRoute} className={`atlas-map__route atlas-map__route--${mode}`} />
            <rect x={end[0] - 6 * unit} y={end[1] - 6 * unit} width={12 * unit} height={12 * unit} className="atlas-map__route-destination" />
            {nearbyEnds
              ? <circle cx={end[0]} cy={end[1]} r={2 * unit} className="atlas-map__route-combined" />
              : <circle cx={start[0]} cy={start[1]} r={5 * unit} className="atlas-map__route-start" />}
          </g>}
          {callout && <g className="atlas-map__callout" pointerEvents="none">
            <line x1={callout.point[0]} y1={callout.point[1]} x2={callout.anchorX} y2={callout.anchorY} />
            <rect x={callout.x} y={callout.y} width={callout.width} height={callout.height} rx={2 * unit} />
            <text x={callout.x + 8 * unit} y={callout.y + 16 * unit} style={{ fontSize: 14 * unit }}>{callout.text}</text>
            <text x={callout.x + 8 * unit} y={callout.y + 32 * unit} className="atlas-map__callout-detail" style={{ fontSize: 12 * unit }}>{callout.detail}</text>
          </g>}
        </svg>
      </div>
      <div className="atlas-map__legend" role="group" aria-label="Kartenerklärung">
        {selectedRoute && <>
          <span><i className={`atlas-map__key atlas-map__key--route atlas-map__key--${mode}`} />{mode === "walk" ? "Fußweg" : "Luftlinie"}</span>
          {nearbyEnds
            ? <span><i className="atlas-map__key atlas-map__key--combined" />Start und Brunnen liegen dicht beieinander</span>
            : <>
                <span><i className="atlas-map__key atlas-map__key--start" />Start am Wohnblock</span>
                <span><i className="atlas-map__key atlas-map__key--destination" />Brunnen am Ziel</span>
              </>}
        </>}
        <span><i className="atlas-map__swatch atlas-map__swatch--near" />Bis 500 m</span>
        <span><i className="atlas-map__swatch atlas-map__swatch--mid" />Über 500 bis 750 m</span>
        <span><i className="atlas-map__swatch atlas-map__swatch--far" />Mehr als 750 m</span>
        <span><i className="atlas-map__key atlas-map__key--fountain" />Bestehender Brunnen</span>
        {scenario && !selectedBlockId && <span><i className="atlas-map__key atlas-map__key--candidate" />Vorgeschlagener Brunnen</span>}
        {scenario && !selectedBlockId && <span><i className="atlas-map__key atlas-map__key--benefit" />Wohnblöcke mit neu höchstens {thresholdM} m Fußweg</span>}
        {aerialEnabled && <span><i className="atlas-map__key atlas-map__key--aerial" />Luftbildkacheln · Berlin 2025</span>}
      </div>
      <p className="atlas-map__attribution">
        Wege und Gewässer · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap-Mitwirkende</a>
      </p>
      {view.width < baseView.width && <div className="atlas-map__pan" role="group" aria-label="Kartenausschnitt verschieben">
        <span>Verschieben</span>
        {([[0,-1,"Norden","↑"], [-1,0,"Westen","←"], [1,0,"Osten","→"], [0,1,"Süden","↓"]] as const).map(([dx,dy,name,arrow]) =>
          <button type="button" className="atlas-map__control" key={name}
            aria-label={`Kartenausschnitt nach ${name} verschieben`} onClick={() => pan(dx,dy)}>{arrow}</button>)}
      </div>}
    </section>
  );
}
