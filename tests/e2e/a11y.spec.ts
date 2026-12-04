import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { login, USERS, type Who } from "./helpers";

const ROLES = Object.keys(USERS) as Who[];
const VIEWPORTS = [
  { name: "1440", width: 1440, height: 900 },
  { name: "390", width: 390, height: 844 },
];
// A11Y_REPORT=1 only prints counts (used to record a before/after baseline).
const REPORT_ONLY = process.env.A11Y_REPORT === "1";

test.describe("staff landing page accessibility (axe)", () => {
  for (const role of ROLES) {
    for (const vp of VIEWPORTS) {
      test(`${role} @ ${vp.name}: no serious/critical axe violations @a11y`, async ({ page }) => {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await login(page, role); // lands on each role's own home (dashboard, workshop, stock or /m)
        await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
        const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        const bad = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        console.log(`AXE|${role}|${vp.name}|${page.url().replace(/^https?:\/\/[^/]+/, "")}|serious+critical=${bad.length}|total=${violations.length}|${violations.map((v) => `${v.id}:${v.impact}`).join(",")}`);
        if (REPORT_ONLY) return;
        expect(bad.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      });
    }
  }
});

test.describe("staff shell keyboard flows", () => {
  test("Ctrl+K opens the palette, arrows+Enter navigate, Esc closes and restores focus", async ({ page }) => {
    await login(page, "owner");
    await page.goto("/dashboard");
    const trigger = page.getByRole("button", { name: /command palette/i });
    await trigger.focus();
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Command palette" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("combobox")).toBeFocused();
    await expect(dialog.getByRole("listbox")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();

    await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Control+k");
    await expect(dialog).toBeHidden();

    await page.keyboard.press("Control+k");
    await dialog.getByRole("combobox").fill("Customers");
    await page.keyboard.press("ArrowDown");
    await expect(dialog.getByRole("option", { selected: true })).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await page.waitForURL(/\/customers/);
  });

  test("skip link is first tab stop and moves focus to main", async ({ page }) => {
    await login(page, "owner");
    await page.goto("/dashboard");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("main#main")).toBeFocused();
  });

  test("collapsed dashboard sections toggle with Enter and Space", async ({ page }) => {
    await login(page, "owner");
    await page.goto("/dashboard");
    const fold = page.locator("main details").first();
    await expect(fold).not.toHaveAttribute("open", /.*/);
    await fold.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(fold).toHaveAttribute("open", "");
    await page.keyboard.press("Space");
    await expect(fold).not.toHaveAttribute("open", /.*/);
  });

  test("sidebar More opens by keyboard and Tab never traps", async ({ page }) => {
    await login(page, "owner");
    await page.goto("/dashboard");
    const details = page.locator('nav[aria-label="Main"] details');
    await details.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(details).toHaveAttribute("open", "");
    const seen = new Set<string>();
    for (let i = 0; i < 80; i++) {
      await page.keyboard.press("Tab");
      seen.add(await page.evaluate(() => `${document.activeElement?.tagName}:${document.activeElement?.textContent?.trim().slice(0, 20)}:${(document.activeElement as HTMLAnchorElement)?.href ?? ""}`));
    }
    expect(seen.size).toBeGreaterThan(10);
  });

  test("mobile menu: focus moves in, Esc closes and returns focus, closed menu is not tabbable", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await login(page, "owner");
    await page.goto("/dashboard");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: "Customers" })).toBeHidden();
    const opener = page.getByRole("button", { name: "Open menu" });
    await opener.click();
    await expect(nav.getByRole("link", { name: "Customers" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Close menu" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(nav.getByRole("link", { name: "Customers" })).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test("prefers-reduced-motion disables transitions", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await login(page, "owner");
    await page.goto("/dashboard");
    const d = await page.evaluate(() => getComputedStyle(document.querySelector("main details summary svg") ?? document.body).transitionDuration);
    expect(Math.max(...d.split(",").map((x) => parseFloat(x)))).toBeLessThan(0.01);
  });
});
