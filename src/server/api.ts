import { and, asc, eq, gt, inArray, sql } from "drizzle-orm";
import { after } from "next/server";
import { z } from "zod";
import type { Executor } from "@/db";
import { branches, categories, deliveries, invoices, leads, locations, orderLines, orders, payments, productVariants, products, stock } from "@/db/schema";
import { ApiError } from "@/lib/api";
import { getSetting } from "@/lib/settings";
import { signWebhook } from "@/lib/sign";
import { addDays, todayIST } from "@/lib/time";
import { addLeadActivity, upsertCustomer, createLead } from "./backoffice";
import { normalizePhone } from "@/lib/phone";
import { receivePayment } from "./money";
import { cancelOrder, createOrder, pickLocation, type DocLineInput } from "./sales";
import { isUniqueViolation } from "./common";

const API_ACTOR = { userId: null, userName: "Website API" };

export function imageUrl(base: string, id: string) {
  return `${base}/api/v1/images/${id}`;
}

/** Published products with variants, prices (GST-inclusive, paise) and availability. */
export async function listProducts(db: Executor, base: string, q: { category?: string; q?: string; updatedSince?: string; limit: number; cursor?: string; slug?: string }) {
  const { publishZeroStock } = await getSetting(db, "api");
  const conds = [eq(products.published, true), eq(products.active, true)];
  if (q.slug) conds.push(eq(products.slug, q.slug));
  if (q.category) conds.push(eq(categories.slug, q.category));
  if (q.q) conds.push(sql`(${products.name} ILIKE ${"%" + q.q + "%"} OR ${products.tags} ILIKE ${"%" + q.q + "%"})`);
  if (q.updatedSince) conds.push(gt(products.updatedAt, new Date(q.updatedSince)));
  if (q.cursor) conds.push(gt(products.code, q.cursor));
  const rows = await db
    .select({ p: products, cat: categories.slug, catName: categories.name })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(...conds))
    .orderBy(asc(products.code))
    .limit(q.limit + 1);
  const page = rows.slice(0, q.limit);
  const ids = page.map((r) => r.p.id);
  const vars = ids.length ? await db.select().from(productVariants).where(and(inArray(productVariants.productId, ids), eq(productVariants.active, true))).orderBy(asc(productVariants.sku)) : [];
  const avail = await freeBySku(db, vars.map((v) => v.id));
  const data = page
    .map(({ p, cat, catName }) => {
      const vs = vars.filter((v) => v.productId === p.id);
      return {
        id: p.id,
        code: p.code,
        slug: p.slug,
        name: p.name,
        category: { slug: cat, name: catName },
        kind: p.kind,
        description: p.description,
        specs: p.specs,
        hsn: p.hsn,
        gst_rate: p.taxRateBp / 100,
        prices_include_gst: true,
        warranty_months: p.warrantyMonths,
        lead_days: p.leadDays,
        tags: p.tags ? p.tags.split(",").map((t) => t.trim()).filter(Boolean) : [],
        images: p.imageIds.map((i) => imageUrl(base, i)),
        variants: vs.map((v) => ({ id: v.id, sku: v.sku, name: v.name, options: v.options, price: v.price, mrp: v.mrp, currency: "INR", dims: v.dims, available: avail.get(v.id) ?? 0, made_to_order: p.kind !== "stock" })),
        updated_at: p.updatedAt.toISOString(),
      };
    })
    .filter((p) => publishZeroStock || p.kind !== "stock" || p.variants.some((v) => v.available > 0));
  return { data, next_cursor: rows.length > q.limit ? page[page.length - 1].p.code : null };
}

/** Free units per variant across sellable locations (on hand − reserved − display). */
export async function freeBySku(db: Executor, variantIds: string[]) {
  const m = new Map<string, number>();
  if (!variantIds.length) return m;
  const rows = await db
    .select({ v: stock.variantId, free: sql<number>`sum(${stock.onHand} - ${stock.reserved} - ${stock.display})::int` })
    .from(stock)
    .innerJoin(locations, eq(locations.id, stock.locationId))
    .where(and(inArray(stock.variantId, variantIds), eq(locations.sellable, true), eq(locations.active, true)))
    .groupBy(stock.variantId);
  for (const r of rows) m.set(r.v, Math.max(0, Number(r.free)));
  return m;
}

