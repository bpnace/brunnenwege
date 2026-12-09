import { expect, test } from "@playwright/test";

const districtGains = [
  { site: "Viktoriapark", value: "7.205" },
  { site: "Stralauer Halbinsel", value: "4.520" },
];

for (const width of [320, 390]) {
  test(`Vergleich und Zieladresse sind bei ${width} px mit 200 % Schrift lesbar`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    await page.evaluate(() => document.fonts.ready);

    const table = page.getByRole("table");
    for (const [index, { site, value }] of districtGains.entries()) {
      await expect(table.getByRole("columnheader", { name: site, exact: true })).toHaveCount(1);
      const cell = table.locator(".survey-gains td").nth(index);
      const number = cell.locator(".comparison-value");
      const siteLabel = cell.locator(".comparison-site-label");
      await expect(number).toHaveText(value);
      await expect(siteLabel).toHaveText(site);
      await cell.scrollIntoViewIfNeeded();
      await expect(siteLabel).toBeInViewport({ ratio: 1 });
      await expect(number).toBeInViewport({ ratio: 1 });

      // Check the actual glyph run, since a cell can fit while its digits wrap or clip.
      const fitsOnOneLine = await number.evaluate(node => {
        const range = document.createRange();
        range.selectNodeContents(node);
        const fragments = range.getClientRects();
        const cellBox = node.closest("td")!.getBoundingClientRect();
        return fragments.length === 1 && fragments[0].width > 0 &&
          fragments[0].left >= Math.max(0, cellBox.left) - 1 &&
          fragments[0].right <= Math.min(innerWidth, cellBox.right) + 1;
      });
      expect(fitsOnOneLine, `Die Zahl ${value} muss vollständig in einer Zeile stehen`).toBe(true);
    }

    await page.getByRole("button", { name: "Route auswählen", exact: true }).click();
    const next = page.getByRole("button", { name: "Nächster Rang" });
    await next.focus();
    await page.keyboard.press("Enter");
    await expect(next).toBeFocused();
    const reading = page.locator(".survey-route-reading");
    await expect(reading).toContainText("1.441 m");
    const addresses = reading.locator(".survey-route-endpoints");
    await expect(addresses).toContainText("Flaschenkai");
    const streetFits = await addresses.evaluate(container => {
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      const street = "Flaschenkai";
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const index = node.textContent!.indexOf(street);
        if (index < 0) continue;
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + street.length);
        const pieces = range.getClientRects();
        const bounds = container.getBoundingClientRect();
        return pieces.length === 1 && pieces[0].width > 0 && pieces[0].left >= bounds.left - 1 &&
          pieces[0].right <= Math.min(innerWidth, bounds.right) + 1;
      }
      return false;
    });
    expect(streetFits, "Der Straßenname darf nicht in einzelne Buchstaben zerfallen").toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test("Desktop-Tabelle hat eindeutige Spalten und der erste Wohnblock bleibt beim Messwechsel gewählt", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const table = page.getByRole("table");
  for (const [index, { site, value }] of districtGains.entries()) {
    await expect(table.getByRole("columnheader", { name: site, exact: true })).toBeVisible();
    const cell = table.locator(".survey-gains td").nth(index);
    await expect(cell.locator(".comparison-site-label")).toBeHidden();
    await expect(cell.locator(".comparison-value")).toHaveText(value);
  }

  await page.getByRole("button", { name: "Route auswählen", exact: true }).click();
  await page.getByText("Alle Wohnblöcke anzeigen", { exact: true }).click();
  const choice = page.getByRole("combobox", { name: "Wohnblock auswählen" });
  const initialBlock = await choice.inputValue();
  expect(initialBlock).toBeTruthy();
  await page.getByRole("button", { name: "Luftlinie", exact: true }).click();
  await expect(choice).toHaveValue(initialBlock);
  await expect(page.locator(".atlas-map__block.is-selected")).toHaveAttribute("id", `atlas-block-${initialBlock}`);
});
