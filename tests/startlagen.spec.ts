import { expect, test } from "@playwright/test";
import { buildStartPositions } from "../app/route-starts";

function point(id: string, x: number, y: number, street = "Parkstraße", name = "Am Park") {
  return { id, x, y, name, walk: { originStreet: street } };
}

test("Ost-West- und Nord-Süd-Lagen richten sich nach der größeren Ausdehnung", () => {
  const blocks = [
    point("east", 30, 45), point("west", 10, 40), point("middle", 20, 42),
    point("south", 30, 20, "Seestraße"), point("north", 10, 40, "Seestraße"),
    point("outside", 50, 20, "Parkstraße", "Innenstadt"),
  ];
  const positions = buildStartPositions(blocks);
  expect(positions.get("west")).toBe("1. Startpunkt von Westen");
  expect(positions.get("middle")).toBe("2. Startpunkt von Westen");
  expect(positions.get("east")).toBe("3. Startpunkt von Westen");
  expect(positions.get("north")).toBe("1. Startpunkt von Norden");
  expect(positions.get("south")).toBe("2. Startpunkt von Norden");
  expect(positions.has("outside")).toBe(false);
  expect(buildStartPositions([...blocks].reverse())).toEqual(positions);
});

test("Auf derselben Achse trennt die zweite Koordinate nur tatsächlich verschiedene Punkte", () => {
  const positions = buildStartPositions([
    point("left", 0, 0), point("top", 100, 4), point("bottom", 100, 0), point("same", 100, 4),
  ]);
  expect(positions.get("top")).toBe("2. Startpunkt von Westen, davon 1. von Norden");
  expect(positions.get("bottom")).toBe("2. Startpunkt von Westen, davon 2. von Norden");
  expect(positions.get("same")).toBe(positions.get("top"));
});

test("Ohne verschiedene gültige Blockpunkte oder bekannte Straße entfällt die Lage", () => {
  expect(buildStartPositions([
    point("a", 0, 10), point("b", 0, 10), point("invalid", NaN, 15),
    point("empty", 1, 0, ""), point("also-empty", 2, 0, " "),
    point("other-district", 0, 0, "Parkstraße", "Innenstadt"),
  ]).size).toBe(0);
});
