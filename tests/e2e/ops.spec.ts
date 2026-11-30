import { expect, test } from "@playwright/test";
import { login, stamp } from "./helpers";

test("workshop: open a job card, issue material against the BOM, log hours, move to the next stage", async ({ page }) => {
  await login(page, "workshop");
  await expect(page.getByTestId("stage-board")).toBeVisible();
  await page.getByTestId("job-card").first().click();
  await expect(page.getByRole("heading", { name: /Job card PNK-JC\// })).toBeVisible();
  const stage = await page.locator('[aria-current="step"]').innerText();
  await page.getByLabel("Quantity").fill("0.5");
  await page.getByTestId("issue-material").click();
  await expect(page.getByText("Issued.").first()).toBeVisible();
  await page.getByLabel("Hours").fill("2");
  await page.getByRole("button", { name: "Log hours" }).click();
  await expect(page.getByText("Hours logged.").first()).toBeVisible();
  const move = page.getByRole("button", { name: /^Done: move to / });
  if (await move.isVisible()) {
    await move.click();
    await expect(page.locator('[aria-current="step"]')).not.toHaveText(stage);
  }
  await expect(page.getByText(/Expected finish/)).toBeVisible();
});

test("purchases: create a PO for plywood and receive it into the workshop store", async ({ page }) => {
  await login(page, "inventory");
  await page.goto("/purchases/new");
  await page.getByLabel("Add item").selectOption({ label: "MR plywood 18 mm (8×4) (sheet)" });
  await page.getByLabel("Quantity").fill("5");
  await page.getByTestId("save-po").click();
  await expect(page).toHaveURL(/\/purchases\/[0-9a-f-]{36}$/);
  await page.getByLabel("Supplier invoice no.").fill(`INV-${stamp()}`);
  await page.getByTestId("receive-po").click();
  await expect(page.getByText(/received/i).first()).toBeVisible();
});

test("stock: send a display piece from the godown to the showroom and receive it", async ({ page }) => {
  await login(page, "inventory");
  await page.goto("/stock?tab=transfers");
  await page.getByLabel("From").selectOption({ label: "Panki godown" });
  await page.getByLabel("To").selectOption({ label: "Mall Road showroom floor" });
  const options = await page.getByLabel("Product").locator("option").allInnerTexts();
  await page.getByLabel("Product").selectOption({ label: options.find((o) => o.startsWith("OC-001-01"))! });
  await page.getByLabel("Quantity").fill("1");
  await page.getByLabel("Put on display at the destination").check();
  await page.getByTestId("send-transfer").click();
  await expect(page.getByText(/Transfer PNK-TR\//).first()).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Receive" }).first().click();
  await expect(page.getByText("Transfer received.").first()).toBeVisible();
});

test("service: open a warranty ticket for a delivered item and resolve it", async ({ page }) => {
  await login(page, "owner");
  await page.goto("/orders?tab=delivered");
  await page.locator('main table a[href^="/orders/"]').first().click();
  const phone = (await page.locator("dd", { hasText: /^9\d{9}$/ }).first().innerText()).trim();
  await page.goto(`/service?phone=${phone}`);
  await page.getByLabel("Item bought from us").selectOption({ index: 1 });
  await page.getByLabel("Describe the problem").fill("Drawer channel stuck (E2E)");
  await page.getByTestId("save-ticket").click();
  await expect(page).toHaveURL(/\/service\/[0-9a-f-]{36}$/);
  await expect(page.getByText(/in warranty/).first()).toBeVisible();
  await page.getByLabel("Status").selectOption("resolved");
  await page.getByLabel("What was done").fill("Channel replaced on site");
  await page.getByTestId("update-ticket").click();
  await expect(page.getByText("Ticket updated.").first()).toBeVisible();
});

test("exchange: propose an old sofa against an order, owner approves the value", async ({ page }) => {
  await login(page, "owner");
  await page.goto("/orders?tab=active");
  await page.locator('main table a[href^="/orders/"]').first().click();
  const phone = (await page.locator("dd", { hasText: /^9\d{9}$/ }).first().innerText()).trim();
  await page.goto(`/exchange?phone=${phone}`);
  await page.getByLabel("Against new order").selectOption({ index: 1 });
  await page.getByLabel(/^Old item/).fill(`Old sofa E2E ${stamp()}`);
  await page.getByLabel("Value offered ₹").fill("2500");
  await page.getByTestId("propose-exchange").click();
  await expect(page.getByText(/Exchange MRD-EX\/|Exchange PNK-EX\//).first()).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "OK" }).first().click();
  await expect(page.getByText("Approved.").first()).toBeVisible();
});

test("owner: reports with CSV, AI engines say which engine answered, settings save, audit", async ({ page }) => {
  await login(page, "owner");
  await page.goto("/reports");
  await expect(page.getByRole("heading", { name: "Margin by category" })).toBeVisible();
  const csv = await page.request.get("/api/reports/csv?report=sales_register");
  expect(csv.ok()).toBe(true);
  expect(await csv.text()).toContain("Invoice,Date,Status,Buyer");
  await page.goto("/ai?tab=deadstock");
  await expect(page.getByTestId("engine-note")).toContainText(/built-in statistical engine/);
  await page.goto("/ai?tab=delays");
  await expect(page.getByTestId("delay-row").first()).toBeVisible();
  await page.goto("/ai?tab=ask");
  await page.getByTestId("ask-input").fill("What were sales this week?");
  await page.getByTestId("ask-submit").click();
  await expect(page.getByTestId("ask-answer")).toContainText(/orders worth/);
  await expect(page.getByTestId("ask-answer").getByTestId("engine-note")).toBeVisible();
  await page.goto("/settings?tab=delivery");
  await page.getByTestId("save-settings-delivery").click();
  await expect(page.getByText("Settings saved.").first()).toBeVisible();
  await page.goto("/audit?q=settings.save");
  await expect(page.getByText("settings.save").first()).toBeVisible();
});

test("website API: create a key, list products, place an order idempotently, hit out-of-stock", async ({ page }) => {
  await login(page, "owner");
  await page.goto("/developers");
  await page.getByLabel("Name").fill(`E2E key ${stamp()}`);
  await page.getByTestId("create-key").click();
  const key = (await page.getByTestId("new-key").innerText()).trim();
  expect(key).toMatch(/^fms_[a-z0-9]{8}_/);
  const auth = { authorization: `Bearer ${key}` };
  const list = await page.request.get("/api/v1/products?category=mattresses&limit=3", { headers: auth });
  expect(list.ok()).toBe(true);
  const body = await list.json();
  expect(body.data.length).toBeGreaterThan(0);
  const v = body.data.flatMap((p: { variants: { sku: string; available: number }[] }) => p.variants).find((x: { available: number }) => x.available > 0);
  const stock = await page.request.get(`/api/v1/stock?sku=${v.sku}`, { headers: auth });
  expect((await stock.json()).data[0].available).toBeGreaterThan(0);
  const order = { external_ref: `WEB-E2E-${stamp()}`, customer: { name: "API Buyer", phone: `9008${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}` }, lines: [{ sku: v.sku, qty: 1 }] };
  const idem = `e2e-${stamp()}`;
  const r1 = await page.request.post("/api/v1/orders", { headers: { ...auth, "idempotency-key": idem }, data: order });
  expect(r1.status()).toBe(201);
  const o1 = await r1.json();
  const r2 = await page.request.post("/api/v1/orders", { headers: { ...auth, "idempotency-key": idem }, data: order });
  expect(r2.status()).toBe(201);
  expect(r2.headers()["idempotent-replayed"]).toBe("true");
  expect((await r2.json()).id).toBe(o1.id);
  const mismatch = await page.request.post("/api/v1/orders", { headers: { ...auth, "idempotency-key": idem }, data: { ...order, notes: "different" } });
  expect(mismatch.status()).toBe(409);
  const noKey = await page.request.post("/api/v1/orders", { headers: auth, data: order });
  expect(noKey.status()).toBe(400);
  const big = await page.request.post("/api/v1/orders", { headers: { ...auth, "idempotency-key": `e2e-big-${stamp()}` }, data: { ...order, external_ref: `WEB-BIG-${stamp()}`, lines: [{ sku: v.sku, qty: 20 }] } });
  expect(big.status()).toBe(409);
  expect((await big.json()).error.code).toBe("out_of_stock");
  const got = await page.request.get(`/api/v1/orders/${o1.id}`, { headers: auth });
  expect((await got.json()).data.number).toMatch(/-SO\//);
});

test("price tags with SKU QR, customer statement, e-way bill JSON for the portal", async ({ page }) => {
  await login(page, "owner");
  await page.goto("/catalogue?cat=beds");
  await page.getByTestId("product-card").first().click();
  const tags = await page.getByTestId("price-tags").getAttribute("href");
  await page.goto(tags!);
  await expect(page.getByTestId("price-tag").first()).toBeVisible();
  await page.goto("/customers");
  await page.locator('main table a[href^="/customers/"]').first().click();
  const st = await page.getByTestId("statement-link").getAttribute("href");
  await page.goto(st!);
  await expect(page.getByText("Statement of account")).toBeVisible();
  await page.goto("/invoices");
  const inv = await page.locator('main table a[href^="/print/invoice/"]').first().getAttribute("href");
  const id = inv!.split("/").pop();
  const j = await page.request.get(`/api/invoices/${id}/ewaybill`);
  expect(j.ok()).toBe(true);
  const body = await j.json();
  expect(body.billLists[0]).toMatchObject({ supplyType: "O", docType: "INV" });
  expect(body.billLists[0].itemList.length).toBeGreaterThan(0);
});
