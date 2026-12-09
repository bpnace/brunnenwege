import { expect, test } from "@playwright/test";

test("Ein Standortwechsel holt den neuen Brunnen in den vergrößerten Kartenausschnitt", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const map = page.locator("svg.atlas-map__svg");
  const candidate = map.locator("circle.atlas-map__candidate");
  const viktoriapark = page.getByRole("button", { name: "Viktoriapark", exact: true });
  const stralau = page.getByRole("button", { name: "Stralauer Halbinsel", exact: true });
  const markerPoint = () => candidate.evaluate(node => {
    const circle = node as unknown as SVGCircleElement;
    return { x: circle.cx.baseVal.value, y: circle.cy.baseVal.value };
  });
  const contains = (point: { x: number; y: number }) => map.evaluate((node, point) => {
    const view = (node as unknown as SVGSVGElement).viewBox.baseVal;
    return point.x >= view.x && point.x <= view.x + view.width &&
      point.y >= view.y && point.y <= view.y + view.height;
  }, point);

  await stralau.click();
  const stralauPoint = await markerPoint();
  await viktoriapark.click();
  const parkPoint = await markerPoint();
  expect(parkPoint).not.toEqual(stralauPoint);
  await map.scrollIntoViewIfNeeded();
  await page.keyboard.down("Control");
  for (let step = 0; step < 5; step++) {
    const box = (await candidate.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const previousView = await map.getAttribute("viewBox");
    await page.mouse.wheel(0, -150);
    await expect(map).not.toHaveAttribute("viewBox", previousView!);
  }
  await page.keyboard.up("Control");
  expect(await contains(parkPoint)).toBe(true);
  expect(await contains(stralauPoint)).toBe(false);

  await stralau.click();
  await expect(stralau).toHaveAttribute("aria-pressed", "true");
  await expect.poll(markerPoint).toEqual(stralauPoint);
  await expect.poll(() => contains(stralauPoint)).toBe(true);
});
