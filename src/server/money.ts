import { and, eq, sql } from "drizzle-orm";
import type { Executor } from "@/db";
import { branches, customers, exchanges, financeCases, invoices, orderLines, orders, payments, type PayMode } from "@/db/schema";
import { UserError } from "@/lib/errors";
import { computeLines, ewayRequired, ewayValidityDays, hsnSummary, roundOff } from "@/lib/gst";
import { getSettings } from "@/lib/settings";
import { addDays, todayIST } from "@/lib/time";
import { type Actor, branchLite, isUniqueViolation, nextDocNumber } from "./common";

export type PaymentInput = {
  orderId: string;
  amount: number;
  mode: PayMode;
  reference?: string;
  note?: string;
  idemKey: string;
  deliveryId?: string | null;
  kind?: "advance" | "balance";
};

/**
 * Records a customer payment against an order. The order row is locked, so parallel payments can
 * never take `paid` above the total (no double payment), and the idempotency key is unique, so a
 * double click or a retried request records once and returns the first receipt.
 */
export async function receivePayment(db: Executor, input: PaymentInput, actor: Actor) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new UserError("Enter an amount above zero.");
  if (!/^[A-Za-z0-9:_-]{8,100}$/.test(input.idemKey)) throw new UserError("Invalid payment form. Reload the page and try again.");
  const existing = await db.select().from(payments).where(eq(payments.idemKey, input.idemKey)).limit(1);
  if (existing[0]) return { payment: existing[0], duplicate: true };
  try {
    return await db.transaction(async (tx) => {
      const [o] = await tx.select().from(orders).where(eq(orders.id, input.orderId)).for("update");
      if (!o) throw new UserError("Order not found.");
      if (o.status === "cancelled") throw new UserError("This order is cancelled.");
      const due = o.total - o.paid;
      if (due <= 0) throw new UserError("This order is already fully paid.");
      if (input.amount > due) throw new UserError(`Amount is more than the balance due (₹${(due / 100).toLocaleString("en-IN")}).`);
      const number = await nextDocNumber(tx, "receipt", await branchLite(tx, o.branchId));
      const [p] = await tx
        .insert(payments)
        .values({
          number,
          branchId: o.branchId,
          orderId: o.id,
          customerId: o.customerId,
          kind: input.kind ?? (o.paid === 0 && input.amount < o.total ? "advance" : "balance"),
          mode: input.mode,
          amount: input.amount,
          reference: (input.reference ?? "").slice(0, 80),
          note: (input.note ?? "").slice(0, 200),
          idemKey: input.idemKey,
          deliveryId: input.deliveryId ?? null,
          by: actor.userId,
        })
        .returning();
      await tx.update(orders).set({ paid: o.paid + input.amount }).where(eq(orders.id, o.id));
      return { payment: p, duplicate: false };
    });
  } catch (e) {
    if (isUniqueViolation(e, "payments_idem_uq")) {
      const [p] = await db.select().from(payments).where(eq(payments.idemKey, input.idemKey)).limit(1);
      if (p) return { payment: p, duplicate: true };
    }
    throw e;
  }
}

/** Refund (owner/accounts): never more than what was paid. */
export async function refundPayment(db: Executor, input: { orderId: string; amount: number; mode: PayMode; reference?: string; note: string; idemKey: string }, actor: Actor) {
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new UserError("Enter an amount above zero.");
  if (input.note.trim().length < 3) throw new UserError("Give a reason for the refund.");
  if (input.mode === "finance" || input.mode === "exchange") throw new UserError("Refund by cash, UPI, card, bank or cheque.");
  try {
    return await db.transaction(async (tx) => {
      const [o] = await tx.select().from(orders).where(eq(orders.id, input.orderId)).for("update");
      if (!o) throw new UserError("Order not found.");
      if (input.amount > o.paid) throw new UserError("Refund cannot be more than the amount paid.");
      const number = await nextDocNumber(tx, "receipt", await branchLite(tx, o.branchId));
      const [p] = await tx
        .insert(payments)
        .values({ number, branchId: o.branchId, orderId: o.id, customerId: o.customerId, kind: "refund", mode: input.mode, amount: input.amount, reference: input.reference ?? "", note: input.note.trim().slice(0, 200), idemKey: input.idemKey, by: actor.userId })
        .returning();
      await tx.update(orders).set({ paid: o.paid - input.amount }).where(eq(orders.id, o.id));
      return p;
    });
  } catch (e) {
    if (isUniqueViolation(e, "payments_idem_uq")) throw new UserError("This refund was already recorded.");
    throw e;
  }
}

