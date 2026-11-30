"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { customers, leads, LEAD_SOURCES, LEAD_STAGES } from "@/db/schema";
import { act, paise } from "@/lib/act";
import { UserError, formObject, type ActionState } from "@/lib/action";
import { can } from "@/lib/permissions";
import { opBranch, inScope } from "@/lib/branch";
import { istInstant } from "@/lib/time";
import { addLeadActivity, createLead, upsertCustomer } from "@/server/backoffice";
import { cancelOrder, convertQuote, createOrder, createQuote, setQuoteStatus, type DocLineInput } from "@/server/sales";
import { quotes, orders } from "@/db/schema";

const phone = z.string().trim().min(10, "Enter a 10-digit mobile number").max(16);

/* ───────────── Customers ───────────── */

const CustomerSchema = z.object({
  name: z.string().trim().min(2, "Enter a name").max(80),
  phone,
  email: z.string().trim().max(120).optional().default(""),
  address: z.string().trim().max(300).optional().default(""),
  city: z.string().trim().max(60).optional().default("Kanpur"),
  pincode: z.string().trim().regex(/^(\d{6})?$/, "6-digit PIN").optional().default(""),
  gstin: z.string().trim().toUpperCase().max(15).optional().default(""),
  source: z.enum(LEAD_SOURCES).optional().default("walk_in"),
  notes: z.string().max(500).optional().default(""),
  marketingOk: z.string().optional(),
  occasionDate: z.string().optional().default(""),
});

export async function saveCustomerAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("customers.edit", async ({ db, log }) => {
    const v = CustomerSchema.parse(formObject(fd));
    const r = await upsertCustomer(db, { ...v, marketingOk: v.marketingOk === "on", occasionDate: v.occasionDate || null });
    const id = String(fd.get("id") ?? "");
    if (id && id !== r.id) throw new UserError("Another customer already has this mobile number.");
    if (id) await db.update(customers).set({ name: v.name, email: v.email, address: v.address, city: v.city, pincode: v.pincode, notes: v.notes, marketingOk: v.marketingOk === "on", occasionDate: v.occasionDate || null }).where(eq(customers.id, id));
    await log(r.created ? "customer.create" : "customer.update", "customer", r.id);
    return { ok: true, message: r.created ? "Customer added." : "Customer saved.", data: { id: r.id } };
  }, ["/customers"]);
}

/** Inline create/find from the quote/order composer. */
export async function quickCustomerAction(input: { name: string; phone: string; address?: string; pincode?: string; gstin?: string; city?: string; stateCode?: string }): Promise<ActionState> {
  return act("customers.edit", async ({ db, log }) => {
    const r = await upsertCustomer(db, { name: input.name, phone: input.phone, address: input.address, pincode: input.pincode, gstin: input.gstin, city: input.city, stateCode: input.stateCode });
    if (r.created) await log("customer.create", "customer", r.id);
    const [c] = await db.select().from(customers).where(eq(customers.id, r.id));
    return { ok: true, data: { id: c.id, name: c.name, phone: c.phone, address: c.address, stateCode: c.stateCode, gstin: c.gstin } };
  });
}

/* ───────────── Leads ───────────── */

const LeadSchema = z.object({
  name: z.string().trim().min(2, "Enter a name").max(80),
  phone,
  source: z.enum(LEAD_SOURCES),
  interest: z.string().trim().max(200).optional().default(""),
  categoryId: z.string().uuid().optional().or(z.literal("")),
  budget: z.string().optional().default(""),
  neededBy: z.string().optional().default(""),
  followUp: z.string().optional().default(""),
  notes: z.string().max(500).optional().default(""),
  ownerId: z.string().uuid().optional().or(z.literal("")),
});

export async function createLeadAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("leads.manage", async ({ db, user, actor, log }) => {
    const v = LeadSchema.parse(formObject(fd));
    const l = await createLead(
      db,
      {
        branchId: await opBranch(db, user),
        name: v.name,
        phone: v.phone,
        source: v.source,
        interest: v.interest,
        categoryId: v.categoryId || null,
        budget: paise(v.budget, "budget"),
        neededBy: v.neededBy || null,
        ownerId: v.ownerId || user.id,
        nextFollowUpAt: v.followUp ? new Date(v.followUp + ":00+05:30") : null,
        notes: v.notes,
      },
      actor,
    );
    await log("lead.create", "lead", l.id, { source: v.source });
    return { ok: true, message: "Lead added.", data: { id: l.id } };
  }, ["/leads", "/dashboard"]);
}

