import { expect, test } from "@playwright/test";

test("Teasertext, Kartenlink und Bildnachweis bleiben bei größerer Schrift vollständig sichtbar", async ({ page }) => {
  for (const width of [1440, 831, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    const layout = await page.locator(".poster-cover").evaluate(poster => {
      const heading = poster.querySelector(".poster-cover__heading")!.getBoundingClientRect();
      const caption = poster.querySelector(".poster-cover__caption")!.getBoundingClientRect();
      const foot = poster.querySelector(".poster-cover__foot")!.getBoundingClientRect();
      const credit = poster.querySelector(".poster-cover__folio")!.getBoundingClientRect();
      const cover = poster.getBoundingClientRect();
      return {
        headingFits: heading.left >= cover.left && heading.right <= cover.right && heading.bottom <= caption.top,
        textHasPadding: foot.top - caption.top >= 16 && foot.bottom <= caption.bottom - 16,
        attributionFits: credit.left >= caption.left && credit.right <= caption.right && credit.bottom <= caption.bottom - 16,
        noCollision: credit.top >= foot.bottom || credit.left >= foot.right,
      };
    });
    expect(layout, `Teaser bei ${width} px`).toEqual({ headingFits: true, textHasPadding: true, attributionFits: true, noCollision: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `Seitenbreite bei ${width} px`).toBe(width);
  }
});

test("Der Teaserlink führt mobil zu den Modusschaltern vor der Karte", async ({ page, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const tabKey = browserName === "webkit" ? "Alt+Tab" : "Tab";
  await page.keyboard.press(tabKey);
  await expect(page.getByRole("link", { name: "Zur interaktiven Karte" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#kartenanalyse")).toBeFocused();
  const walkingMode = page.getByRole("button", { name: "Fußweg", exact: true });
  await expect(walkingMode).toBeInViewport();
  await page.keyboard.press(tabKey);
  await expect(walkingMode).toBeFocused();
});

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

  await page.getByRole("button", { name: "Route auswählen", exact: true }).click();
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
  await expect(page.getByRole("button", { name: "Route auswählen", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(blocks.first()).toHaveClass(/is-selected/);
  await page.keyboard.press("Home");
  await expect(page.locator(".survey-selected")).toContainText("Rang 1 von 485");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".survey-selected")).toContainText("Rang 2 von 485");
  await expect(map.locator(".is-selected")).toBeFocused();
});

test("Streckenwechsel zeigt den ganzen Weg und hält die Rangfolge direkt an der Karte", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Route auswählen", exact: true }).click();
  const map = page.locator("svg.atlas-map__svg");
  const route = map.locator(".atlas-map__route");
  const next = page.getByRole("button", { name: "Nächster Rang" });
  const previous = page.getByRole("button", { name: "Voriger Rang" });
  await page.getByText("Alle Wohnblöcke anzeigen", { exact: true }).click();
  const choice = page.getByRole("combobox", { name: "Wohnblock auswählen" });
  await expect(page.locator(".survey-selected")).toContainText("1.459 m");
  await expect(previous).toBeDisabled();
  const firstView = await map.getAttribute("viewBox");
  const firstId = await choice.inputValue();
  await next.focus();
  await page.keyboard.press("Enter");
  await expect(next).toBeFocused();
  await expect(page.locator(".survey-selected")).toContainText("1.441 m");
  await expect(choice).not.toHaveValue(firstId);
  await expect(map).not.toHaveAttribute("viewBox", firstView!);

  const wholeRouteVisible = () => route.evaluate(node => {
    const line = node as unknown as SVGPathElement;
    const box = line.getBBox();
    const view = line.ownerSVGElement!.viewBox.baseVal;
    return box.x > view.x && box.y > view.y &&
      box.x + box.width < view.x + view.width && box.y + box.height < view.y + view.height;
  });
  await expect.poll(wholeRouteVisible).toBe(true);
  await expect(map.locator("circle.atlas-map__route-start")).toBeVisible();
  await expect(map.locator("rect.atlas-map__route-destination")).toBeVisible();
  await expect(route).toHaveCSS("stroke-dasharray", "none");

  await page.getByRole("button", { name: "Karte vergrößern" }).click();
  await page.getByRole("button", { name: "Ganze Strecke" }).click();
  await expect.poll(wholeRouteVisible).toBe(true);
  const secondId = await choice.inputValue();
  await page.getByRole("button", { name: "Luftlinie", exact: true }).click();
  await expect(choice).toHaveValue(secondId);
  const casing = map.locator(".atlas-map__route-casing");
  await expect(route).toHaveCSS("stroke-dasharray", "8px, 7px");
  await expect(casing).toHaveCSS("stroke-dasharray", "8px, 7px");
  await expect.poll(wholeRouteVisible).toBe(true);

  await page.getByRole("link", { name: "Zu den 15 größten Abständen" }).click();
  await expect(page.locator("#route-ranking")).toBeFocused();
  await page.locator(".survey-ranks button").first().click();
  await expect(page.locator("#district-map")).toBeFocused();
  await expect(page.locator(".survey-selected")).toContainText("Rang 1 von 485");
});

test("Ein senkrechter Wisch über der vergrößerten Route scrollt nur die Seite", async ({ browser, browserName, baseURL }) => {
  test.skip(browserName !== "chromium", "Die Toucheingabe nutzt Chromiums DevTools-Protokoll.");
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  try {
    const page = await context.newPage();
    await page.goto("/");
    await page.getByRole("button", { name: "Route auswählen", exact: true }).tap();
    const map = page.locator("svg.atlas-map__svg");
    await map.scrollIntoViewIfNeeded();
    const box = (await map.boundingBox())!;
    const initialView = await map.getAttribute("viewBox");
    const initialScroll = await page.evaluate(() => scrollY);
    const touch = await context.newCDPSession(page);
    const x = box.x + box.width / 2;
    const y = box.y + box.height * 0.7;
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let step = 1; step <= 8; step++) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - 12 * step }] });
    }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(initialScroll + 20);
    await expect(map).toHaveAttribute("viewBox", initialView!);
  } finally {
    await context.close();
  }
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
  await page.getByRole("button", { name: "Route auswählen", exact: true }).click();
  await page.getByText("Alle Wohnblöcke anzeigen", { exact: true }).click();
  const choice = page.getByRole("combobox", { name: "Wohnblock auswählen" });
  await expect(choice.locator("option")).toHaveCount(485);
  const id = (await choice.selectOption({ index: 100 }))[0];
  await expect(map.locator(".atlas-map__block.is-selected")).toHaveAttribute("id", "atlas-block-" + id);
  await expect(map.locator(".atlas-map__block.is-selected")).toHaveAttribute("aria-pressed", "true");
});
