import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { rowsOf, type Executor } from "@/db";
import {
  branches, categories, customers, leadActivities, leads, locations, orderLines, orders, productVariants, products, quoteLines, quotes, stock,
  type LineKind, type LineSpecs,
} from "@/db/schema";
import { floorPrice, ruleFor } from "@/lib/costing";
import { UserError } from "@/lib/errors";
import { computeLines, type PriceMode } from "@/lib/gst";
import { revisionLabel } from "@/lib/numbering";
import { getSettings } from "@/lib/settings";
import { addDays, todayIST } from "@/lib/time";
import { type Actor, branchLite, nextDocNumber } from "./common";
import { releaseStock, reserveStock } from "./stock";
import { createJobCard, planFor, refreshOrderStatus } from "./workshop";

export type DocLineInput = {
  kind: LineKind;
  variantId?: string | null;
  productId?: string | null;
  description?: string;
  specs?: LineSpecs;
  qty: number;
  unitPrice: number;
  discount?: number;
  locationId?: string | null;
  fromDisplay?: boolean;
  hsn?: string;
  rateBp?: number;
};

export type ResolvedLine = Required<Pick<DocLineInput, "kind" | "qty" | "unitPrice">> & {
  variantId: string | null;
  productId: string | null;
  description: string;
  specs: LineSpecs;
  discount: number;
  hsn: string;
  rateBp: number;
  estCost: number;
  categorySlug: string;
  locationId: string | null;
  fromDisplay: boolean;
};

const SERVICE_SAC = "9987";

/** Fills product data (name, HSN, GST rate, cost estimate) into document lines and validates them. */
export async function resolveLines(db: Executor, input: DocLineInput[]): Promise<ResolvedLine[]> {
  if (!input.length) throw new UserError("Add at least one item.");
  if (input.length > 60) throw new UserError("Too many lines (max 60).");
  const variantIds = input.map((l) => l.variantId).filter((x): x is string => Boolean(x));
  const productIds = input.map((l) => l.productId).filter((x): x is string => Boolean(x));
  const vrows = variantIds.length ? await db.select().from(productVariants).where(inArray(productVariants.id, variantIds)) : [];
  const allProductIds = [...new Set([...productIds, ...vrows.map((v) => v.productId)])];
  const prows = allProductIds.length
    ? await db.select({ p: products, slug: categories.slug }).from(products).innerJoin(categories, eq(categories.id, products.categoryId)).where(inArray(products.id, allProductIds))
    : [];
  const out: ResolvedLine[] = [];
  for (const l of input) {
    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > 999) throw new UserError("Quantity must be a whole number from 1 to 999.");
    if (!Number.isInteger(l.unitPrice) || l.unitPrice < 0 || l.unitPrice > 1_000_000_000) throw new UserError("Enter a valid price.");
    const discount = l.discount ?? 0;
    if (!Number.isInteger(discount) || discount < 0 || discount > l.qty * l.unitPrice) throw new UserError("Discount cannot be more than the line value.");
    const v = l.variantId ? vrows.find((x) => x.id === l.variantId) : undefined;
    if (l.variantId && !v) throw new UserError("Unknown product variant.");
    const pr = prows.find((x) => x.p.id === (v?.productId ?? l.productId));
    if ((l.kind === "stock" || l.kind === "custom") && !pr && !l.description) throw new UserError("Choose a product or describe the item.");
    if (l.kind === "stock" && !v) throw new UserError("Stock lines need a product variant.");
    if (l.kind === "custom" && !pr) throw new UserError("Custom pieces need a base product (it gives the BOM and HSN). Use the 'Custom piece' product if nothing matches.");
    let estCost = 0;
    if (l.kind === "stock" && v) estCost = v.avgCost;
    if (l.kind === "custom" && pr) estCost = Math.round((await planFor(db, { productId: pr.p.id, variantId: v?.id, qty: 1, specs: l.specs })).cost.total);
    const desc = l.description?.trim() || (pr ? `${pr.p.name}${v ? ` (${v.name})` : ""}` : "Service");
    out.push({
      kind: l.kind,
      qty: l.qty,
      unitPrice: l.unitPrice,
      discount,
      variantId: v?.id ?? null,
      productId: pr?.p.id ?? null,
      description: desc.slice(0, 240),
      specs: l.specs ?? {},
      hsn: l.hsn ?? (l.kind === "service" ? SERVICE_SAC : pr?.p.hsn ?? "9403"),
      rateBp: l.rateBp ?? (l.kind === "service" ? 1800 : pr?.p.taxRateBp ?? 1800),
      estCost,
      categorySlug: pr?.slug ?? "",
      locationId: l.locationId ?? null,
      fromDisplay: Boolean(l.fromDisplay),
    });
  }
  return out;
}