const ActivitySchema = z.object({
  leadId: z.string().uuid(),
  kind: z.enum(["call", "whatsapp", "visit", "note"]),
  note: z.string().trim().max(500).optional().default(""),
  outcome: z.string().max(80).optional().default(""),
  followUp: z.string().optional().default(""),
  stage: z.enum(LEAD_STAGES).optional().or(z.literal("")),
  lostReason: z.string().max(80).optional().default(""),
});

export async function leadActivityAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("leads.manage", async ({ db, actor, user, log }) => {
    const v = ActivitySchema.parse(formObject(fd));
    const [l] = await db.select({ branchId: leads.branchId }).from(leads).where(eq(leads.id, v.leadId));
    if (!l || !inScope(user, l.branchId)) throw new UserError("Lead not found.");
    if (v.stage === "won") throw new UserError("A lead is won by converting its quotation into an order.");
    await addLeadActivity(db, { leadId: v.leadId, kind: v.kind, note: v.note || `${v.kind} logged`, outcome: v.outcome, nextFollowUpAt: v.followUp ? istInstant(v.followUp.slice(0, 10), v.followUp.slice(11, 16) || "11:00") : undefined, stage: v.stage || undefined, lostReason: v.lostReason }, actor);
    await log("lead.activity", "lead", v.leadId, { kind: v.kind, stage: v.stage || null });
    return { ok: true, message: "Saved." };
  }, ["/leads", "/dashboard"]);
}

/* ───────────── Quotes & orders ───────────── */

const LineSchema = z.object({
  kind: z.enum(["stock", "custom", "service"]),
  variantId: z.string().uuid().nullable().optional(),
  productId: z.string().uuid().nullable().optional(),
  description: z.string().max(240).optional(),
  specs: z
    .object({ l: z.number().positive().max(10000).optional(), w: z.number().positive().max(10000).optional(), h: z.number().positive().max(10000).optional(), unit: z.string().max(4).optional(), wood: z.string().max(60).optional(), finish: z.string().max(60).optional(), fabric: z.string().max(60).optional(), hardware: z.string().max(120).optional(), notes: z.string().max(300).optional() })
    .optional(),
  qty: z.number().int().min(1).max(999),
  unitPrice: z.number().int().min(0),
  discount: z.number().int().min(0).optional(),
  locationId: z.string().uuid().nullable().optional(),
  fromDisplay: z.boolean().optional(),
});

const DocSchema = z.object({
  customerId: z.string().uuid({ message: "Choose a customer" }),
  leadId: z.string().uuid().nullable().optional(),
  priceMode: z.enum(["inclusive", "exclusive"]),
  validUntil: z.string().optional(),
  promisedDate: z.string().optional(),
  deliveryAddress: z.string().max(300).optional(),
  notes: z.string().max(1000).optional(),
  terms: z.string().max(1500).optional(),
  reviseOf: z.string().uuid().optional(),
  source: z.enum(["showroom", "phone", "website", "instagram"]).optional(),
  lines: z.array(LineSchema).min(1, "Add at least one item").max(60),
});
export type DocPayload = z.infer<typeof DocSchema>;

export async function saveQuoteAction(payload: DocPayload): Promise<ActionState> {
  return act("quotes.manage", async ({ db, user, actor, log }) => {
    const v = DocSchema.parse(payload);
    const q = await createQuote(
      db,
      { branchId: await opBranch(db, user), customerId: v.customerId, leadId: v.leadId ?? null, salespersonId: user.id, priceMode: v.priceMode, validUntil: v.validUntil || undefined, terms: v.terms, notes: v.notes, lines: v.lines as DocLineInput[] },
      actor,
      { unlimited: can(user.role, "quotes.discount_unlimited"), reviseOf: v.reviseOf },
    );
    await log(v.reviseOf ? "quote.revise" : "quote.create", "quote", q.id, { total: q.total, lines: v.lines.length });
    return { ok: true, message: `Quotation ${q.number} saved.`, data: { id: q.id } };
  }, ["/quotes", "/leads"]);
}

export async function saveOrderAction(payload: DocPayload): Promise<ActionState> {
  return act("orders.create", async ({ db, user, actor, log }) => {
    const v = DocSchema.parse(payload);
    const o = await createOrder(
      db,
      { branchId: await opBranch(db, user), customerId: v.customerId, salespersonId: user.id, source: v.source ?? "showroom", priceMode: v.priceMode, promisedDate: v.promisedDate || null, deliveryAddress: v.deliveryAddress, notes: v.notes, lines: v.lines as DocLineInput[] },
      actor,
      { unlimited: can(user.role, "quotes.discount_unlimited") },
    );
    await log("order.create", "order", o.id, { total: o.total, lines: v.lines.length });
    return { ok: true, message: `Order ${o.number} created.`, data: { id: o.id } };
  }, ["/orders", "/dashboard", "/stock", "/workshop"]);
}

