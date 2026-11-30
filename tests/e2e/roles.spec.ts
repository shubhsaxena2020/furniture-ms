import { expect, test } from "@playwright/test";
import { login, USERS, type Who } from "./helpers";

test("health reports a real Postgres", async ({ request }) => {
  const r = await request.get("/api/health");
  expect(r.ok()).toBe(true);
  expect(await r.json()).toMatchObject({ ok: true, db: "postgres" });
});

test("signed-out users are sent to login; wrong password is refused", async ({ page }) => {
  await page.goto("/orders");
  await expect(page).toHaveURL(/\/login\?next=%2Forders/);
  await expect(page.getByTestId("demo-logins")).toBeVisible();
  await page.getByLabel("Email or mobile number").fill("owner@darukala.demo");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /Wrong email\/mobile or password/ })).toBeVisible();
});

for (const who of ["owner", "sales", "salesPhone", "workshop", "carpenter", "driver", "accounts", "inventory"] as Who[]) {
  test(`${who} signs in and lands on the right home`, async ({ page }) => {
    await login(page, who);
    await expect(page).toHaveURL(USERS[who].home);
    await expect(page.getByTestId("current-user")).toBeVisible();
  });
}

const FORBIDDEN: Record<string, string[]> = {
  sales: ["/settings", "/audit", "/developers", "/materials", "/purchases"],
  workshop: ["/quotes", "/payments", "/invoices", "/settings", "/leads", "/reports"],
  carpenter: ["/dashboard", "/orders", "/quotes", "/payments", "/stock", "/settings", "/customers"],
  driver: ["/dashboard", "/orders", "/workshop", "/invoices", "/settings", "/catalogue"],
  inventory: ["/quotes", "/payments", "/leads", "/settings", "/invoices"],
  accounts: ["/settings", "/audit", "/developers", "/leads"],
};

for (const [who, paths] of Object.entries(FORBIDDEN)) {
  test(`${who} cannot open pages outside their role`, async ({ page }) => {
    await login(page, who as Who);
    for (const p of paths) {
      await page.goto(p);
      await expect(page.getByTestId("forbidden"), p).toBeVisible();
    }
  });
}

test("crews cannot download reports; sales sees only their own quotations", async ({ page }) => {
  await login(page, "driver");
  const r = await page.request.get("/api/reports/csv?report=orders");
  expect(r.status()).toBe(403);
  await page.goto("/login");
  await page.context().clearCookies();
  await login(page, "sales");
  await page.goto("/quotes?tab=all");
  await expect(page.getByRole("heading", { name: "Quotations" })).toBeVisible();
  await expect(page.locator("text=(yours only)")).toBeVisible();
});

test("API without a key is refused; OpenAPI is public; tampered share links 404", async ({ request }) => {
  expect((await request.get("/api/v1/products")).status()).toBe(401);
  expect((await request.get("/api/v1/products", { headers: { authorization: "Bearer fms_abcdefgh_thisisnotavalidkeyatall0000" } })).status()).toBe(401);
  const spec = await request.get("/api/v1/openapi.json");
  expect(spec.ok()).toBe(true);
  expect((await spec.json()).openapi).toBe("3.1.0");
  expect((await request.get("/s/q/00000000-0000-0000-0000-000000000000.AAAAAAAAAAAAAAAAAAAAAA")).status()).toBe(404);
  expect((await request.get("/api/files/00000000-0000-0000-0000-000000000000")).status()).toBe(401);
});
