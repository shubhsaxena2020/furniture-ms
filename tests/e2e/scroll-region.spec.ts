import { expect, test } from "@playwright/test";
import { login } from "./helpers";

/** The scroll container of the first DataTable on the page (the div directly wrapping a <table>). */
const wrap = (page: import("@playwright/test").Page) => page.locator("main div:has(> table)").first();

test.describe("scroll regions are tab stops only while they overflow", () => {
  test("1440: a table that fits is not a tab stop and has no role", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await login(page, "owner");
    await page.goto("/orders");
    const w = wrap(page);
    await expect(w).toBeVisible();
    expect(await w.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
    await expect(w).not.toHaveAttribute("tabindex", /.*/);
    await expect(w).not.toHaveAttribute("role", /.*/);
    // No unnamed, role-less focusable scrollers anywhere in main.
    const stops = await page.locator("main [tabindex='0']").evaluateAll((els) => els.filter((e) => e.tagName !== "A" && !e.getAttribute("role") && !e.getAttribute("aria-label")).length);
    expect(stops).toBe(0);
    // Tabbing through the page never lands on the table wrapper.
    await page.locator("main").focus();
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      expect(await w.evaluate((e) => e === document.activeElement)).toBe(false);
    }
  });

  test("390: an overflowing table is a named region and a tab stop", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, "owner");
    await page.goto("/orders");
    const w = wrap(page);
    await expect(w).toHaveAttribute("tabindex", "0");
    await expect(w).toHaveAttribute("role", "region");
    const name = await w.getAttribute("aria-label");
    expect((name ?? "").trim().length).toBeGreaterThan(0);
    await expect(page.getByRole("region", { name: name! }).first()).toBeVisible();
    await w.focus();
    await expect(w).toBeFocused();
  });

  test("growing the viewport removes the tab stop again", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, "owner");
    await page.goto("/orders");
    const w = wrap(page);
    await expect(w).toHaveAttribute("tabindex", "0");
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(w).not.toHaveAttribute("tabindex", /.*/);
    await expect(w).not.toHaveAttribute("role", /.*/);
  });
});
