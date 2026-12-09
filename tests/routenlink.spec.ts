import { expect, test } from "@playwright/test";
import { readRouteLocation, writeRouteLocation } from "../app/route-location";

const flaschenkai = "ua_einwohnerdichte_2025.0501196091000300";

test("Routenlinks erkennen bekannte Blöcke und erhalten fremde URL-Parameter", () => {
  const validIds = new Set([flaschenkai]);
  const start = new URL("https://example.org/atlas/?quelle=a&quelle=b#standortvergleich");
  const relative = writeRouteLocation(start, flaschenkai, "air", "#routenwahl");
  expect(relative.startsWith("/atlas/?")).toBe(true);
  const route = new URL(relative, start);
  expect(readRouteLocation(route, validIds)).toEqual({ view: "routes", blockId: flaschenkai, mode: "air" });
  expect(route.searchParams.getAll("quelle")).toEqual(["a", "b"]);
  expect(route.hash).toBe("#routenwahl");
  expect(start.href).toBe("https://example.org/atlas/?quelle=a&quelle=b#standortvergleich");

  const walk = new URL(writeRouteLocation(route, flaschenkai, "walk", "#route-ranking"), start);
  expect(walk.searchParams.has("messung")).toBe(false);
  expect(readRouteLocation(walk, validIds).mode).toBe("walk");
  const site = new URL(writeRouteLocation(route, null, "air", "#standortwahl"), start);
  expect(readRouteLocation(site, validIds)).toEqual({ view: "sites", blockId: null, mode: "air" });
  expect(site.searchParams.has("block")).toBe(false);
  expect(writeRouteLocation(site, null, "walk", "#standortwahl")).toBe("/atlas/?quelle=a&quelle=b#standortwahl");

  const invalid = new URL("?block=unbekannt&messung=falsch#standortvergleich", start);
  expect(readRouteLocation(invalid, validIds)).toEqual({ view: "sites", blockId: null, mode: "walk" });
  invalid.hash = "#route-ranking";
  expect(readRouteLocation(invalid, validIds)).toEqual({ view: "routes", blockId: null, mode: "walk" });
});

test("Der Direktlink zur Routenwahl öffnet die Auswahl im sichtbaren Ausschnitt", async ({ page }) => {
  await page.goto("/#routenwahl");
  await expect(page.getByRole("button", { name: "Route auswählen", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#routenwahl")).toBeInViewport();
  await expect(page.locator("#route-ranking").getByRole("button")).toHaveCount(15);
});

test("Der Listenlink öffnet Rang 2 und Browser-Zurück kehrt zur Liste zurück", async ({ page }) => {
  await page.goto("/#route-ranking");
  const ranking = page.locator("#route-ranking");
  await expect(ranking.getByRole("heading")).toBeInViewport();
  const second = ranking.getByRole("button", { name: /Flaschenkai/ });
  await expect(second).toContainText("1.441 m");
  await second.press("Enter");
  await expect(page).toHaveURL(url => url.searchParams.get("block") === flaschenkai);
  await expect(page.locator("#district-map")).toBeFocused();
  await expect(page.locator(".survey-route-reading")).toContainText("Rang 2 von 485");
  await page.goBack();
  await expect(page).toHaveURL(url => url.hash === "#route-ranking");
  await expect(ranking.getByRole("heading")).toBeInViewport();
});

test("Ein gespeicherter Block behält nach Neuladen die Messart und den zugehörigen Zielbrunnen", async ({ page }) => {
  await page.goto("/?quelle=test&block=" + flaschenkai);
  const result = page.locator(".survey-route-reading");
  await expect(result).toContainText("Flaschenkai");
  await expect(result).toContainText("1.441 m");
  await expect(result).toContainText("Tunnelstr.");
  await page.getByRole("button", { name: "Luftlinie", exact: true }).click();
  await expect(page).toHaveURL(url => url.searchParams.get("block") === flaschenkai &&
    url.searchParams.get("messung") === "luftlinie" && url.searchParams.get("quelle") === "test");
  await page.reload();
  await expect(page.getByRole("button", { name: "Luftlinie", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(result).toContainText("Flaschenkai");
  await expect(result).toContainText("1.023 m");
  await expect(result).toContainText("Türrschmidtstr.");
  await expect(page.locator("#district-map").getByText(/anderer Brunnen/i)).toBeVisible();
});
