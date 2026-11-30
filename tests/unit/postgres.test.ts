/**
 * True-parallel races on a REAL Postgres (separate connections). PGlite runs one query at a time,
 * so races only show up here. Runs when TEST_DATABASE_URL is set (CI service container or a local
 * Docker Postgres). The database is wiped, migrated and seeded first.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { and, eq, inArray, sql } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { DB } from "@/db";
import { LOCKDOWN_SQL } from "@/db/lockdown";
import { nextDocNumber, branchLite } from "@/server/common";
import { createOrder, createQuote } from "@/server/sales";
import { issueInvoice, receivePayment } from "@/server/money";
import { createJobCard, issueToJob } from "@/server/workshop";
import { upsertCustomer } from "@/server/backoffice";
import { apiCreateOrder } from "@/server/api";
import { addMaterial } from "@/server/stock";
import { fixture, migrationStatements } from "./helpers";

const url = process.env.TEST_DATABASE_URL;
const d = url ? describe : describe.skip;

d("real Postgres concurrency", () => {
  let client: ReturnType<typeof postgres>;
  let f: Awaited<ReturnType<typeof fixture>>;
  const cust = async () => (await upsertCustomer(f.db, { name: "Race Buyer", phone: `9004${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}` })).id;

  beforeAll(async () => {
    client = postgres(url!, { max: 30, prepare: false, onnotice: () => {} });
    await client.unsafe("drop schema if exists public cascade; create schema public; drop schema if exists drizzle cascade;");
    for (const st of migrationStatements()) await client.unsafe(st);
    await client.unsafe(LOCKDOWN_SQL);
    f = await fixture(drizzle(client, { schema }) as unknown as DB);
  }, 180_000);
  afterAll(async () => {
    await client?.end();
  });

  it("RLS is enabled on every table (the Supabase Data API cannot read data)", async () => {
    const rows = await client`select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'`;
    expect(rows.length).toBeGreaterThan(35);
    expect(rows.filter((r) => !r.relrowsecurity).map((r) => r.relname)).toEqual([]);
  });

  it("40 parallel invoice numbers are unique, gap-free and ≤ 16 characters", async () => {
    const b = { code: "RACE", invoicePrefix: "RC" };
    const nums = await Promise.all(Array.from({ length: 40 }, () => f.db.transaction((tx) => nextDocNumber(tx, "invoice", b, "2026-12-01"))));
    expect(new Set(nums).size).toBe(40);
    expect(nums.map((n) => Number(n.split("/")[2])).sort((a, z) => a - z)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    for (const n of nums) expect(n.length).toBeLessThanOrEqual(16);
  });

  it("30 parallel quotations get unique consecutive numbers", async () => {
    const [v] = await f.db.select().from(schema.productVariants).limit(1);
    const customerId = await cust();
    const before = Number((await f.db.execute(sql`select coalesce(max(value),0) as v from counters where key like 'quote:MRD:%'`) as unknown as { v: number }[])[0]?.v ?? 0);
    const qs = await Promise.all(Array.from({ length: 30 }, () => createQuote(f.db, { branchId: f.mrd.id, customerId, priceMode: "inclusive", lines: [{ kind: "stock", variantId: v.id, qty: 1, unitPrice: v.price }] }, f.actor, { unlimited: true })));
    const seq = qs.map((q) => Number(q.number.split("/")[2])).sort((a, z) => a - z);
    expect(new Set(seq).size).toBe(30);
    expect(seq).toEqual(Array.from({ length: 30 }, (_, i) => before + i + 1));
  });

  it("12 buyers for the last unit of a sofa: exactly one order reserves it", async () => {
    const [v] = await f.db.select().from(schema.productVariants).where(eq(schema.productVariants.sku, "SF-002-01"));
    const loc = await f.loc("MRD-BS");
    // Exactly one free unit at this location.
    await f.db.execute(sql`INSERT INTO stock (location_id, variant_id, on_hand, reserved, display) VALUES (${loc.id}, ${v.id}, 1, 0, 0)
      ON CONFLICT (location_id, variant_id) DO UPDATE SET on_hand = 1, reserved = 0, display = 0`);
    const customers = await Promise.all(Array.from({ length: 12 }, cust));
    const res = await Promise.allSettled(customers.map((customerId) => createOrder(f.db, { branchId: f.mrd.id, customerId, priceMode: "inclusive", lines: [{ kind: "stock", variantId: v.id, qty: 1, unitPrice: v.price, locationId: loc.id }] }, f.actor, { unlimited: true })));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of res) if (r.status === "rejected") expect(String(r.reason)).toMatch(/Out of stock|left/);
    const st = await f.stockOf(loc.id, v.id);
    expect(st).toMatchObject({ onHand: 1, reserved: 1 });
    // No orphan orders from the failed attempts (each order is one transaction).
    const lines = await f.db.select().from(schema.orderLines).where(and(eq(schema.orderLines.variantId, v.id), eq(schema.orderLines.locationId, loc.id)));
    expect(lines).toHaveLength(1);
  });

  it("8 cashiers taking the full balance at once (different forms): only one payment is accepted", async () => {
    const [v] = await f.db.select().from(schema.productVariants).where(eq(schema.productVariants.sku, "DC-001-01"));
    const o = await createOrder(f.db, { branchId: f.mrd.id, customerId: await cust(), priceMode: "inclusive", lines: [{ kind: "custom", variantId: null, productId: (await f.product("CU-016")).id, qty: 1, unitPrice: 1_000_000 }] }, f.actor, { unlimited: true });
    void v;
    const res = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => receivePayment(f.db, { orderId: o.id, amount: o.total, mode: "upi", reference: `UTR${i}`, idemKey: `race-full-${o.id}-${i}` }, f.actor)));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const pays = await f.db.select().from(schema.payments).where(eq(schema.payments.orderId, o.id));
    expect(pays.reduce((s, p) => s + p.amount, 0)).toBe(o.total);
    const [o2] = await f.db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(o2.paid).toBe(o.total);
  });

  it("the same payment submitted 8 times (double tap / retry): recorded once", async () => {
    const o = await createOrder(f.db, { branchId: f.mrd.id, customerId: await cust(), priceMode: "inclusive", lines: [{ kind: "custom", productId: (await f.product("CU-016")).id, qty: 1, unitPrice: 2_000_000 }] }, f.actor, { unlimited: true });
    const key = `race-same-${o.id}`;
    const res = await Promise.all(Array.from({ length: 8 }, () => receivePayment(f.db, { orderId: o.id, amount: 500_000, mode: "cash", idemKey: key }, f.actor)));
    expect(new Set(res.map((r) => r.payment.id)).size).toBe(1);
    const pays = await f.db.select().from(schema.payments).where(eq(schema.payments.orderId, o.id));
    expect(pays).toHaveLength(1);
    const [o2] = await f.db.select().from(schema.orders).where(eq(schema.orders.id, o.id));
    expect(o2.paid).toBe(500_000);
  });

  it("two job cards drawing the last 3 sheets of ply: exactly one gets them, stock never goes negative", async () => {
    const ply = await f.material("PLY-MR12");
    const store = await f.loc("PNK-WS");
    await f.db.execute(sql`UPDATE material_stock SET qty = 3 WHERE location_id = ${store.id} AND material_id = ${ply.id}`);
    const cu = await f.product("CU-009");
    const jobs = await Promise.all([1, 2].map(() => f.db.transaction((tx) => createJobCard(tx, { branchId: f.pnk.id, productId: cu.id, title: "Race job", specs: {}, qty: 1 }, f.actor))));
    const res = await Promise.allSettled(jobs.map((j) => issueToJob(f.db, { jobCardId: j.id, materialId: ply.id, locationId: store.id, qty: 3 }, f.actor)));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await f.matQty(store.id, ply.id)).toBe(0);
    const issued = await f.db.select().from(schema.jobMaterials).where(and(inArray(schema.jobMaterials.jobCardId, jobs.map((j) => j.id)), eq(schema.jobMaterials.materialId, ply.id)));
    expect(issued.reduce((s, r) => s + Number(r.issued), 0)).toBe(3);
  });

  it("10 job cards drawing 1 sheet each from 6 in store: exactly 6 succeed", async () => {
    const lam = await f.material("LAM-08");
    const store = await f.loc("PNK-WS");
    await f.db.execute(sql`UPDATE material_stock SET qty = 6 WHERE location_id = ${store.id} AND material_id = ${lam.id}`);
    const cu = await f.product("CU-009");
    const jobs = await Promise.all(Array.from({ length: 10 }, () => f.db.transaction((tx) => createJobCard(tx, { branchId: f.pnk.id, productId: cu.id, title: "Race job", specs: {}, qty: 1 }, f.actor))));
    const res = await Promise.allSettled(jobs.map((j) => issueToJob(f.db, { jobCardId: j.id, materialId: lam.id, locationId: store.id, qty: 1 }, f.actor)));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(6);
    expect(await f.matQty(store.id, lam.id)).toBe(0);
    await addMaterial(f.db, { locationId: store.id, materialId: lam.id, qty: 20, kind: "adjust" }, f.actor);
  });

  it("10 parallel invoice requests for one order: exactly one invoice", async () => {
    const o = await createOrder(f.db, { branchId: f.mrd.id, customerId: await cust(), priceMode: "inclusive", lines: [{ kind: "custom", productId: (await f.product("CU-016")).id, qty: 1, unitPrice: 1_500_000 }] }, f.actor, { unlimited: true });
    const res = await Promise.allSettled(Array.from({ length: 10 }, () => issueInvoice(f.db, { orderId: o.id }, f.actor)));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const inv = await f.db.select().from(schema.invoices).where(eq(schema.invoices.orderId, o.id));
    expect(inv).toHaveLength(1);
  });

  it("the website retrying an order 6 times at once creates one order", async () => {
    const [v] = await f.db.select().from(schema.productVariants).where(eq(schema.productVariants.sku, "CU-002-01"));
    const body = { external_ref: `WEB-RACE-${Date.now()}`, customer: { name: "Web Race", phone: "9004999999" }, lines: [{ sku: v.sku, qty: 1 }] };
    const res = await Promise.allSettled(Array.from({ length: 6 }, () => apiCreateOrder(f.db, body)));
    const ok = res.filter((r): r is PromiseFulfilledResult<{ status: number; body: unknown }> => r.status === "fulfilled");
    expect(ok.length).toBeGreaterThanOrEqual(1);
    expect(new Set(ok.map((r) => (r.value.body as { id: string }).id)).size).toBe(1);
    const orders = await f.db.select().from(schema.orders).where(eq(schema.orders.externalRef, body.external_ref));
    expect(orders).toHaveLength(1);
  });

  it("branch lookups are cached safely across parallel callers", async () => {
    const all = await Promise.all(Array.from({ length: 20 }, () => branchLite(f.db, f.mrd.id)));
    expect(new Set(all.map((b) => b.code))).toEqual(new Set(["MRD"]));
  });
});
