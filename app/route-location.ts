type RouteMode = "walk" | "air";

interface RouteLocation {
  view: "routes" | "sites";
  blockId: string | null;
  mode: RouteMode;
}

export function readRouteLocation(url: URL, validIds: ReadonlySet<string>): RouteLocation {
  const block = url.searchParams.get("block");
  const blockId = block !== null && validIds.has(block) ? block : null;
  const routeAnchor = url.hash === "#routenwahl" || url.hash === "#route-ranking";
  return {
    view: blockId !== null || routeAnchor ? "routes" : "sites",
    blockId,
    mode: url.searchParams.get("messung") === "luftlinie" ? "air" : "walk",
  };
}

export function writeRouteLocation(url: URL, blockId: string | null, mode: RouteMode, hash: string): string {
  const next = new URL(url.href);
  if (blockId === null) next.searchParams.delete("block");
  else next.searchParams.set("block", blockId);

  if (mode === "air") next.searchParams.set("messung", "luftlinie");
  else next.searchParams.delete("messung");

  next.hash = hash;
  return next.pathname + next.search + next.hash;
}
