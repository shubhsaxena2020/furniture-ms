import { expect, test, type Page } from "@playwright/test";
import { login, stamp, testPhone } from "./helpers";

// 1×1 PNG: decodable by createImageBitmap, so the in-browser compression path runs for real.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

async function noHorizontalScroll(page: Page) {
  const w = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(w).toBeLessThanOrEqual(1);
}

test("@phone sales on a phone: quick lead and a stock order with a trip for the driver; driver completes it with photo + signature", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, "sales");
  await noHorizontalScroll(page);
  await page.goto("/leads");
  await page.getByLabel(/^Name/).fill(`Phone Lead ${stamp()}`);
  await page.getByLabel(/^Mobile/).fill(testPhone());
  await page.getByTestId("save-lead").click();
  await expect(page.getByText("Lead added.").first()).toBeVisible();

  await page.goto("/orders/new");
  await page.getByRole("button", { name: "New customer" }).click();
  const name = `Phone Order ${stamp()}`;
  await page.getByLabel("Customer name").fill(name);
  await page.getByLabel("Customer mobile").fill(testPhone());
  await page.getByLabel("Customer address").fill("5 Phone Street (E2E)");
  await page.getByTestId("customer-save").click();
  await expect(page.getByTestId("customer-chosen")).toContainText(name);
  await page.getByTestId("product-search").fill("bamboo book shelf");
  await page.getByTestId("product-hit").first().click();
  await page.getByTestId("composer-save").click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);
  await noHorizontalScroll(page);
  await page.getByTestId("issue-invoice").click();
  await expect(page.getByTestId("invoice-link")).toBeVisible();
  await page.getByLabel(/^Date/).fill(today());
  await page.getByLabel("Driver").selectOption({ label: "Pappu Yadav (DEMO)" });
  await page.getByTestId("schedule-trip").click();
  const trip = page.locator('a[href^="/deliveries/"]').first();
  await expect(trip).toBeVisible();
  const tripNo = (await trip.innerText()).split(" · ")[0].trim();

  // Driver's phone.
  await page.context().clearCookies();
  await login(page, "driver");
  await noHorizontalScroll(page);
  await page.getByTestId("my-trip").filter({ hasText: name }).first().click();
  await expect(page.getByRole("heading", { name: tripNo })).toBeVisible();
  await page.getByTestId("crew-dispatch").click();
  await expect(page.getByTestId("pod-submit")).toBeVisible();
  await page.getByTestId("pod-submit").click();
  await expect(page.getByRole("alert").filter({ hasText: /photo/ })).toBeVisible();
  await page.getByTestId("pod-photo-input").setInputFiles({ name: "pod.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByAltText("Delivery photo preview")).toBeVisible();
  const pad = page.getByTestId("signature-pad");
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + 80, { steps: 8 });
  await page.mouse.move(box.x + 200, box.y + 30, { steps: 8 });
  await page.mouse.up();
  await page.getByTestId("pod-submit").click();
  await expect(page).toHaveURL(/\/m$/);
  await expect(page.getByTestId("my-trip").filter({ hasText: name }).first()).toContainText(/Delivered/i);
});

test("@phone carpenter sees assigned job cards and can log hours", async ({ page }) => {
  await login(page, "carpenter");
  await noHorizontalScroll(page);
  const job = page.getByTestId("my-job").first();
  if ((await job.count()) === 0) test.skip(true, "no job assigned to this carpenter in the current data");
  await job.click();
  await page.getByLabel("Hours worked today").fill("1.5");
  await page.getByRole("button", { name: "Log hours" }).click();
  await expect(page.getByText("Hours logged.").first()).toBeVisible();
  await noHorizontalScroll(page);
});
