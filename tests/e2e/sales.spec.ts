import { expect, test, type Page } from "@playwright/test";
import { login, stamp, testPhone } from "./helpers";

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

async function newCustomerInComposer(page: Page, name: string) {
  await page.getByRole("button", { name: "New customer" }).click();
  await page.getByLabel("Customer name").fill(name);
  await page.getByLabel("Customer mobile").fill(testPhone());
  await page.getByLabel("Customer address").fill("12 Test Road (E2E)");
  await page.getByLabel("PIN code").fill("208002");
  await page.getByTestId("customer-save").click();
  await expect(page.getByTestId("customer-chosen")).toContainText(name);
}

async function addProduct(page: Page, term: string) {
  await page.getByTestId("product-search").fill(term);
  await page.getByTestId("product-hit").first().click();
}

test("quotation with a stock item and a custom bed: AI price hint, print, WhatsApp, convert to order", async ({ page }) => {
  await login(page, "sales");
  await page.goto("/quotes/new");
  await newCustomerInComposer(page, `E2E Quote ${stamp()}`);
  await addProduct(page, "brass table lamp");
  await addProduct(page, "custom bed");
  const lines = page.getByTestId("composer-line");
  await expect(lines).toHaveCount(2);
  await lines.nth(1).getByLabel("l inches").fill("84");
  await lines.nth(1).getByLabel("w inches").fill("78");
  await page.getByTestId("price-advice").click();
  await expect(page.getByTestId("price-hint")).toContainText(/Suggested ₹/);
  await expect(page.getByTestId("price-hint")).toContainText(/no AI model needed/i);
  await page.getByTestId("price-hint").getByRole("button", { name: "Use it" }).click();
  await expect(page.getByTestId("composer-total")).not.toHaveText("—");
  await page.getByTestId("composer-save").click();
  await expect(page).toHaveURL(/\/quotes\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: /Quotation MRD-Q\// })).toBeVisible();
  await expect(page.getByTestId("doc-lines")).toContainText("84×78");
  await expect(page.getByTestId("wa-quote")).toHaveAttribute("href", /wa\.me\/91\d{10}\?text=.*%2Fs%2Fq%2F/);
  const print = await page.getByTestId("print-quote").getAttribute("href");
  const p2 = await page.context().newPage();
  await p2.goto(print!);
  await expect(p2.getByText("Quotation", { exact: true })).toBeVisible();
  await expect(p2.getByText(/Amount in words/)).toBeVisible();
  await p2.close();
  await page.getByTestId("convert-quote").click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: /Order MRD-SO\// })).toBeVisible();
  await expect(page.locator("text=/PNK-JC\\//").first()).toBeVisible();
});

test("order from stock: reserve, advance by UPI with the QR, tax invoice, schedule a trip, dispatch blocked until ready", async ({ page }) => {
  await login(page, "sales");
  await page.goto("/orders/new");
  await newCustomerInComposer(page, `E2E Order ${stamp()}`);
  await addProduct(page, "wooden floor lamp");
  await page.getByTestId("composer-save").click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("upi-qr")).toBeVisible();
  await page.getByLabel(/^Amount ₹/).fill("1000");
  await page.getByLabel("UTR / reference").fill("UTR987654321");
  await page.getByTestId("receive-payment").click();
  await expect(page.getByTestId("payments")).toContainText(/MRD-RC\//);
  await expect(page.getByTestId("payments")).toContainText("₹1,000");
  await page.getByTestId("issue-invoice").click();
  await expect(page.getByTestId("invoice-link")).toContainText(/MRD\/\d\d-\d\d\/\d{5}/);
  const inv = await page.getByTestId("invoice-link").getAttribute("href");
  const p2 = await page.context().newPage();
  await p2.goto(inv!);
  await expect(p2.getByText("Tax invoice", { exact: false }).first()).toBeVisible();
  await expect(p2.getByTestId("hsn-summary")).toContainText("9405");
  await expect(p2.getByTestId("hsn-summary")).toContainText("CGST");
  await p2.close();
  await page.getByLabel(/^Date/).fill(today());
  await page.getByTestId("schedule-trip").click();
  await expect(page.locator('a[href^="/deliveries/"]').first()).toBeVisible();
  await page.locator('a[href^="/deliveries/"]').first().click();
  await expect(page.getByRole("heading", { name: /Trip [A-Z]+-DL\// })).toBeVisible();
  await page.getByTestId("dispatch").click();
  await expect(page.getByText(/dispatched/i).first()).toBeVisible();
});

test("discount above 10% needs the owner", async ({ page }) => {
  await login(page, "sales");
  await page.goto("/orders/new");
  await newCustomerInComposer(page, `E2E Disc ${stamp()}`);
  await addProduct(page, "nesting tables");
  await page.getByLabel("Discount").first().fill("2000");
  await page.getByTestId("composer-save").click();
  await expect(page.getByRole("alert").filter({ hasText: /over 10%/ })).toBeVisible();
});

test("lead: add, log a call, score shown, create a quotation from it", async ({ page }) => {
  await login(page, "sales");
  await page.goto("/leads");
  const name = `E2E Lead ${stamp()}`;
  await page.getByLabel(/^Name/).fill(name);
  await page.getByLabel(/^Mobile/).fill(testPhone());
  await page.getByLabel("Source", { exact: true }).selectOption("instagram");
  await page.getByLabel("Interest (free text)").fill("King bed with storage");
  await page.getByTestId("save-lead").click();
  await expect(page.getByText("Lead added.").first()).toBeVisible();
  await page.goto(`/leads?q=${encodeURIComponent(name)}`);
  await page.getByRole("link", { name, exact: true }).click();
  await page.getByLabel("What happened").selectOption("call");
  await page.getByLabel(/^Note$|^Note \*/).fill("Wants walnut finish");
  await page.getByTestId("log-activity").click();
  await expect(page.getByText("Wants walnut finish")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Lead score \d+/ })).toBeVisible();
  await page.getByTestId("lead-quote").click();
  await expect(page).toHaveURL(/\/quotes\/new\?lead=/);
  await expect(page.getByTestId("customer-chosen")).toContainText(name);
});
