import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { nextCounter, rowsOf, type Executor } from "@/db";
import {
  categories, customers, deliveries, exchanges, leadActivities, leads, locations, orderLines, orders, products, purchaseLines, purchases, serviceTickets, supplierPayments, suppliers,
  type LeadSource, type LeadStage,
} from "@/db/schema";
import { UserError } from "@/lib/errors";
import { normalizePhone } from "@/lib/phone";
import { addMonths, istDate, todayIST } from "@/lib/time";
import { type Actor, branchLite, isUniqueViolation, nextDocNumber } from "./common";
import { addMaterial, addStock } from "./stock";

/* ───────────── Customers & leads ───────────── */

export type CustomerInput = { name: string; phone: string; email?: string; address?: string; city?: string; pincode?: string; stateCode?: string; gstin?: string; source?: LeadSource; notes?: string; marketingOk?: boolean; occasionDate?: string | null; altPhone?: string };

/** Customers are unique by mobile number; returns the existing customer when the number is known (and fills blanks). */
export async function upsertCustomer(db: Executor, input: CustomerInput): Promise<{ id: string; created: boolean }> {
  const phone = normalizePhone(input.phone);
  if (!phone) throw new UserError("Enter a valid 10-digit mobile number.");
  if (input.name.trim().length < 2) throw new UserError("Enter the customer's name.");
  if (input.pincode && !/^\d{6}$/.test(input.pincode)) throw new UserError("PIN code has 6 digits.");
  if (input.gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(input.gstin.toUpperCase())) throw new UserError("GSTIN format looks wrong (15 characters).");
  const [ex] = await db.select().from(customers).where(eq(customers.phone, phone));
  if (ex) {
    await db
      .update(customers)
      .set({
        email: ex.email || input.email || "",
        address: input.address || ex.address,
        city: input.city || ex.city,
        pincode: input.pincode || ex.pincode,
        gstin: (input.gstin || ex.gstin).toUpperCase(),
        stateCode: input.gstin ? input.gstin.slice(0, 2) : input.stateCode || ex.stateCode,
      })
      .where(eq(customers.id, ex.id));
    return { id: ex.id, created: false };
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    // Atomic counter (not count(*) + 1, which collides when two counters add customers at once).
    const n = await nextCounter(db, "customer");
    try {
      const [c] = await db
        .insert(customers)
        .values({
          code: `C${String(n).padStart(5, "0")}`,
          name: input.name.trim().slice(0, 80),
          phone,
          altPhone: normalizePhone(input.altPhone) ?? "",
          email: (input.email ?? "").trim().slice(0, 120),
          address: (input.address ?? "").trim().slice(0, 300),
          city: (input.city ?? "Kanpur").trim().slice(0, 60),
          pincode: input.pincode ?? "",
          stateCode: input.gstin ? input.gstin.slice(0, 2) : input.stateCode ?? "09",
          gstin: (input.gstin ?? "").toUpperCase(),
          source: input.source ?? "walk_in",
          notes: (input.notes ?? "").slice(0, 500),
          marketingOk: Boolean(input.marketingOk),
          occasionDate: input.occasionDate || null,
        })
        .returning({ id: customers.id });
      return { id: c.id, created: true };
    } catch (e) {
      if (isUniqueViolation(e, "customers_phone_uq")) {
        const [again] = await db.select({ id: customers.id }).from(customers).where(eq(customers.phone, phone));
        if (again) return { id: again.id, created: false };
      }
      if (!isUniqueViolation(e, "customers_code_uq")) throw e;
      // Counter behind the data (e.g. imported customers): move it past the highest code.
      await db.execute(sql`INSERT INTO counters (key, value) SELECT 'customer', coalesce(max(substring(code from 2)::int), 0) FROM customers WHERE code ~ '^C[0-9]+$'
        ON CONFLICT (key) DO UPDATE SET value = greatest(counters.value, excluded.value)`);
    }
  }
  throw new UserError("Could not save the customer. Try again.");
}