/* ───────────── Finance (EMI) ───────────── */

export async function createFinanceCase(db: Executor, input: { orderId: string; partner: string; financed: number; downPayment: number; tenureMonths: number; loanRef?: string; expectedOn?: string | null }, actor: Actor) {
  const { finance } = await getSettings(db, ["finance"]);
  const partner = finance.partners.find((p) => p.name === input.partner);
  if (!partner) throw new UserError("Choose a finance partner from Settings.");
  const [o] = await db.select().from(orders).where(eq(orders.id, input.orderId));
  if (!o || o.status === "cancelled") throw new UserError("Order not found or cancelled.");
  if (!(input.financed > 0) || input.financed > o.total - o.paid) throw new UserError("Financed amount must be above zero and within the balance due.");
  const open = await db.select({ id: financeCases.id }).from(financeCases).where(and(eq(financeCases.orderId, o.id), sql`${financeCases.status} in ('applied','approved')`));
  if (open.length) throw new UserError("This order already has an open finance case.");
  const [fc] = await db
    .insert(financeCases)
    .values({ orderId: o.id, partner: partner.name, financed: input.financed, downPayment: input.downPayment, tenureMonths: input.tenureMonths, subventionBp: partner.subventionBp, loanRef: input.loanRef ?? "", expectedOn: input.expectedOn ?? null, createdBy: actor.userId })
    .returning();
  return fc;
}

export async function setFinanceStatus(db: Executor, input: { caseId: string; status: "approved" | "rejected" | "disbursed"; disbursedAmount?: number; loanRef?: string }, actor: Actor) {
  const [fc] = await db.select().from(financeCases).where(eq(financeCases.id, input.caseId));
  if (!fc) throw new UserError("Finance case not found.");
  if (fc.status === "disbursed" || fc.status === "rejected") throw new UserError(`This case is already ${fc.status}.`);
  if (input.status === "disbursed") {
    // The customer's order is credited with the full financed amount; the subvention is the shop's cost.
    await receivePayment(db, { orderId: fc.orderId, amount: fc.financed, mode: "finance", reference: input.loanRef || fc.loanRef || fc.partner, note: `${fc.partner} disbursal`, idemKey: `finance:${fc.id}` }, actor);
    const net = input.disbursedAmount ?? Math.round(fc.financed * (1 - fc.subventionBp / 10000));
    await db.update(financeCases).set({ status: "disbursed", disbursedAmount: net, disbursedAt: new Date(), loanRef: input.loanRef || fc.loanRef }).where(eq(financeCases.id, fc.id));
    return;
  }
  await db.update(financeCases).set({ status: input.status, loanRef: input.loanRef || fc.loanRef }).where(eq(financeCases.id, fc.id));
}

/* ───────────── Exchange credit ───────────── */

/** Applies an approved exchange value to its order as an `exchange` payment (once). */
export async function applyExchangeCredit(db: Executor, input: { exchangeId: string }, actor: Actor) {
  const [ex] = await db.select().from(exchanges).where(eq(exchanges.id, input.exchangeId));
  if (!ex) throw new UserError("Exchange not found.");
  if (!ex.orderId) throw new UserError("Link the exchange to the new order first.");
  if (!["approved", "picked_up", "refurbishing", "resold", "scrapped", "donated"].includes(ex.status) || ex.approvedValue <= 0) throw new UserError("Only approved exchanges give credit.");
  const r = await receivePayment(db, { orderId: ex.orderId, amount: ex.approvedValue, mode: "exchange", reference: ex.number, note: `Exchange: ${ex.item}`.slice(0, 200), idemKey: `exchange:${ex.id}` }, actor);
  await db.update(exchanges).set({ paymentId: r.payment.id }).where(eq(exchanges.id, ex.id));
  return r;
}

/* ───────────── Invoices ───────────── */

/**
 * Issues the GST tax invoice for an order (one issued invoice per order). HSN-wise summary,
 * CGST+SGST or IGST by place of supply, round-off, and the e-way bill flag (value over threshold).
 */
