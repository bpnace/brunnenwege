import { expect, test, type Locator } from "@playwright/test";

async function overlaps(first: Locator, second: Locator) {
  const [a, b] = await Promise.all([first.boundingBox(), second.boundingBox()]);
  if (!a || !b) throw new Error("Fehlende Beschriftung oder Karteneinblendung");
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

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

test("Die Standortzahl bleibt auch beim Zoomen außerhalb der Brunnenkarte", async ({ page }) => {
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/#kartenanalyse");
    if (width === 320) await page.addStyleTag({ content: "html { font-size: 200%; }" });
    const map = page.locator(".atlas-map__svg");
    const summary = page.locator(".atlas-map__site-reading");
    for (const [site, count] of [["Viktoriapark", "7.205"], ["Stralauer Halbinsel", "4.520"]]) {
      await page.getByRole("button", { name: site, exact: true }).click();
      await expect(summary).toBeVisible();
      await expect(summary).toContainText(site);
      await expect(summary).toContainText(`${count} Menschen`);
      const before = await map.getAttribute("viewBox");
      await page.getByRole("button", { name: "Karte vergrößern" }).click();
      await expect(map).not.toHaveAttribute("viewBox", before!);
      await expect(map.locator(".atlas-map__callout")).toHaveCount(0);
      await expect.poll(() => overlaps(summary, map)).toBe(false);
    }
    await page.getByRole("button", { name: "Kartenausschnitt zurücksetzen" }).click();
    if (width === 1440) await expect(map.getByText("Wrangelkiez", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Luftlinie", exact: true }).click();
    await expect(page.getByRole("group", { name: "Kartenerklärung" })).toContainText("Die Standortwirkung rechnet weiterhin mit Fußwegen.");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});
