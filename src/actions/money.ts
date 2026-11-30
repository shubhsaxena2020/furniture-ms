"use server";

import { z } from "zod";
import { eq } from "drizzle-orm";
import { invoices, orders, PAY_MODES } from "@/db/schema";
import { act, paise } from "@/lib/act";
import { UserError, formObject, type ActionState } from "@/lib/action";
import { inScope } from "@/lib/branch";
import { applyExchangeCredit, cancelInvoice, createFinanceCase, issueInvoice, receivePayment, refundPayment, setEway, setFinanceStatus } from "@/server/money";
import type { Ctx } from "@/lib/act";

async function orderInScope(c: Ctx, orderId: string) {
  const [o] = await c.db.select({ branchId: orders.branchId }).from(orders).where(eq(orders.id, orderId));
  if (!o || !inScope(c.user, o.branchId)) throw new UserError("Order not found.");
}

const PaySchema = z.object({
  orderId: z.string().uuid(),
  amount: z.string(),
  mode: z.enum(["cash", "upi", "card", "bank", "cheque"]),
  reference: z.string().max(80).optional().default(""),
  note: z.string().max(200).optional().default(""),
  idemKey: z.string().min(8).max(100),
});

export async function receivePaymentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("payments.receive", async (c) => {
    const v = PaySchema.parse(formObject(fd));
    await orderInScope(c, v.orderId);
    if ((v.mode === "upi" || v.mode === "card" || v.mode === "bank" || v.mode === "cheque") && v.reference.trim().length < 4) throw new UserError("Enter the UTR / transaction / cheque reference.");
    const r = await receivePayment(c.db, { orderId: v.orderId, amount: paise(v.amount), mode: v.mode, reference: v.reference, note: v.note, idemKey: v.idemKey }, c.actor);
    if (!r.duplicate) await c.log("payment.receive", "order", v.orderId, { amount: r.payment.amount, mode: v.mode, receipt: r.payment.number });
    return { ok: true, message: r.duplicate ? `Already recorded as ${r.payment.number}.` : `Receipt ${r.payment.number} saved.`, data: { id: r.payment.id } };
  }, ["/orders", "/payments", "/dashboard"]);
}

export async function refundAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("payments.refund", async (c) => {
    const v = z.object({ orderId: z.string().uuid(), amount: z.string(), mode: z.enum(PAY_MODES), reference: z.string().max(80).optional().default(""), note: z.string().max(200), idemKey: z.string().min(8).max(100) }).parse(formObject(fd));
    await orderInScope(c, v.orderId);
    const p = await refundPayment(c.db, { orderId: v.orderId, amount: paise(v.amount), mode: v.mode, reference: v.reference, note: v.note, idemKey: v.idemKey }, c.actor);
    await c.log("payment.refund", "order", v.orderId, { amount: p.amount, mode: v.mode });
    return { ok: true, message: `Refund ${p.number} recorded.` };
  }, ["/orders", "/payments"]);
}

export async function financeCaseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("finance.manage", async (c) => {
    const v = z.object({ orderId: z.string().uuid(), partner: z.string().min(1), financed: z.string(), downPayment: z.string().optional().default(""), tenure: z.coerce.number().int().min(1).max(60), loanRef: z.string().max(40).optional().default(""), expectedOn: z.string().optional().default("") }).parse(formObject(fd));
    await orderInScope(c, v.orderId);
    const fc = await createFinanceCase(c.db, { orderId: v.orderId, partner: v.partner, financed: paise(v.financed, "financed amount"), downPayment: paise(v.downPayment), tenureMonths: v.tenure, loanRef: v.loanRef, expectedOn: v.expectedOn || null }, c.actor);
    await c.log("finance.create", "order", v.orderId, { partner: v.partner, financed: fc.financed });
    return { ok: true, message: "Finance case added." };
  }, ["/orders", "/payments"]);
}

export async function financeStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("finance.reconcile", async (c) => {
    const v = z.object({ id: z.string().uuid(), status: z.enum(["approved", "rejected", "disbursed"]), disbursed: z.string().optional().default(""), loanRef: z.string().max(40).optional().default("") }).parse(formObject(fd));
    await setFinanceStatus(c.db, { caseId: v.id, status: v.status, disbursedAmount: v.disbursed ? paise(v.disbursed) : undefined, loanRef: v.loanRef }, c.actor);
    await c.log(`finance.${v.status}`, "finance", v.id);
    return { ok: true, message: `Marked ${v.status}.` };
  }, ["/orders", "/payments"]);
}

export async function exchangeCreditAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("payments.receive", async (c) => {
    const id = z.string().uuid().parse(fd.get("id"));
    const r = await applyExchangeCredit(c.db, { exchangeId: id }, c.actor);
    await c.log("exchange.credit", "exchange", id, { amount: r.payment.amount });
    return { ok: true, message: r.duplicate ? "Credit was already applied." : `Exchange credit applied (${r.payment.number}).` };
  }, ["/orders", "/exchange"]);
}

export async function issueInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("invoices.issue", async (c) => {
    const id = z.string().uuid().parse(fd.get("orderId"));
    await orderInScope(c, id);
    const gstin = String(fd.get("buyerGstin") ?? "").trim().toUpperCase();
    if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) throw new UserError("GSTIN format looks wrong.");
    const inv = await issueInvoice(c.db, { orderId: id, buyerGstin: gstin || undefined }, c.actor);
    await c.log("invoice.issue", "invoice", inv.id, { number: inv.number, total: inv.total });
    return { ok: true, message: `Invoice ${inv.number} issued.${inv.ewayRequired ? " Over ₹50,000: add the e-way bill before dispatch." : ""}`, data: { id: inv.id } };
  }, ["/orders", "/invoices"]);
}

export async function cancelInvoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("invoices.cancel", async (c) => {
    const id = z.string().uuid().parse(fd.get("id"));
    const reason = String(fd.get("reason") ?? "");
    await cancelInvoice(c.db, { invoiceId: id, reason });
    await c.log("invoice.cancel", "invoice", id, { reason });
    return { ok: true, message: "Invoice cancelled. You can issue a fresh one." };
  }, ["/orders", "/invoices"]);
}

export async function ewayAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("invoices.issue", async (c) => {
    const v = z.object({ id: z.string().uuid(), ewayNo: z.string().trim(), vehicleNo: z.string().trim(), distanceKm: z.coerce.number() }).parse(formObject(fd));
    const [inv] = await c.db.select({ branchId: invoices.branchId }).from(invoices).where(eq(invoices.id, v.id));
    if (!inv || !inScope(c.user, inv.branchId)) throw new UserError("Invoice not found.");
    await setEway(c.db, { invoiceId: v.id, ewayNo: v.ewayNo.replace(/\s/g, ""), vehicleNo: v.vehicleNo, distanceKm: v.distanceKm });
    await c.log("invoice.eway_saved", "invoice", v.id);
    return { ok: true, message: "E-way bill saved." };
  }, ["/orders", "/invoices", "/deliveries"]);
}