/**
 * Discount and floor-price control: sales staff may give up to `maxDiscountPctSales` per line and
 * never sell below the floor (cost + floor margin, GST-inclusive). The owner may override.
 */
export async function checkPricing(db: Executor, lines: ResolvedLine[], mode: PriceMode, unlimited: boolean) {
  if (unlimited) return;
  const { sales, pricing } = await getSettings(db, ["sales", "pricing"]);
  for (const l of lines) {
    const gross = l.qty * l.unitPrice;
    if (gross > 0 && (l.discount / gross) * 100 > sales.maxDiscountPctSales + 1e-9)
      throw new UserError(`Discount on "${l.description}" is over ${sales.maxDiscountPctSales}%. Ask the owner to approve it.`);
    if (l.kind !== "service" && l.estCost > 0) {
      const netUnit = (gross - l.discount) / l.qty;
      const unitIncl = mode === "inclusive" ? netUnit : netUnit * (1 + l.rateBp / 10000);
      const floor = floorPrice(l.estCost, ruleFor(pricing.marginRules, l.categorySlug).floorPct, l.rateBp);
      if (unitIncl < floor) throw new UserError(`"${l.description}" is below the floor price (₹${Math.ceil(floor / 100).toLocaleString("en-IN")} per piece). Ask the owner to approve it.`);
    }
  }
}

export function totalsFor(lines: ResolvedLine[], mode: PriceMode, intra: boolean, composition = false) {
  return computeLines(
    lines.map((l) => ({ qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, rateBp: l.rateBp, hsn: l.hsn })),
    { mode, intra, composition },
  );
}

async function intraFor(db: Executor, branchId: string, placeOfSupply: string) {
  const [b] = await db.select({ stateCode: branches.stateCode }).from(branches).where(eq(branches.id, branchId));
  return (b?.stateCode ?? "09") === placeOfSupply;
}

/* ───────────── Quotations ───────────── */

export type QuoteInput = {
  branchId: string;
  customerId: string;
  leadId?: string | null;
  salespersonId?: string | null;
  priceMode: PriceMode;
  validUntil?: string;
  terms?: string;
  notes?: string;
  lines: DocLineInput[];
};