export type LeadInput = { branchId: string; name: string; phone: string; source: LeadSource; interest?: string; categoryId?: string | null; budget?: number; neededBy?: string | null; ownerId?: string | null; nextFollowUpAt?: Date | null; notes?: string; externalRef?: string | null };

export async function createLead(db: Executor, input: LeadInput, actor: Actor) {
  const phone = normalizePhone(input.phone);
  if (!phone) throw new UserError("Enter a valid 10-digit mobile number.");
  if (input.name.trim().length < 2) throw new UserError("Enter a name.");
  const open = await db.select({ id: leads.id }).from(leads).where(and(eq(leads.phone, phone), inArray(leads.stage, ["new", "contacted", "visited", "quoted", "negotiation"]))).limit(1);
  if (open[0]) throw new UserError("This number already has an open lead. Add a follow-up there instead.");
  const [cust] = await db.select({ id: customers.id }).from(customers).where(eq(customers.phone, phone));
  const [l] = await db
    .insert(leads)
    .values({
      branchId: input.branchId,
      customerId: cust?.id ?? null,
      name: input.name.trim().slice(0, 80),
      phone,
      source: input.source,
      interest: (input.interest ?? "").slice(0, 200),
      categoryId: input.categoryId ?? null,
      budget: input.budget ?? 0,
      neededBy: input.neededBy ?? null,
      ownerId: input.ownerId ?? actor.userId,
      nextFollowUpAt: input.nextFollowUpAt ?? new Date(Date.now() + 24 * 3600_000),
      notes: (input.notes ?? "").slice(0, 500),
      externalRef: input.externalRef ?? null,
    })
    .returning();
  await db.insert(leadActivities).values({ leadId: l.id, kind: "note", note: `Lead created (${input.source.replace("_", " ")})`, by: actor.userId });
  return l;
}

export async function addLeadActivity(db: Executor, input: { leadId: string; kind: "call" | "whatsapp" | "visit" | "note"; note: string; outcome?: string; nextFollowUpAt?: Date | null; stage?: LeadStage; lostReason?: string }, actor: Actor) {
  const [l] = await db.select().from(leads).where(eq(leads.id, input.leadId));
  if (!l) throw new UserError("Lead not found.");
  if (input.stage === "lost" && !(input.lostReason ?? "").trim()) throw new UserError("Choose why the lead was lost.");
  await db.insert(leadActivities).values({ leadId: l.id, kind: input.kind, note: input.note.slice(0, 500), outcome: (input.outcome ?? "").slice(0, 80), by: actor.userId });
  const nextStage = input.stage ?? (l.stage === "new" && input.kind !== "note" ? (input.kind === "visit" ? "visited" : "contacted") : l.stage);
  await db
    .update(leads)
    .set({
      stage: nextStage,
      lastContactAt: input.kind === "note" ? l.lastContactAt : new Date(),
      nextFollowUpAt: nextStage === "won" || nextStage === "lost" ? null : input.nextFollowUpAt === undefined ? l.nextFollowUpAt : input.nextFollowUpAt,
      lostReason: nextStage === "lost" ? (input.lostReason ?? "").slice(0, 80) : l.lostReason,
    })
    .where(eq(leads.id, l.id));
}

/* ───────────── Purchases ───────────── */

export type PurchaseInput = { branchId: string; supplierId: string; locationId: string; expectedDate?: string | null; note?: string; lines: { materialId?: string | null; variantId?: string | null; qty: number; unitCost: number; taxRateBp: number }[] };

