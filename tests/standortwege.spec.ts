import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("Fußwege jedes Standorts lassen sich blockweise vergleichen", async ({ page }) => {
  await page.goto("/");
  for (const site of [
    { name: "Viktoriapark", count: 10, street: "Hagelberger Straße", before: "819 m", after: "138 m" },
    { name: "Stralauer Halbinsel", count: 13, street: "Krachtstraße", before: "1.325 m", after: "61 m" },
  ]) {
    await page.getByRole("button", { name: site.name, exact: true }).click();
    const example = page.locator(".scenario-walks");
    const toggle = example.locator("summary");
    await toggle.focus();
    await page.keyboard.press("Enter");
    const select = example.getByRole("combobox");
    await expect(select.locator("option")).toHaveCount(site.count);
    await expect(select.locator("option:checked")).toContainText(site.street);
    const distances = example.locator("dd");
    await expect(distances).toHaveText([site.before, site.after]);
    const fileStarted = page.waitForEvent("download");
    await example.getByRole("link", { name: /Fußwege aller/ }).click();
    const file = await fileStarted;
    const csv = await readFile((await file.path())!, "utf8");
    const lines = csv.trim().split("\r\n");
    expect(lines).toHaveLength(site.count + 1);
    expect(lines[1].split(";").slice(3)).toEqual([site.street,
      site.before.replace(/[^0-9]/g, ""), site.after.replace(/[^0-9]/g, "")]);
    await select.selectOption({ index: 1 });
    await expect(distances.nth(1)).not.toHaveText(site.after);
  }
});