export async function createQuote(db: Executor, input: QuoteInput, actor: Actor, opts: { unlimited: boolean; reviseOf?: string }) {
  const { sales, billing } = await getSettings(db, ["sales", "billing"]);
  const lines = await resolveLines(db, input.lines);
  await checkPricing(db, lines, input.priceMode, opts.unlimited);
  const [cust] = await db.select().from(customers).where(eq(customers.id, input.customerId));
  if (!cust) throw new UserError("Choose a customer.");
  const intra = await intraFor(db, input.branchId, cust.stateCode);
  const { lines: priced, totals } = totalsFor(lines, input.priceMode, intra, billing.gstScheme === "composition");
  const validUntil = input.validUntil ?? addDays(todayIST(), sales.quoteValidityDays);
  if (validUntil < todayIST()) throw new UserError("Validity date is in the past.");
  return db.transaction(async (tx) => {
    let number: string;
    let revision = 1;
    let rootId: string | null = null;
    if (opts.reviseOf) {
      const [prev] = await tx.select().from(quotes).where(eq(quotes.id, opts.reviseOf)).for("update");
      if (!prev) throw new UserError("Quotation not found.");
      if (prev.status === "converted") throw new UserError("This quotation is already an order.");
      if (prev.status === "superseded") throw new UserError("A newer revision exists. Revise the latest one.");
      rootId = prev.rootId ?? prev.id;
      const [root] = await tx.select({ number: quotes.number }).from(quotes).where(eq(quotes.id, rootId));
      revision = prev.revision + 1;
      number = revisionLabel(root.number, revision);
      await tx.update(quotes).set({ status: "superseded" }).where(eq(quotes.id, prev.id));
    } else {
      number = await nextDocNumber(tx, "quote", await branchLite(tx, input.branchId));
    }
    const [q] = await tx
      .insert(quotes)
      .values({
        number,
        revision,
        rootId,
        branchId: input.branchId,
        customerId: cust.id,
        leadId: input.leadId ?? null,
        salespersonId: input.salespersonId ?? actor.userId,
        priceMode: input.priceMode,
        validUntil,
        subtotal: totals.subtotal,
        discount: totals.discount,
        taxable: totals.taxable,
        taxTotal: totals.tax,
        total: totals.total,
        terms: input.terms ?? sales.quoteTerms,
        notes: input.notes ?? "",
      })
      .returning();
    await tx.insert(quoteLines).values(
      lines.map((l, i) => ({
        quoteId: q.id,
        sort: i,
        kind: l.kind,
        productId: l.productId,
        variantId: l.variantId,
        description: l.description,
        specs: l.specs,
        qty: l.qty,
        unitPrice: l.unitPrice,
        discount: priced[i].discount,
        hsn: l.hsn,
        taxRateBp: l.rateBp,
        taxable: priced[i].taxable,
        tax: priced[i].tax,
        amount: priced[i].amount,
        estCost: l.estCost,
      })),
    );
    if (input.leadId) {
      await tx.update(leads).set({ stage: "quoted", customerId: cust.id, lastContactAt: new Date() }).where(and(eq(leads.id, input.leadId), ne(leads.stage, "won")));
      await tx.insert(leadActivities).values({ leadId: input.leadId, kind: "quote", note: `Quotation ${number} for ₹${Math.round(totals.total / 100).toLocaleString("en-IN")}`, by: actor.userId });
    }
    return q;
  });
}

export async function setQuoteStatus(db: Executor, input: { quoteId: string; status: "sent" | "accepted" | "rejected" }, actor: Actor) {
  const [q] = await db.select().from(quotes).where(eq(quotes.id, input.quoteId));
  if (!q) throw new UserError("Quotation not found.");
  if (q.status === "converted" || q.status === "superseded") throw new UserError(`This quotation is ${q.status}.`);
  await db.update(quotes).set({ status: input.status, ...(input.status === "sent" ? { sentAt: new Date() } : {}) }).where(eq(quotes.id, q.id));
  if (input.status === "rejected" && q.leadId) {
    await db.insert(leadActivities).values({ leadId: q.leadId, kind: "status", note: `Quotation ${q.number} rejected`, by: actor.userId });
  }
}

/** Quotations past their validity date are shown (and stored) as expired. */
export async function expireQuotes(db: Executor) {
  await db.update(quotes).set({ status: "expired" }).where(and(inArray(quotes.status, ["draft", "sent"]), sql`${quotes.validUntil} < ${todayIST()}`));
}

/** Picks a sellable location in the branch (showroom first, then godown, then any) with enough free stock. */
export async function pickLocation(db: Executor, input: { variantId: string; qty: number; branchId: string }): Promise<string | null> {
  const rows = await db
    .select({ id: locations.id, branchId: locations.branchId, kind: locations.kind, free: sql<number>`(${stock.onHand} - ${stock.reserved} - ${stock.display})::int` })
    .from(stock)
    .innerJoin(locations, eq(locations.id, stock.locationId))
    .where(and(eq(stock.variantId, input.variantId), eq(locations.sellable, true), eq(locations.active, true)));
  const ok = rows.filter((r) => Number(r.free) >= input.qty);
  ok.sort((a, b) => Number(b.branchId === input.branchId) - Number(a.branchId === input.branchId) || (a.kind === "godown" ? 0 : 1) - (b.kind === "godown" ? 0 : 1));
  return ok[0]?.id ?? null;
}

/* ───────────── Orders ───────────── */

export type OrderInput = {
  branchId: string;
  customerId: string;
  quoteId?: string | null;
  salespersonId?: string | null;
  source?: "showroom" | "phone" | "website" | "instagram" | "api";
  externalRef?: string | null;
  priceMode: PriceMode;
  promisedDate?: string | null;
  deliveryAddress?: string;
  deliveryPincode?: string;
  placeOfSupply?: string;
  notes?: string;
  lines: DocLineInput[];
};

