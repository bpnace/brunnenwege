type RouteStart = {
  id: string;
  name: string;
  x: number;
  y: number;
  walk: { originStreet?: string | null };
};

function coordinates(blocks: readonly RouteStart[], axis: "x" | "y") {
  return [...new Set(blocks.map(block => block[axis]))]
    .sort((a, b) => axis === "x" ? a - b : b - a);
}

export function buildStartPositions(blocks: readonly RouteStart[]): Map<string, string> {
  const groups = new Map<string, RouteStart[]>();
  for (const block of blocks) {
    const street = block.walk.originStreet?.trim();
    if (!street || !Number.isFinite(block.x) || !Number.isFinite(block.y)) continue;
    const key = JSON.stringify([block.name, street]);
    const group = groups.get(key);
    if (group) group.push(block);
    else groups.set(key, [block]);
  }

  const positions = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const xs = coordinates(group, "x");
    const ys = coordinates(group, "y");
    const fromWest = xs[xs.length - 1] - xs[0] > ys[0] - ys[ys.length - 1];
    const axis = fromWest ? "x" : "y";
    const primary = fromWest ? xs : ys;
    if (primary.length === 1) continue;
    const crossAxis = fromWest ? "y" : "x";
    for (const block of group) {
      const rank = primary.indexOf(block[axis]) + 1;
      let label = `${rank}. Startpunkt von ${fromWest ? "Westen" : "Norden"}`;
      const aligned = group.filter(other => other[axis] === block[axis]);
      const secondary = coordinates(aligned, crossAxis);
      if (secondary.length > 1) {
        const crossRank = secondary.indexOf(block[crossAxis]) + 1;
        label += `, davon ${crossRank}. von ${fromWest ? "Norden" : "Westen"}`;
      }
      positions.set(block.id, label);
    }
  }
  return positions;
}
