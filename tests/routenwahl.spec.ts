import { expect, test } from "@playwright/test";

const boxhagenerBlock = "ua_einwohnerdichte_2025.0501160191000000";
const krachtBlock = "ua_einwohnerdichte_2025.0501196071000000";

for (const { width, fontSize } of [{ width: 390, fontSize: 100 }, { width: 320, fontSize: 200 }]) {
  test(`Straßensuche und Blockwahl bei ${width} px und ${fontSize} % Schrift`, async ({ page, browserName }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await page.addStyleTag({ content: `html { font-size: ${fontSize}%; }` });
    await page.evaluate(() => document.fonts.ready);
    await page.getByRole("button", { name: "Route auswählen", exact: true }).click();

    const search = page.getByRole("searchbox", { name: "Straße oder Gebiet suchen" });
    const pickerRegion = page.getByRole("region", { name: "Route auswählen", exact: true });
    const reading = page.locator(".survey-route-reading");
    const selected = page.locator(".atlas-map__block.is-selected");
    await expect(selected).toHaveAttribute("aria-pressed", "true");
    const initialBlock = await selected.getAttribute("id");
    const initialReading = await reading.innerText();

    await search.fill("Boxhagener Straße");
    const boxhagener = pickerRegion.getByRole("button", { name: /Boxhagener Straße/i });
    await expect(boxhagener.filter({ hasText: /Boxhagener Platz/i })).toHaveCount(4);
    const target = boxhagener.filter({ hasText: /903\s*m/ }).filter({ hasText: /Schreinerstr/i });
    await expect(target).toBeVisible();
    await expect(target).toContainText("2. Startpunkt von Westen");
    await expect(boxhagener.filter({ hasText: /856\s*m/ })).toContainText("3. Startpunkt von Westen");
    await expect(selected).toHaveAttribute("id", initialBlock!);
    expect(await reading.innerText()).toBe(initialReading);

    // Check actual text runs as well as the page width so overflow:hidden cannot hide a clipped label.
    const allTextFits = await boxhagener.evaluateAll(buttons => buttons.every(button => {
      const bounds = button.getBoundingClientRect();
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        for (const rect of range.getClientRects()) {
          if (rect.left < Math.max(0, bounds.left) - 1 || rect.right > Math.min(innerWidth, bounds.right) + 1) return false;
        }
      }
      return true;
    }));
    expect(allTextFits, "Treffertexte müssen vollständig in die Schaltflächen passen").toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    await search.focus();
    for (let step = 0; step < 12; step++) {
      await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
      if (await target.evaluate(node => node === document.activeElement)) break;
    }
    await expect(target).toBeFocused();
    expect(await target.evaluate(node => node.tagName)).toBe("BUTTON");
    await page.keyboard.press("Enter");
    await expect(reading).toContainText(/903\s*m/);
    await expect(reading).toContainText("Boxhagener Straße");
    await expect(reading).toContainText(/Schreinerstr/i);
    await expect(selected).toHaveAttribute("id", `atlas-block-${boxhagenerBlock}`);

    await search.fill("Krachtstrasse");
    const kracht = pickerRegion.getByRole("button", { name: /Krachtstraße/i }).filter({ hasText: /Stralauer Halbinsel/i });
    await expect(kracht).toHaveCount(1);
    await expect(kracht).toContainText(/1\.325\s*m/);
    await expect(kracht).toContainText(/Tunnelstr/i);
    await expect(selected).toHaveAttribute("id", `atlas-block-${boxhagenerBlock}`);

    await search.fill("qqzxkeinweg");
    await expect(kracht).toHaveCount(0);
    await expect(boxhagener).toHaveCount(0);
    const noMatches = pickerRegion.getByText(/\bkein(?:e|en)?\b|\b0\s+(?:Treffer|Ergebnisse)/i);
    await expect(noMatches.first()).toBeVisible();
    await expect(selected).toHaveAttribute("id", `atlas-block-${boxhagenerBlock}`);

    await search.fill("Krachtstrasse");
    await kracht.click();
    await expect(reading).toContainText(/1\.325\s*m/);
    await expect(reading).toContainText("Krachtstraße");
    await expect(selected).toHaveAttribute("id", `atlas-block-${krachtBlock}`);

    await search.fill("");
    const summary = page.locator("summary").filter({ hasText: "Alle Wohnblöcke anzeigen" });
    await summary.click();
    const picker = page.getByRole("combobox", { name: "Wohnblock auswählen" });
    await expect(picker.locator("option")).toHaveCount(485);
    await expect(picker).toHaveValue(krachtBlock);
    await picker.focus();
    await picker.selectOption(boxhagenerBlock);
    await expect(picker).toBeFocused();
    await expect(selected).toHaveAttribute("id", `atlas-block-${boxhagenerBlock}`);
    await expect(reading).toContainText(/903\s*m/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}

test("Weitere Treffer und Suche leeren behalten einen sinnvollen Tastaturfokus", async ({ page }) => {
  await page.goto("/#routenwahl");
  const picker = page.locator("#routenwahl");
  const search = picker.getByRole("searchbox");
  await search.fill("str");
  const results = picker.locator(".route-picker__result");
  const oldCount = await results.count();
  expect(oldCount).toBeGreaterThan(0);
  await picker.getByRole("button", { name: /Mehr anzeigen/ }).press("Enter");
  await expect(results.nth(oldCount)).toBeFocused();
  const clear = picker.getByRole("button", { name: "Leeren", exact: true });
  await clear.focus();
  await expect(clear).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
});

test("Jede Kartenfläche hat in beiden Messarten einen unterscheidbaren Namen", async ({ page }) => {
  await page.goto("/#routenwahl");
  const blocks = page.locator(".atlas-map__block");
  for (const mode of ["Fußweg", "Luftlinie"]) {
    await page.getByRole("button", { name: mode, exact: true }).click();
    const names = await blocks.evaluateAll(nodes => nodes.map(node => node.getAttribute("aria-label")));
    expect(names).toHaveLength(485);
    expect(new Set(names).size).toBe(names.length);
  }
});