/**
 * Creates an order: prices and GST, reserves every stock line (atomic, last unit safe), opens a
 * job card per custom line. All in one transaction, so a failed reservation leaves nothing behind.
 */
export async function createOrder(db: Executor, input: OrderInput, actor: Actor, opts: { unlimited: boolean }) {
  const { billing } = await getSettings(db, ["billing"]);
  const lines = await resolveLines(db, input.lines);
  await checkPricing(db, lines, input.priceMode, opts.unlimited);
  const [cust] = await db.select().from(customers).where(eq(customers.id, input.customerId));
  if (!cust) throw new UserError("Choose a customer.");
  const pos = input.placeOfSupply ?? cust.stateCode;
  const intra = await intraFor(db, input.branchId, pos);
  const { lines: priced, totals } = totalsFor(lines, input.priceMode, intra, billing.gstScheme === "composition");
  if (input.promisedDate && input.promisedDate < todayIST()) throw new UserError("Promised date is in the past.");
  for (const l of lines) {
    if (l.kind === "stock" && !l.locationId) {
      l.locationId = await pickLocation(db, { variantId: l.variantId!, qty: l.qty, branchId: input.branchId });
      if (!l.locationId) throw new UserError(`"${l.description}" is out of stock. Sell it as made-to-order or transfer stock first.`);
    }
  }
  return db.transaction(async (tx) => {
    const b = await branchLite(tx, input.branchId);
    const number = await nextDocNumber(tx, "order", b);
    const [o] = await tx
      .insert(orders)
      .values({
        number,
        branchId: input.branchId,
        customerId: cust.id,
        quoteId: input.quoteId ?? null,
        salespersonId: input.salespersonId ?? actor.userId,
        source: input.source ?? "showroom",
        externalRef: input.externalRef ?? null,
        orderDate: todayIST(),
        promisedDate: input.promisedDate ?? null,
        priceMode: input.priceMode,
        subtotal: totals.subtotal,
        discount: totals.discount,
        taxable: totals.taxable,
        taxTotal: totals.tax,
        total: totals.total,
        placeOfSupply: pos,
        deliveryAddress: input.deliveryAddress ?? cust.address,
        deliveryPincode: input.deliveryPincode ?? cust.pincode,
        notes: input.notes ?? "",
        createdBy: actor.userId,
      })
      .returning();
    // Reserve in variant/location order so parallel orders lock rows in the same order (no deadlocks).
    const order = lines.map((l, i) => ({ l, i })).sort((a, b) => `${a.l.locationId}${a.l.variantId}`.localeCompare(`${b.l.locationId}${b.l.variantId}`));
    for (const { l } of order) if (l.kind === "stock") await reserveStock(tx, { locationId: l.locationId!, variantId: l.variantId!, qty: l.qty, fromDisplay: l.fromDisplay });
    const inserted = await tx
      .insert(orderLines)
      .values(
        lines.map((l, i) => ({
          orderId: o.id,
          sort: i,
          kind: l.kind,
          productId: l.productId,
          variantId: l.variantId,
          description: l.description,
          specs: l.specs,
          qty: l.qty,
          unitPrice: l.unitPrice,
          discount: priced[i].discount,
          hsn: l.hsn,
          taxRateBp: l.rateBp,
          taxable: priced[i].taxable,
          tax: priced[i].tax,
          amount: priced[i].amount,
          locationId: l.kind === "stock" ? l.locationId : null,
          fromDisplay: l.fromDisplay,
          reserved: l.kind === "stock" ? l.qty : 0,
          unitCost: l.estCost,
        })),
      )
      .returning();
    const workshopBranch = await workshopBranchId(tx, input.branchId);
    for (const ol of inserted) {
      if (ol.kind !== "custom") continue;
      await createJobCard(tx, { branchId: workshopBranch, orderId: o.id, orderLineId: ol.id, productId: ol.productId, variantId: ol.variantId, title: `${ol.description} × ${ol.qty}`, specs: ol.specs, qty: ol.qty, promisedDate: input.promisedDate ?? null }, actor);
    }
    if (input.quoteId) await tx.update(quotes).set({ status: "converted", orderId: o.id }).where(eq(quotes.id, input.quoteId));
    await refreshOrderStatus(tx, o.id);
    return o;
  });
}

