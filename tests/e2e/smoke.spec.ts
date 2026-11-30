import { expect, test } from "@playwright/test";
import { login } from "./helpers";

const PAGES = ["/dashboard", "/leads", "/customers", "/quotes", "/quotes/new", "/orders", "/orders/new", "/payments", "/payments?tab=due", "/payments?tab=finance", "/invoices", "/catalogue", "/catalogue/new", "/stock", "/stock?tab=ageing", "/stock?tab=transfers", "/stock?tab=moves", "/materials", "/materials?tab=moves", "/purchases", "/purchases?tab=suppliers", "/purchases/new", "/workshop", "/workshop?tab=done", "/workshop?tab=new", "/deliveries", "/m", "/service", "/exchange", "/staff", "/reports", "/ai?tab=price", "/ai?tab=deadstock", "/ai?tab=season", "/ai?tab=leads", "/ai?tab=delays", "/ai?tab=ask", "/settings", "/settings?tab=workshop", "/settings?tab=catalogue", "/settings?tab=places", "/developers", "/audit", "/account"];

test("every owner page renders without errors", async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, "owner");
  for (const p of PAGES) {
    const res = await page.goto(p);
    expect(res?.status(), p).toBeLessThan(400);
    await expect(page.locator("h1").first(), p).toBeVisible();
    await expect(page.getByText("Application error"), p).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test("detail pages render (first order, quote, product, job card, trip, ticket, lead, customer)", async ({ page }) => {
  test.setTimeout(240_000);
  await login(page, "owner");
  for (const [list, link] of [
    ["/orders?tab=delivered", "/orders/"],
    ["/quotes?tab=all", "/quotes/"],
    ["/catalogue", "/catalogue/"],
    ["/workshop", "/workshop/"],
    ["/deliveries", "/deliveries/"],
    ["/service?tab=resolved", "/service/"],
    ["/leads", "/leads/"],
    ["/customers", "/customers/"],
  ] as const) {
    await page.goto(list);
    const a = page.locator(`main a[href^="${link}"]:not([href$="/new"])`).first();
    if ((await a.count()) === 0) continue;
    const href = await a.getAttribute("href");
    const res = await page.goto(href!);
    expect(res?.status(), href!).toBeLessThan(400);
    await expect(page.locator("h1").first()).toBeVisible();
  }
});
