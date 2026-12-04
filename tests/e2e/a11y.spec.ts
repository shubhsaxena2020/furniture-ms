import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { can, homeFor, type Permission, type Role } from "../../src/lib/permissions";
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

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const ROLE_OF: Partial<Record<Who, Role>> = { owner: "owner", sales: "sales", workshop: "workshop", accounts: "accounts", inventory: "inventory", carpenter: "carpenter", driver: "delivery" };
const STAFF_ROLES: Who[] = ["owner", "sales", "workshop", "accounts", "inventory"];

type PageDef = { path: string; perm?: Permission };
/** Every static staff page, with the permission its page.tsx requires (src/lib/permissions.ts is the source of truth). */
const PAGES: PageDef[] = [
  { path: "/dashboard", perm: "dashboard.view" },
  { path: "/customers", perm: "customers.view" },
  { path: "/orders", perm: "orders.view" },
  { path: "/orders/new", perm: "orders.create" },
  { path: "/quotes", perm: "quotes.manage" },
  { path: "/quotes/new", perm: "quotes.manage" },
  { path: "/leads", perm: "leads.manage" },
  { path: "/payments", perm: "payments.receive" },
  { path: "/invoices", perm: "invoices.issue" },
  { path: "/exchange", perm: "exchange.propose" },
  { path: "/deliveries", perm: "deliveries.view" },
  { path: "/workshop", perm: "workshop.view" },
  { path: "/materials", perm: "materials.view" },
  { path: "/stock", perm: "stock.view" },
  { path: "/catalogue", perm: "catalogue.view" },
  { path: "/catalogue/new", perm: "catalogue.edit" },
  { path: "/purchases", perm: "purchases.view" },
  { path: "/purchases/new", perm: "purchases.manage" },
  { path: "/service", perm: "service.view" },
  { path: "/reports", perm: "reports.sales" },
  { path: "/ai", perm: "ai.view" },
  { path: "/settings", perm: "settings.manage" },
  { path: "/staff", perm: "commissions.view" },
  { path: "/audit", perm: "audit.view" },
  { path: "/developers", perm: "api.manage" },
  { path: "/account" },
];
/** Detail pages: opened by following the first matching link on the list page. */
const DETAILS: { list: string; href: RegExp; perm: Permission }[] = [
  { list: "/orders", href: /^\/orders\/[0-9a-f-]{8,}$/, perm: "orders.view" },
  { list: "/quotes", href: /^\/quotes\/[0-9a-f-]{8,}$/, perm: "quotes.manage" },
  { list: "/leads", href: /^\/leads\/[0-9a-f-]{8,}$/, perm: "leads.manage" },
  { list: "/customers", href: /^\/customers\/[0-9a-f-]{8,}$/, perm: "customers.view" },
  { list: "/deliveries", href: /^\/deliveries\/[0-9a-f-]{8,}$/, perm: "deliveries.view" },
  { list: "/workshop", href: /^\/workshop\/[0-9a-f-]{8,}$/, perm: "workshop.view" },
  { list: "/purchases", href: /^\/purchases\/[0-9a-f-]{8,}$/, perm: "purchases.view" },
  { list: "/service", href: /^\/service\/[0-9a-f-]{8,}$/, perm: "service.view" },
  { list: "/catalogue", href: /^\/catalogue\/[0-9a-f-]{8,}$/, perm: "catalogue.view" },
];
/** At 390 only the owner is swept in full; every other role gets this representative subset. */
const MOBILE_SUBSET = new Set(["/orders", "/customers", "/catalogue", "/stock", "/payments", "/reports", "/workshop", "/materials", "/account", "/orders/[id]", "/quotes/new"]);

async function scan(page: import("@playwright/test").Page, label: string, role: string, vp: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const bad = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  console.log(`AXE|${role}|${vp}|${label}|serious+critical=${bad.length}|total=${violations.length}|${violations.map((v) => `${v.id}:${v.impact}`).join(",")}`);
  if (REPORT_ONLY) {
    for (const v of bad) console.log(`AXEDETAIL|${role}|${vp}|${label}|${v.id}|${v.nodes.slice(0, 4).map((n) => n.target.join(" ") + " :: " + (n.any[0]?.message ?? n.failureSummary ?? "").replace(/\s+/g, " ").slice(0, 140)).join(" || ")}`);
    return;
  }
  expect.soft(bad.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`), `${role} @ ${vp} ${label}`).toEqual([]);
}

async function open(page: import("@playwright/test").Page, path: string) {
  await page.goto(path, { waitUntil: "load" });
  await expect(page.locator("main").first()).toBeVisible();
}

test.describe("every other staff page accessibility (axe)", () => {
  for (const who of STAFF_ROLES) {
    for (const vp of VIEWPORTS) {
      test(`${who} @ ${vp.name}: all reachable pages, no serious/critical axe violations @a11y`, async ({ page }) => {
        test.setTimeout(480_000);
        const role = ROLE_OF[who]!;
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await login(page, who);
        const full = who === "owner" || vp.name === "1440";
        const home = homeFor(role);
        let visited = 0;
        for (const def of PAGES) {
          if (def.perm && !can(role, def.perm)) continue;
          if (def.path === home) continue; // covered by the landing page test above
          if (!full && !MOBILE_SUBSET.has(def.path)) continue;
          await open(page, def.path);
          await scan(page, def.path, who, vp.name);
          visited++;
        }
        for (const d of DETAILS) {
          if (!can(role, d.perm)) continue;
          if (!full && !MOBILE_SUBSET.has(`${d.list}/[id]`)) continue;
          await open(page, d.list);
          const hrefs = await page.locator("main a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
          const target = hrefs.find((h) => d.href.test(h));
          if (!target) {
            console.log(`AXE|${who}|${vp.name}|${d.list}/[id]|skipped (no row to open)`);
            continue;
          }
          await open(page, target);
          await scan(page, `${d.list}/[id]`, who, vp.name);
          visited++;
        }
        expect(visited).toBeGreaterThan(0);
      });
    }
  }

  for (const who of ["carpenter", "driver"] as Who[]) {
    test(`${who} @ 390: crew pages, no serious/critical axe violations @a11y`, async ({ page }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width: 390, height: 844 });
      await login(page, who);
      await open(page, "/account");
      await scan(page, "/account", who, "390");
      await open(page, "/m");
      const hrefs = await page.locator("main a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
      const target = hrefs.find((h) => /^\/m\/[jd]\/[0-9a-f-]{8,}$/.test(h));
      if (target) {
        await open(page, target);
        await scan(page, "/m/[j|d]/[id]", who, "390");
      }
    });
  }

  for (const vp of VIEWPORTS) {
    test(`login @ ${vp.name}: idle and error state @a11y`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto("/login");
      await expect(page.getByLabel("Email or mobile number")).toBeVisible();
      await scan(page, "/login", "anon", vp.name);
      await page.getByLabel("Email or mobile number").fill("nobody@darukala.demo");
      await page.getByLabel("Password").fill("wrong-password-1");
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByRole("alert").filter({ hasText: /\S/ }).first()).toBeVisible();
      await scan(page, "/login (error)", "anon", vp.name);
    });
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
    await expect(page.locator("main details summary svg").first()).toBeAttached();
    const d = await page.evaluate(() => getComputedStyle(document.querySelector("main details summary svg")!).transitionDuration);
    expect(Math.max(...d.split(",").map((x) => parseFloat(x)))).toBeLessThan(0.01);
  });
});