export async function stockForSkus(db: Executor, skus: string[]) {
  const vs = await db.select({ v: productVariants, kind: products.kind, lead: products.leadDays }).from(productVariants).innerJoin(products, eq(products.id, productVariants.productId)).where(inArray(productVariants.sku, skus));
  const avail = await freeBySku(db, vs.map((x) => x.v.id));
  return skus.map((sku) => {
    const x = vs.find((y) => y.v.sku === sku);
    if (!x) return { sku, found: false };
    const a = avail.get(x.v.id) ?? 0;
    return { sku, found: true, available: a, made_to_order: x.kind !== "stock", lead_days: x.lead, ships_in_days: a > 0 ? 2 : x.kind !== "stock" ? x.lead : null };
  });
}

export const CustomerBody = z.object({
  name: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(10).max(16),
  email: z.string().trim().email().max(120).optional(),
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(60).optional(),
  pincode: z.string().regex(/^\d{6}$/).optional(),
  state_code: z.string().regex(/^\d{2}$/).optional(),
  gstin: z.string().trim().toUpperCase().max(15).optional(),
  marketing_ok: z.boolean().optional(),
});

export async function apiUpsertCustomer(db: Executor, body: z.infer<typeof CustomerBody>) {
  return upsertCustomer(db, { name: body.name, phone: body.phone, email: body.email, address: body.address, city: body.city, pincode: body.pincode, stateCode: body.state_code, gstin: body.gstin, source: "website", marketingOk: body.marketing_ok });
}

