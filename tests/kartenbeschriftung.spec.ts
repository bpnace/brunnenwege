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
  await page.getByRole("button", { name: "Route auswählen", exact: true }).click();
  await page.getByRole("button", { name: "Nächster Rang" }).click();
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

test("Die Standortzahl nennt ihren Fußwegbezug und passt auch in die schmale Karte", async ({ page }) => {
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/#kartenanalyse");
    const callout = page.locator(".atlas-map__callout");
    for (const [site, count] of [["Viktoriapark", "7.205"], ["Stralauer Halbinsel", "4.520"]]) {
      await page.getByRole("button", { name: site, exact: true }).click();
      await expect(callout).toContainText(`${count} Menschen`);
      await expect(callout).toContainText("neu in max. 500 m Fußweg");
      await expect.poll(() => callout.evaluate(node => {
        const box = node.querySelector("rect")!.getBoundingClientRect();
        const frame = node.closest("svg")!.getBoundingClientRect();
        return box.left >= frame.left - 1 && box.right <= frame.right + 1 &&
          [...node.querySelectorAll("text")].every(text => {
            const line = text.getBoundingClientRect();
            return line.left >= box.left && line.right <= box.right && line.top >= box.top && line.bottom <= box.bottom;
          });
      })).toBe(true);
    }
  }
});