/** The branch whose workshop builds custom pieces (a workshop/both branch, else the selling branch). */
async function workshopBranchId(db: Executor, fallback: string) {
  const rows = await db.select({ id: branches.id, kind: branches.kind }).from(branches).where(eq(branches.active, true)).orderBy(asc(branches.createdAt));
  return rows.find((r) => r.kind === "workshop")?.id ?? rows.find((r) => r.kind === "both")?.id ?? fallback;
}

/** Converts an accepted/sent quotation into an order without retyping. */
export async function convertQuote(db: Executor, input: { quoteId: string; promisedDate?: string | null; deliveryAddress?: string }, actor: Actor) {
  const [q] = await db.select().from(quotes).where(eq(quotes.id, input.quoteId));
  if (!q) throw new UserError("Quotation not found.");
  if (q.status === "converted") throw new UserError("This quotation is already an order.");
  if (q.status === "superseded" || q.status === "rejected") throw new UserError(`This quotation is ${q.status}.`);
  if (q.validUntil < todayIST()) throw new UserError("This quotation has expired. Create a revision with current prices.");
  const ql = await db.select().from(quoteLines).where(eq(quoteLines.quoteId, q.id)).orderBy(asc(quoteLines.sort));
  // The quote was already approved at these prices, so pricing limits are not re-checked here.
  return createOrder(
    db,
    {
      branchId: q.branchId,
      customerId: q.customerId,
      quoteId: q.id,
      salespersonId: q.salespersonId,
      priceMode: q.priceMode,
      promisedDate: input.promisedDate ?? null,
      deliveryAddress: input.deliveryAddress,
      lines: ql.map((l) => ({ kind: l.kind, variantId: l.variantId, productId: l.productId, description: l.description, specs: l.specs, qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, hsn: l.hsn, rateBp: l.taxRateBp })),
    },
    actor,
    { unlimited: true },
  ).then(async (o) => {
    if (q.leadId) {
      await db.update(leads).set({ stage: "won", lastContactAt: new Date() }).where(eq(leads.id, q.leadId));
      await db.insert(leadActivities).values({ leadId: q.leadId, kind: "status", note: `Won: order ${o.number}`, by: actor.userId });
    }
    return o;
  });
}

/** Cancel an order before anything is delivered: releases stock, cancels open job cards. Refunds are separate. */
export async function cancelOrder(db: Executor, input: { orderId: string; reason: string }, actor: Actor) {
  if (input.reason.trim().length < 3) throw new UserError("Give a reason.");
  void actor; // audit is written by the caller
  return db.transaction(async (tx) => {
    const [o] = await tx.select().from(orders).where(eq(orders.id, input.orderId)).for("update");
    if (!o) throw new UserError("Order not found.");
    if (o.status === "cancelled") throw new UserError("Already cancelled.");
    const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, o.id));
    if (lines.some((l) => l.delivered > 0)) throw new UserError("Items were already delivered. Use a return instead.");
    const issued = await tx.execute(sql`SELECT number FROM invoices WHERE order_id = ${o.id} AND status = 'issued' LIMIT 1`);
    const [inv] = rowsOf<{ number: string }>(issued);
    if (inv) throw new UserError(`Invoice ${inv.number} is issued for this order. Cancel the invoice first (accounts/owner), then the order.`);
    for (const l of lines) {
      if (l.kind === "stock" && l.reserved > 0 && l.locationId && l.variantId) {
        await releaseStock(tx, { locationId: l.locationId, variantId: l.variantId, qty: l.reserved, toDisplay: l.fromDisplay });
        await tx.update(orderLines).set({ reserved: 0 }).where(eq(orderLines.id, l.id));
      }
    }
    await tx.execute(sql`UPDATE job_cards SET status = 'cancelled' WHERE order_id = ${o.id} AND status NOT IN ('done','cancelled')`);
    await tx.execute(sql`UPDATE deliveries SET status = 'cancelled' WHERE order_id = ${o.id} AND status IN ('scheduled','dispatched')`);
    await tx.update(orders).set({ status: "cancelled", cancelledReason: input.reason.trim().slice(0, 200) }).where(eq(orders.id, o.id));
    return { ...o, refundDue: o.paid };
  });
}

export async function latestQuotes(db: Executor, limit = 50) {
  return db.select().from(quotes).orderBy(desc(quotes.createdAt)).limit(limit);
}