export async function issueInvoice(db: Executor, input: { orderId: string; buyerGstin?: string }, actor: Actor) {
  const { billing, delivery } = await getSettings(db, ["billing", "delivery"]);
  return db.transaction(async (tx) => {
    const [o] = await tx.select().from(orders).where(eq(orders.id, input.orderId)).for("update");
    if (!o) throw new UserError("Order not found.");
    if (o.status === "cancelled") throw new UserError("This order is cancelled.");
    const [dup] = await tx.select({ id: invoices.id }).from(invoices).where(and(eq(invoices.orderId, o.id), eq(invoices.status, "issued")));
    if (dup) throw new UserError("An invoice was already issued for this order.");
    const [b] = await tx.select().from(branches).where(eq(branches.id, o.branchId));
    const [c] = await tx.select().from(customers).where(eq(customers.id, o.customerId));
    const lines = await tx.select().from(orderLines).where(eq(orderLines.orderId, o.id));
    lines.sort((a, z) => a.sort - z.sort);
    const intra = o.placeOfSupply === b.stateCode;
    const composition = billing.gstScheme === "composition";
    const { lines: priced, totals } = computeLines(
      lines.map((l) => ({ qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, rateBp: l.taxRateBp, hsn: l.hsn })),
      { mode: o.priceMode, intra, composition },
    );
    const ro = billing.roundOff ? roundOff(totals.total) : 0;
    const total = totals.total + ro;
    const number = await nextDocNumber(tx, "invoice", b);
    const gstin = (input.buyerGstin ?? c.gstin ?? "").toUpperCase();
    const [inv] = await tx
      .insert(invoices)
      .values({
        number,
        branchId: b.id,
        orderId: o.id,
        customerId: c.id,
        invoiceDate: todayIST(),
        kind: composition ? "bill_of_supply" : "tax_invoice",
        buyerName: c.name,
        buyerGstin: gstin,
        buyerAddress: [o.deliveryAddress || c.address, c.city, c.pincode].filter(Boolean).join(", "),
        placeOfSupply: o.placeOfSupply,
        intra,
        lines: priced.map((p, i) => ({ description: lines[i].description, hsn: lines[i].hsn, qty: p.qty, unitPrice: p.unitPrice, discount: p.discount, taxable: p.taxable, rateBp: composition ? 0 : p.rateBp, cgst: p.cgst, sgst: p.sgst, igst: p.igst, amount: p.amount })),
        hsnSummary: hsnSummary(priced.map((p) => ({ ...p, rateBp: composition ? 0 : p.rateBp }))),
        taxable: totals.taxable,
        cgst: totals.cgst,
        sgst: totals.sgst,
        igst: totals.igst,
        roundOff: ro,
        total,
        ewayRequired: ewayRequired(total, delivery.ewayThreshold),
        createdBy: actor.userId,
      })
      .returning();
    return inv;
  });
}

export async function cancelInvoice(db: Executor, input: { invoiceId: string; reason: string }) {
  if (input.reason.trim().length < 3) throw new UserError("Give a reason.");
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, input.invoiceId));
  if (!inv || inv.status !== "issued") throw new UserError("Invoice not found or already cancelled.");
  await db.update(invoices).set({ status: "cancelled", cancelReason: input.reason.trim().slice(0, 200) }).where(eq(invoices.id, inv.id));
}

/** E-way bill details after generating it on the government portal (ewaybillgst.gov.in). */
export async function setEway(db: Executor, input: { invoiceId: string; ewayNo: string; vehicleNo: string; distanceKm: number; ewayDate?: string }) {
  if (!/^\d{12}$/.test(input.ewayNo)) throw new UserError("E-way bill numbers have 12 digits.");
  if (!/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(input.vehicleNo.replace(/\s|-/g, "").toUpperCase())) throw new UserError("Enter a vehicle number like UP78AB1234.");
  if (!(input.distanceKm > 0 && input.distanceKm < 4000)) throw new UserError("Enter the distance in km.");
  const d = input.ewayDate ?? todayIST();
  await db
    .update(invoices)
    .set({ ewayNo: input.ewayNo, vehicleNo: input.vehicleNo.replace(/\s|-/g, "").toUpperCase(), distanceKm: Math.round(input.distanceKm), ewayDate: d, ewayValidUntil: addDays(d, ewayValidityDays(input.distanceKm)) })
    .where(eq(invoices.id, input.invoiceId));
}