export async function createPurchase(db: Executor, input: PurchaseInput, actor: Actor) {
  if (!input.lines.length) throw new UserError("Add at least one item.");
  for (const l of input.lines) {
    if (!(l.qty > 0) || !(l.unitCost >= 0)) throw new UserError("Quantities and costs must be positive.");
    if (!l.materialId === !l.variantId) throw new UserError("Each line is either a material or a product.");
    if (l.variantId && !Number.isInteger(l.qty)) throw new UserError("Products are bought in whole units.");
  }
  const subtotal = Math.round(input.lines.reduce((s, l) => s + l.qty * l.unitCost, 0));
  const tax = Math.round(input.lines.reduce((s, l) => s + (l.qty * l.unitCost * l.taxRateBp) / 10000, 0));
  return db.transaction(async (tx) => {
    const number = await nextDocNumber(tx, "purchase", await branchLite(tx, input.branchId));
    const [p] = await tx
      .insert(purchases)
      .values({ number, branchId: input.branchId, supplierId: input.supplierId, locationId: input.locationId, orderDate: todayIST(), expectedDate: input.expectedDate ?? null, subtotal, tax, total: subtotal + tax, note: input.note ?? "", createdBy: actor.userId })
      .returning();
    await tx.insert(purchaseLines).values(input.lines.map((l) => ({ purchaseId: p.id, materialId: l.materialId ?? null, variantId: l.variantId ?? null, qty: l.qty, unitCost: l.unitCost, taxRateBp: l.taxRateBp })));
    return p;
  });
}

/** Goods receipt: stock in at the purchase's location with weighted-average cost; partial receipts allowed. */
export async function receivePurchase(db: Executor, input: { purchaseId: string; supplierInvoice: string; lines: { lineId: string; qty: number }[]; at?: Date }, actor: Actor) {
  if (!input.supplierInvoice.trim()) throw new UserError("Enter the supplier's invoice number.");
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(purchases).where(eq(purchases.id, input.purchaseId)).for("update");
    if (!p) throw new UserError("Purchase not found.");
    if (p.status === "received" || p.status === "cancelled") throw new UserError(`This purchase is ${p.status}.`);
    const lines = await tx.select().from(purchaseLines).where(eq(purchaseLines.purchaseId, p.id));
    let value = 0;
    for (const r of input.lines) {
      if (!(r.qty > 0)) continue;
      const l = lines.find((x) => x.id === r.lineId);
      if (!l) throw new UserError("Unknown purchase line.");
      if (Number(l.received) + r.qty > Number(l.qty) + 1e-9) throw new UserError("Cannot receive more than ordered.");
      if (l.materialId) await addMaterial(tx, { locationId: p.locationId, materialId: l.materialId, qty: r.qty, unitCost: l.unitCost, kind: "purchase", refType: "purchase", refId: p.id, at: input.at }, actor);
      if (l.variantId) await addStock(tx, { locationId: p.locationId, variantId: l.variantId, qty: r.qty, unitCost: l.unitCost, kind: "purchase", refType: "purchase", refId: p.id, at: input.at }, actor);
      await tx.update(purchaseLines).set({ received: Number(l.received) + r.qty }).where(eq(purchaseLines.id, l.id));
      l.received = Number(l.received) + r.qty;
      value += Math.round(r.qty * l.unitCost * (1 + l.taxRateBp / 10000));
    }
    if (value === 0) throw new UserError("Enter the quantities received.");
    const all = lines.every((l) => Number(l.received) >= Number(l.qty) - 1e-9);
    await tx.update(purchases).set({ status: all ? "received" : "partly_received", supplierInvoice: input.supplierInvoice.trim().slice(0, 60), receivedValue: p.receivedValue + value }).where(eq(purchases.id, p.id));
  });
}

export async function paySupplier(db: Executor, input: { supplierId: string; amount: number; mode: string; reference?: string; note?: string }, actor: Actor) {
  if (!(input.amount > 0)) throw new UserError("Enter an amount.");
  const due = await supplierDue(db, input.supplierId);
  if (input.amount > due) throw new UserError(`More than the amount due (₹${(due / 100).toLocaleString("en-IN")}).`);
  await db.insert(supplierPayments).values({ supplierId: input.supplierId, amount: input.amount, mode: input.mode, reference: input.reference ?? "", note: input.note ?? "", by: actor.userId });
}

export async function supplierDue(db: Executor, supplierId: string) {
  const r = rowsOf<{ due: number }>(
    await db.execute(sql`SELECT (coalesce((SELECT sum(received_value) FROM purchases WHERE supplier_id = ${supplierId} AND status <> 'cancelled'),0)
      - coalesce((SELECT sum(amount) FROM supplier_payments WHERE supplier_id = ${supplierId}),0))::bigint AS due`),
  );
  return Number(r[0]?.due ?? 0);
}