export async function quoteStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("quotes.manage", async ({ db, actor, user, log }) => {
    const id = z.string().uuid().parse(fd.get("id"));
    const status = z.enum(["sent", "accepted", "rejected"]).parse(fd.get("status"));
    const [q] = await db.select({ branchId: quotes.branchId }).from(quotes).where(eq(quotes.id, id));
    if (!q || !inScope(user, q.branchId)) throw new UserError("Quotation not found.");
    await setQuoteStatus(db, { quoteId: id, status }, actor);
    await log(`quote.${status}`, "quote", id);
    return { ok: true, message: `Marked ${status}.` };
  }, ["/quotes"]);
}

export async function convertQuoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const r = await act("orders.create", async ({ db, actor, user, log }) => {
    const qid = z.string().uuid().parse(fd.get("id"));
    const [q] = await db.select({ branchId: quotes.branchId }).from(quotes).where(eq(quotes.id, qid));
    if (!q || !inScope(user, q.branchId)) throw new UserError("Quotation not found.");
    const promised = String(fd.get("promisedDate") ?? "");
    const o = await convertQuote(db, { quoteId: qid, promisedDate: promised || null }, actor);
    await log("quote.convert", "quote", qid, { orderId: o.id });
    id = o.id;
  }, ["/quotes", "/orders", "/leads", "/workshop", "/stock"]);
  if (r.error) return r;
  redirect(`/orders/${id}`);
}

export async function cancelOrderAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("orders.cancel", async ({ db, actor, log }) => {
    const id = z.string().uuid().parse(fd.get("id"));
    const reason = z.string().trim().min(3, "Choose a reason").parse(fd.get("reason"));
    const o = await cancelOrder(db, { orderId: id, reason }, actor);
    await log("order.cancel", "order", id, { reason, refundDue: o.refundDue });
    return { ok: true, message: o.refundDue > 0 ? `Order cancelled. Refund ₹${(o.refundDue / 100).toLocaleString("en-IN")} from the Payments section.` : "Order cancelled." };
  }, ["/orders", "/stock", "/workshop"]);
}

export async function updateOrderNotesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("orders.create", async ({ db, user, log }) => {
    const id = z.string().uuid().parse(fd.get("id"));
    const [o] = await db.select({ branchId: orders.branchId, status: orders.status }).from(orders).where(eq(orders.id, id));
    if (!o || !inScope(user, o.branchId)) throw new UserError("Order not found.");
    const promised = String(fd.get("promisedDate") ?? "");
    await db.update(orders).set({ notes: String(fd.get("notes") ?? "").slice(0, 1000), deliveryAddress: String(fd.get("deliveryAddress") ?? "").slice(0, 300), promisedDate: promised || null }).where(eq(orders.id, id));
    await log("order.update", "order", id);
    return { ok: true, message: "Saved." };
  });
}

/** Customer search for the composer (name, mobile or code). */
export async function searchCustomersAction(term: string): Promise<ActionState> {
  return act("customers.view", async ({ db }) => {
    const { ilike, or } = await import("drizzle-orm");
    const t = term.trim().slice(0, 40);
    if (t.length < 2) return { ok: true, data: [] };
    const digits = t.replace(/\D/g, "");
    const rows = await db
      .select({ id: customers.id, name: customers.name, phone: customers.phone, address: customers.address, city: customers.city, stateCode: customers.stateCode, gstin: customers.gstin })
      .from(customers)
      .where(or(ilike(customers.name, `%${t}%`), digits.length >= 4 ? ilike(customers.phone, `%${digits}%`) : undefined, ilike(customers.code, `%${t}%`)))
      .limit(8);
    return { ok: true, data: rows };
  });
}

/** Opens a quotation for a lead: creates/links the customer from the lead's name and mobile first. */
export async function leadToQuoteAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let leadId = "";
  const r = await act("quotes.manage", async ({ db, user }) => {
    leadId = z.string().uuid().parse(fd.get("id"));
    const [l] = await db.select().from(leads).where(eq(leads.id, leadId));
    if (!l || !inScope(user, l.branchId)) throw new UserError("Lead not found.");
    if (!l.customerId) {
      const c = await upsertCustomer(db, { name: l.name, phone: l.phone, source: l.source });
      await db.update(leads).set({ customerId: c.id }).where(eq(leads.id, l.id));
    }
  });
  if (r.error) return r;
  redirect(`/quotes/new?lead=${leadId}`);
}
