import { expect, test, type Locator } from "@playwright/test";

async function overlaps(first: Locator, second: Locator) {
  const [a, b] = await Promise.all([first.boundingBox(), second.boundingBox()]);
  if (!a || !b) throw new Error("Fehlende Beschriftung oder Karteneinblendung");
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

test("Das Ergebnis für Stralau lässt den Namen Wrangelkiez frei", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Stralauer Halbinsel", exact: true }).click();
  const name = page.locator(".atlas-map__place-label", { hasText: "Wrangelkiez" });
  const result = page.locator(".atlas-map__callout rect");
  await expect(name).toBeVisible();
  await expect.poll(() => overlaps(name, result)).toBe(false);
});

test("Mobil bleiben der Maßstab und die zweite Fußstrecke neben dem Ortsnamen frei", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const name = page.locator(".atlas-map__place-label", { hasText: "Viktoriapark" });
  const scale = page.locator(".atlas-map__meter");
  await expect(name).toBeVisible();
  await expect(scale).toBeVisible();
  await expect.poll(() => overlaps(name, scale)).toBe(false);
  await page.getByRole("button", { name: "Längste Wege", exact: true }).click();
  await page.getByRole("button", { name: "Weiter zur nächsten Strecke" }).click();
  const peninsula = page.locator(".atlas-map__place-label", { hasText: "Stralauer Halbinsel" });
  await expect(peninsula).toBeVisible();
  const crossed = await peninsula.evaluate(label => {
    const box = label.getBoundingClientRect();
    const path = document.querySelector<SVGPathElement>(".atlas-map__route")!;
    const matrix = path.getScreenCTM()!;
    const length = path.getTotalLength();
    for (let distance = 0; distance <= length; distance += 1 / matrix.a) {
      const { x, y } = path.getPointAtLength(distance).matrixTransform(matrix);
      if (x >= box.left - 4.5 && x <= box.right + 4.5 && y >= box.top - 4.5 && y <= box.bottom + 4.5) return true;
    }
    return false;
  });
  expect(crossed).toBe(false);
});
