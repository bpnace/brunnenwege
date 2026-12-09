import { expect, test } from "@playwright/test";

test("Messart und Standort behalten ihre getrennte Bedeutung", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Brunnenwege" })).toBeVisible();
  await expect(page.locator(".survey-count")).toHaveText("296");
  await page.getByRole("button", { name: "Stralauer Halbinsel", exact: true }).click();
  await page.getByRole("button", { name: "Luftlinie", exact: true }).click();
  await expect(page.locator(".survey-count")).toHaveText("161");
  await expect(page.getByRole("table")).toContainText("7.205");
  await expect(page.getByRole("table")).toContainText("4.520");
  const csv = await page.getByRole("link", { name: "Standortvergleich als CSV laden" }).getAttribute("href");
  expect(decodeURIComponent(csv!)).toContain("Viktoriapark;500;7205;5159;10912;47");

  await page.getByRole("button", { name: "Längste Wege", exact: true }).click();
  await page.getByRole("button", { name: "Fußweg", exact: true }).click();
  await page.locator(".survey-ranks button").first().click();
  await expect(page.locator(".survey-selected")).toContainText("1.459 m");
  await page.getByRole("button", { name: "Neuer Brunnen", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stralauer Halbinsel", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});

test("Kartenblöcke sind mit der Tastatur erreichbar und Zoom lässt sich zurücksetzen", async ({ page }) => {
  await page.goto("/");
  const map = page.locator("svg.atlas-map__svg");
  const blocks = map.locator(".atlas-map__block");
  await expect(blocks).toHaveCount(485);
  const aerial = page.getByRole("button", { name: "Luftbild", exact: true });
  await expect(aerial).toHaveAttribute("aria-pressed", "true");
  await aerial.click();
  await expect(aerial).toHaveAttribute("aria-pressed", "false");
  const initialView = await map.getAttribute("viewBox");
  await page.getByRole("button", { name: "Karte vergrößern" }).click();
  await expect(map).not.toHaveAttribute("viewBox", initialView!);
  await page.getByRole("button", { name: "Kartenausschnitt zurücksetzen" }).click();
  await expect(map).toHaveAttribute("viewBox", initialView!);
  await blocks.first().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Längste Wege", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(blocks.first()).toHaveClass(/is-selected/);
  await page.keyboard.press("ArrowRight");
  await expect(blocks.nth(1)).toHaveClass(/is-selected/);
});

test("Scrollen über der Karte bewegt die Seite, modifiziertes Scrollen zoomt fein", async ({ page }) => {
  await page.goto("/");
  const map = page.locator("svg.atlas-map__svg");
  await map.scrollIntoViewIfNeeded();
  await map.hover();
  const previousY = await page.evaluate(() => scrollY);
  const initialView = await map.getAttribute("viewBox");
  await page.mouse.wheel(0, 100);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(previousY);
  await expect(map).toHaveAttribute("viewBox", initialView!);
  await map.hover();
  const previousWidth = Number(initialView!.split(" ")[2]);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -6);
  await page.keyboard.up("Control");
  await expect.poll(async () => Number((await map.getAttribute("viewBox"))!.split(" ")[2])).toBeLessThan(previousWidth);
  expect(Number((await map.getAttribute("viewBox"))!.split(" ")[2])).toBeGreaterThan(previousWidth * .98);
});

test("Normales Mausrad gleitet vom Teaser und lässt den Kartenmaßstab stehen", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  // Wait for React hydration and then return to the cover.
  const aerial = page.getByRole("button", { name: "Luftbild", exact: true });
  await aerial.click();
  await expect(aerial).toHaveAttribute("aria-pressed", "false");
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  const map = page.locator("svg.atlas-map__svg");
  const initialView = await map.getAttribute("viewBox");
  const positions = await page.evaluate(async () => {
    const samples = [window.scrollY];
    const event = new WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true });
    document.querySelector(".poster-cover")!.dispatchEvent(event);
    await new Promise<void>(resolve => {
      const start = performance.now();
      function read(now: number) {
        samples.push(window.scrollY);
        if (now - start < 550) requestAnimationFrame(read);
        else resolve();
      }
      requestAnimationFrame(read);
    });
    return samples;
  });
  expect(positions.some(y => y > 0 && y < 80)).toBe(true);
  expect(positions.at(-1)).toBeCloseTo(82, 0);
  await expect(map).toHaveAttribute("viewBox", initialView!);
});

test("Schnelle Zoomschritte halten den Maßstab korrekt und die Schrift lesbar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const map = page.locator("svg.atlas-map__svg");
  const scale = page.locator(".atlas-map__meter i");
  const scaleBefore = (await scale.boundingBox())!.width;
  const zoom = page.getByRole("button", { name: "Karte vergrößern" });
  await zoom.click();
  const scaleAfter = (await scale.boundingBox())!.width;
  expect(scaleAfter / scaleBefore).toBeCloseTo(1 / .74, 1);
  await zoom.click({ clickCount: 2 });
  await expect.poll(async () => Number((await map.getAttribute("viewBox"))!.split(" ")[2])).toBeCloseTo(1000 * .74 ** 3, 1);
  const label = map.locator(".atlas-map__place-label").first();
  const fontPixels = await label.evaluate(n =>
    parseFloat(getComputedStyle(n).fontSize) * (n as unknown as SVGGraphicsElement).getScreenCTM()!.a);
  expect(fontPixels).toBeCloseTo(12, 1);
});

test("Karte lässt sich ohne Ziehen und ohne kleine Kartenflächen bedienen", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Karte vergrößern" }).click();
  const map = page.locator("svg.atlas-map__svg");
  const x = async () => Number((await map.getAttribute("viewBox"))!.split(" ")[0]);
  const start = await x();
  await page.getByRole("button", { name: "Kartenausschnitt nach Osten verschieben" }).click();
  expect(await x()).toBeGreaterThan(start);
  await page.getByRole("button", { name: "Längste Wege", exact: true }).click();
  const choice = page.getByRole("combobox", { name: "Wohnblock auswählen" });
  await expect(choice.locator("option")).toHaveCount(485);
  const id = (await choice.selectOption({ index: 100 }))[0];
  await expect(map.locator(".atlas-map__block.is-selected")).toHaveAttribute("id", "atlas-block-" + id);
  await expect(map.locator(".atlas-map__block.is-selected")).toHaveAttribute("aria-pressed", "true");
});