export const OrderBody = z.object({
  external_ref: z.string().trim().min(3).max(64),
  customer: CustomerBody.optional(),
  customer_id: z.string().uuid().optional(),
  lines: z.array(z.object({ sku: z.string().trim().min(3).max(32), qty: z.number().int().min(1).max(20) })).min(1).max(30),
  delivery: z.object({ address: z.string().max(300).optional(), pincode: z.string().regex(/^\d{6}$/).optional(), preferred_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).optional(),
  payment: z.object({ mode: z.enum(["upi", "card", "bank"]), amount: z.number().int().min(1), reference: z.string().min(4).max(80) }).optional(),
  notes: z.string().max(500).optional(),
});

/** Creates a website order: reserves stock (409 out_of_stock with what is left), custom lines for made-to-order items, optional gateway payment. */
export async function apiCreateOrder(db: Executor, body: z.infer<typeof OrderBody>) {
  const [dup] = await db.select({ id: orders.id }).from(orders).where(and(eq(orders.source, "website"), eq(orders.externalRef, body.external_ref)));
  if (dup) return { status: 200, body: await orderView(db, dup.id) };
  let customerId = body.customer_id;
  if (!customerId) {
    if (!body.customer) throw new ApiError(422, "invalid_request", "Send customer or customer_id.");
    customerId = (await apiUpsertCustomer(db, body.customer)).id;
  }
  const [b] = await db.select({ id: branches.id, kind: branches.kind }).from(branches).where(eq(branches.active, true)).orderBy(asc(branches.createdAt)).limit(1);
  const skus = body.lines.map((l) => l.sku);
  const vs = await db.select({ v: productVariants, p: products }).from(productVariants).innerJoin(products, eq(products.id, productVariants.productId)).where(inArray(productVariants.sku, skus));
  const lines: DocLineInput[] = [];
  const short: { sku: string; requested: number; available: number }[] = [];
  let maxLead = 3;
  for (const l of body.lines) {
    const x = vs.find((y) => y.v.sku === l.sku);
    if (!x || !x.p.published || !x.p.active || !x.v.active) throw new ApiError(422, "unknown_sku", `Unknown or unpublished SKU ${l.sku}.`);
    if (x.p.kind === "made_to_order") {
      lines.push({ kind: "custom", variantId: x.v.id, productId: x.p.id, qty: l.qty, unitPrice: x.v.price, specs: x.v.dims ? { l: x.v.dims.l, w: x.v.dims.w, h: x.v.dims.h, unit: "in" } : {} });
      maxLead = Math.max(maxLead, x.p.leadDays);
      continue;
    }
    const loc = await pickLocation(db, { variantId: x.v.id, qty: l.qty, branchId: b.id });
    if (loc) lines.push({ kind: "stock", variantId: x.v.id, qty: l.qty, unitPrice: x.v.price, locationId: loc });
    else if (x.p.kind === "both") {
      lines.push({ kind: "custom", variantId: x.v.id, productId: x.p.id, qty: l.qty, unitPrice: x.v.price, specs: x.v.dims ? { l: x.v.dims.l, w: x.v.dims.w, h: x.v.dims.h, unit: "in" } : {} });
      maxLead = Math.max(maxLead, x.p.leadDays);
    } else short.push({ sku: l.sku, requested: l.qty, available: (await freeBySku(db, [x.v.id])).get(x.v.id) ?? 0 });
  }
  if (short.length) throw new ApiError(409, "out_of_stock", "Some items are out of stock.", { items: short });
  const promised = body.delivery?.preferred_date && body.delivery.preferred_date > addDays(todayIST(), maxLead) ? body.delivery.preferred_date : addDays(todayIST(), maxLead + 2);
  let order;
  try {
    order = await createOrder(db, { branchId: b.id, customerId, source: "website", externalRef: body.external_ref, priceMode: "inclusive", promisedDate: promised, deliveryAddress: body.delivery?.address, deliveryPincode: body.delivery?.pincode, notes: body.notes ?? "Website order", lines }, API_ACTOR, { unlimited: true });
  } catch (e) {
    if (isUniqueViolation(e, "orders_external_uq")) {
      const [again] = await db.select({ id: orders.id }).from(orders).where(and(eq(orders.source, "website"), eq(orders.externalRef, body.external_ref)));
      if (again) return { status: 200, body: await orderView(db, again.id) };
    }
    throw e;
  }
  if (body.payment) {
    await receivePayment(db, { orderId: order.id, amount: Math.min(body.payment.amount, order.total), mode: body.payment.mode, reference: body.payment.reference, note: "Website payment", idemKey: `api:${order.id}:${body.payment.reference}`.slice(0, 100) }, API_ACTOR);
  }
  await emitWebhook(db, "order.created", { order_id: order.id, number: order.number, external_ref: body.external_ref });
  return { status: 201, body: await orderView(db, order.id) };
}

export async function orderView(db: Executor, id: string) {
  const [o] = await db.select().from(orders).where(eq(orders.id, id));
  if (!o) throw new ApiError(404, "not_found", "Order not found.");
  const [lines, inv, trips] = await Promise.all([
    db.select({ l: orderLines, sku: productVariants.sku }).from(orderLines).leftJoin(productVariants, eq(productVariants.id, orderLines.variantId)).where(eq(orderLines.orderId, id)).orderBy(asc(orderLines.sort)),
    db.select({ number: invoices.number, date: invoices.invoiceDate, total: invoices.total }).from(invoices).where(and(eq(invoices.orderId, id), eq(invoices.status, "issued"))),
    db.select({ number: deliveries.number, kind: deliveries.kind, date: deliveries.scheduledDate, slot: deliveries.slot, status: deliveries.status, delivered_at: deliveries.deliveredAt }).from(deliveries).where(eq(deliveries.orderId, id)),
  ]);
  return {
    id: o.id,
    number: o.number,
    external_ref: o.externalRef,
    status: o.status,
    order_date: o.orderDate,
    promised_date: o.promisedDate,
    currency: "INR",
    totals: { subtotal: o.subtotal, discount: o.discount, taxable: o.taxable, gst: o.taxTotal, total: o.total, paid: o.paid, balance: o.total - o.paid },
    lines: lines.map(({ l, sku }) => ({ sku, description: l.description, kind: l.kind, qty: l.qty, unit_price: l.unitPrice, hsn: l.hsn, gst_rate: l.taxRateBp / 100, taxable: l.taxable, gst: l.tax, amount: l.amount, delivered: l.delivered })),
    invoice: inv[0] ?? null,
    deliveries: trips,
  };
}

export async function apiPayment(db: Executor, orderId: string, body: { mode: "upi" | "card" | "bank"; amount: number; reference: string }) {
  const [o] = await db.select({ id: orders.id, source: orders.source }).from(orders).where(eq(orders.id, orderId));
  if (!o) throw new ApiError(404, "not_found", "Order not found.");
  const r = await receivePayment(db, { orderId, amount: body.amount, mode: body.mode, reference: body.reference, note: "Website payment", idemKey: `api:${orderId}:${body.reference}`.slice(0, 100) }, API_ACTOR);
  const [p] = await db.select().from(payments).where(eq(payments.id, r.payment.id));
  return { receipt: p.number, amount: p.amount, duplicate: r.duplicate, order: await orderView(db, orderId) };
}

export async function apiCancel(db: Executor, orderId: string, reason: string) {
  const [o] = await db.select({ id: orders.id }).from(orders).where(eq(orders.id, orderId));
  if (!o) throw new ApiError(404, "not_found", "Order not found.");
  await cancelOrder(db, { orderId, reason: reason || "Cancelled on website" }, API_ACTOR);
  await emitWebhook(db, "order.status_changed", { order_id: orderId, status: "cancelled" });
  return orderView(db, orderId);
}

export const LeadBody = z.object({ name: z.string().trim().min(2).max(80), phone: z.string().min(10).max(16), source: z.enum(["website", "instagram", "whatsapp", "other"]).default("website"), interest: z.string().max(200).optional(), budget: z.number().int().min(0).optional(), needed_by: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), external_ref: z.string().max(64).optional() });

