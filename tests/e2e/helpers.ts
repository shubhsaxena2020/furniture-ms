import { expect, type Page } from "@playwright/test";

export const USERS = {
  owner: { id: "owner@darukala.demo", pw: "Owner@2026", home: /\/dashboard/ },
  sales: { id: "sales@darukala.demo", pw: "Sales@2026", home: /\/dashboard/ },
  salesPhone: { id: "9000020012", pw: "Sales@2026", home: /\/dashboard/ },
  workshop: { id: "workshop@darukala.demo", pw: "Workshop@2026", home: /\/workshop/ },
  carpenter: { id: "carpenter@darukala.demo", pw: "Carpenter@2026", home: /\/m$/ },
  fitter: { id: "fitter@darukala.demo", pw: "Carpenter@2026", home: /\/m$/ },
  driver: { id: "driver@darukala.demo", pw: "Delivery@2026", home: /\/m$/ },
  accounts: { id: "accounts@darukala.demo", pw: "Accounts@2026", home: /\/dashboard/ },
  inventory: { id: "inventory@darukala.demo", pw: "Inventory@2026", home: /\/stock/ },
} as const;
export type Who = keyof typeof USERS;

export async function login(page: Page, who: Who) {
  const u = USERS[who];
  await page.goto("/login");
  await page.getByLabel("Email or mobile number").fill(u.id);
  await page.getByLabel("Password").fill(u.pw);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(u.home, { timeout: 45_000 });
}

/** Unique-ish suffix so repeated runs against a shared database do not collide. */
export const stamp = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;

/** A fresh valid Indian mobile number in the 9000… demo range. */
export const testPhone = () => `90009${String(Math.floor(Math.random() * 100000)).padStart(5, "0")}`;