export async function upsertSupplier(db: Executor, input: { id?: string; name: string; phone?: string; gstin?: string; address?: string; kind: "material" | "finished" | "both"; termsDays: number }) {
  if (input.name.trim().length < 2) throw new UserError("Enter a name.");
  const vals = { name: input.name.trim(), phone: normalizePhone(input.phone) ?? "", gstin: (input.gstin ?? "").toUpperCase(), stateCode: input.gstin ? input.gstin.slice(0, 2) : "09", address: input.address ?? "", kind: input.kind, termsDays: input.termsDays };
  if (input.id) await db.update(suppliers).set(vals).where(eq(suppliers.id, input.id));
  else await db.insert(suppliers).values(vals);
}

/* ───────────── Service & warranty ───────────── */

/** Warranty end = delivery date + the product's (or category's) warranty months. */
export async function warrantyFor(db: Executor, orderLineId: string): Promise<{ until: string | null; item: string }> {
  const [r] = await db
    .select({ desc: orderLines.description, months: products.warrantyMonths, catMonths: categories.warrantyMonths, deliveredAt: orders.deliveredAt, orderDate: orders.orderDate, orderId: orders.id })
    .from(orderLines)
    .innerJoin(orders, eq(orders.id, orderLines.orderId))
    .leftJoin(products, eq(products.id, orderLines.productId))
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .where(eq(orderLines.id, orderLineId));
  if (!r) return { until: null, item: "" };
  const [lastDelivery] = await db.select({ at: deliveries.deliveredAt }).from(deliveries).where(and(eq(deliveries.orderId, r.orderId), eq(deliveries.status, "delivered"))).orderBy(desc(deliveries.deliveredAt)).limit(1);
  const start = lastDelivery?.at ? istDate(lastDelivery.at) : r.deliveredAt ? istDate(r.deliveredAt) : null;
  if (!start) return { until: null, item: r.desc };
  return { until: addMonths(start, r.months ?? r.catMonths ?? 12), item: r.desc };
}

export async function createTicket(db: Executor, input: { branchId: string; customerId: string; orderId?: string | null; orderLineId?: string | null; item?: string; issueType: string; description: string; priority?: "low" | "normal" | "high"; photoIds?: string[] }, actor: Actor) {
  if (input.description.trim().length < 5) throw new UserError("Describe the problem.");
  let item = input.item ?? "";
  let until: string | null = null;
  if (input.orderLineId) {
    const [ol] = await db.select({ orderId: orderLines.orderId }).from(orderLines).where(eq(orderLines.id, input.orderLineId));
    if (!ol) throw new UserError("Unknown item.");
    const [o] = await db.select({ customerId: orders.customerId }).from(orders).where(eq(orders.id, ol.orderId));
    if (o.customerId !== input.customerId) throw new UserError("This item belongs to another customer.");
    const w = await warrantyFor(db, input.orderLineId);
    until = w.until;
    item = item || w.item;
    input.orderId = ol.orderId;
  }
  if (!item.trim()) throw new UserError("Which item has the problem?");
  return db.transaction(async (tx) => {
    const number = await nextDocNumber(tx, "ticket", await branchLite(tx, input.branchId));
    const [t] = await tx
      .insert(serviceTickets)
      .values({
        number,
        branchId: input.branchId,
        customerId: input.customerId,
        orderId: input.orderId ?? null,
        orderLineId: input.orderLineId ?? null,
        item: item.slice(0, 160),
        issueType: input.issueType.slice(0, 60),
        description: input.description.trim().slice(0, 1000),
        photoIds: input.photoIds ?? [],
        inWarranty: Boolean(until && until >= todayIST()),
        warrantyUntil: until,
        priority: input.priority ?? "normal",
        createdBy: actor.userId,
      })
      .returning();
    return t;
  });
}