/**
 * Website / Instagram enquiry. A number can have only one open lead, so a repeat enquiry (a second
 * product, a custom-size request, an abandoned checkout) is added to that lead as a note and flagged
 * for follow-up today, instead of being rejected.
 */
export async function apiLead(db: Executor, body: z.infer<typeof LeadBody>): Promise<{ id: string; stage: string; existing: boolean }> {
  const phone = normalizePhone(body.phone);
  if (phone) {
    const [open] = await db.select({ id: leads.id, stage: leads.stage }).from(leads).where(and(eq(leads.phone, phone), inArray(leads.stage, ["new", "contacted", "visited", "quoted", "negotiation"]))).limit(1);
    if (open) {
      const note = `Again via ${body.source}${body.interest ? `: ${body.interest}` : ""}${body.budget ? ` (budget ₹${Math.round(body.budget / 100).toLocaleString("en-IN")})` : ""}`;
      await addLeadActivity(db, { leadId: open.id, kind: "note", note, nextFollowUpAt: new Date() }, API_ACTOR);
      return { id: open.id, stage: open.stage, existing: true };
    }
  }
  const [b] = await db.select({ id: branches.id }).from(branches).where(eq(branches.active, true)).orderBy(asc(branches.createdAt)).limit(1);
  const l = await createLead(db, { branchId: b.id, name: body.name, phone: body.phone, source: body.source, interest: body.interest, budget: body.budget, neededBy: body.needed_by ?? null, externalRef: body.external_ref ?? null, ownerId: null }, API_ACTOR);
  return { id: l.id, stage: l.stage, existing: false };
}

/**
 * Signed webhook to the website (Settings → Website API). The URL is read now (inside the caller's
 * transaction or request); the HTTP call runs after the response via next/server `after()`, so a
 * serverless function is not frozen mid-send. Outside a request (tests, scripts) it is sent inline.
 * One retry; never throws.
 */
export async function emitWebhook(db: Executor, event: string, data: Record<string, unknown>) {
  try {
    const { webhookUrl } = await getSetting(db, "api");
    if (!webhookUrl) return;
    const body = JSON.stringify({ event, data, sent_at: new Date().toISOString() });
    const send = async () => {
      for (let i = 0; i < 2; i++) {
        const r = await fetch(webhookUrl, { method: "POST", headers: { "content-type": "application/json", "x-signature": signWebhook(body), "x-event": event }, body, signal: AbortSignal.timeout(5000) }).catch(() => null);
        if (r?.ok) return;
      }
      console.error("webhook not delivered", event);
    };
    try {
      after(send);
    } catch {
      await send();
    }
  } catch {
    console.error("webhook failed", event);
  }
}