export async function updateTicket(db: Executor, input: { ticketId: string; status: "open" | "scheduled" | "in_progress" | "resolved" | "closed" | "rejected"; assignedTo?: string | null; resolution?: string; charge?: number }) {
  const [t] = await db.select().from(serviceTickets).where(eq(serviceTickets.id, input.ticketId));
  if (!t) throw new UserError("Ticket not found.");
  if ((input.status === "resolved" || input.status === "rejected") && !(input.resolution ?? t.resolution).trim()) throw new UserError("Write what was done (or why it was rejected).");
  if ((input.charge ?? 0) > 0 && t.inWarranty) throw new UserError("This item is in warranty: no charge.");
  await db
    .update(serviceTickets)
    .set({
      status: input.status,
      assignedTo: input.assignedTo === undefined ? t.assignedTo : input.assignedTo,
      resolution: (input.resolution ?? t.resolution).slice(0, 1000),
      charge: input.charge ?? t.charge,
      resolvedAt: input.status === "resolved" || input.status === "closed" ? t.resolvedAt ?? new Date() : null,
    })
    .where(eq(serviceTickets.id, t.id));
}

/* ───────────── Exchange of old furniture ───────────── */

export async function proposeExchange(db: Executor, input: { branchId: string; customerId: string; orderId?: string | null; item: string; category: string; condition: "good" | "fair" | "poor"; ageYears: number; offered: number; notes?: string; photoIds?: string[] }, actor: Actor) {
  if (input.item.trim().length < 3) throw new UserError("Describe the old item.");
  if (!(input.offered >= 0)) throw new UserError("Enter the offered value.");
  if (input.orderId) {
    const [o] = await db.select({ customerId: orders.customerId, status: orders.status }).from(orders).where(eq(orders.id, input.orderId));
    if (!o || o.customerId !== input.customerId) throw new UserError("The order belongs to another customer.");
    if (o.status === "cancelled") throw new UserError("That order is cancelled.");
  }
  return db.transaction(async (tx) => {
    const number = await nextDocNumber(tx, "exchange", await branchLite(tx, input.branchId));
    const [ex] = await tx
      .insert(exchanges)
      .values({ number, branchId: input.branchId, customerId: input.customerId, orderId: input.orderId ?? null, item: input.item.trim().slice(0, 160), category: input.category, condition: input.condition, ageYears: input.ageYears, offered: input.offered, notes: input.notes ?? "", photoIds: input.photoIds ?? [], createdBy: actor.userId })
      .returning();
    return ex;
  });
}

export async function approveExchange(db: Executor, input: { exchangeId: string; approvedValue: number }, actor: Actor) {
  const [ex] = await db.select().from(exchanges).where(eq(exchanges.id, input.exchangeId));
  if (!ex || ex.status !== "proposed") throw new UserError("Only proposed exchanges can be approved.");
  if (!(input.approvedValue >= 0)) throw new UserError("Enter the approved value.");
  await db.update(exchanges).set({ status: "approved", approvedValue: input.approvedValue, approvedBy: actor.userId }).where(eq(exchanges.id, ex.id));
}

/** After pickup: refurbish → resell (adds nothing to stock; recovered value recorded), scrap or donate. */
export async function disposeExchange(db: Executor, input: { exchangeId: string; status: "refurbishing" | "resold" | "scrapped" | "donated" | "cancelled"; disposalValue?: number }) {
  const [ex] = await db.select().from(exchanges).where(eq(exchanges.id, input.exchangeId));
  if (!ex) throw new UserError("Exchange not found.");
  if (input.status === "cancelled" && ex.paymentId) throw new UserError("Credit was already given on the order. Refund it first.");
  if (input.status !== "cancelled" && !["picked_up", "refurbishing"].includes(ex.status)) throw new UserError("Pick the item up first.");
  await db.update(exchanges).set({ status: input.status, disposalValue: input.disposalValue ?? ex.disposalValue, disposedAt: ["resold", "scrapped", "donated"].includes(input.status) ? new Date() : null }).where(eq(exchanges.id, ex.id));
}

/* ───────────── Locations helper ───────────── */

export async function storeLocations(db: Executor, kinds: ("showroom" | "godown" | "workshop")[]) {
  return db.select().from(locations).where(and(eq(locations.active, true), inArray(locations.kind, kinds)));
}

