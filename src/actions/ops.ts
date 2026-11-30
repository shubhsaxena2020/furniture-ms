"use server";

import { z } from "zod";
import { and, eq, inArray } from "drizzle-orm";
import { deliveries, jobCards, orders, productVariants, purchases, users } from "@/db/schema";
import { act, paise } from "@/lib/act";
import { UserError, formObject, type ActionState } from "@/lib/action";
import { can } from "@/lib/permissions";
import { inScope, opBranch } from "@/lib/branch";
import { todayIST } from "@/lib/time";
import { createJobCard, holdJob, issueToJob, logLabour, moveStage, returnFromJob } from "@/server/workshop";
import { adjustMaterial, adjustStock, createTransfer, receiveTransfer, setDisplay } from "@/server/stock";
import { createPurchase, paySupplier, receivePurchase, upsertSupplier } from "@/server/backoffice";
import { cancelDelivery, completeDelivery, dispatchDelivery, failDelivery, reassignDelivery, scheduleDelivery } from "@/server/deliveries";
import { saveImage } from "@/server/catalogue";
import { emitWebhook } from "@/server/api";
import { getDb } from "@/db";
import { requirePerm } from "@/lib/auth";
import { toActionError } from "@/lib/action";

const uuid = z.string().uuid();

/* ───────────── Workshop ───────────── */

export async function moveStageAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("workshop.labour", async ({ db, user, actor, log }) => {
    const id = uuid.parse(fd.get("id"));
    const stage = z.string().regex(/^[a-z0-9_]{1,24}$/).parse(fd.get("stage"));
    const [jc] = await db.select({ assigneeId: jobCards.assigneeId }).from(jobCards).where(eq(jobCards.id, id));
    if (!jc) throw new UserError("Job card not found.");
    if (user.role === "carpenter" && jc.assigneeId !== user.id) throw new UserError("This job card is assigned to someone else.");
    const r = await moveStage(db, { jobCardId: id, stage, allowSkip: can(user.role, "workshop.manage") }, actor);
    await log("job.stage", "job", id, { stage });
    return { ok: true, message: r.status === "done" ? "Job card completed." : "Stage updated." };
  }, ["/workshop", "/m", "/orders"]);
}

export async function holdJobAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("workshop.manage", async ({ db, log }) => {
    const id = uuid.parse(fd.get("id"));
    const hold = fd.get("hold") === "1";
    await holdJob(db, { jobCardId: id, hold, reason: String(fd.get("reason") ?? "") });
    await log(hold ? "job.hold" : "job.resume", "job", id);
    return { ok: true, message: hold ? "Put on hold." : "Resumed." };
  }, ["/workshop"]);
}

export async function assignJobAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("workshop.manage", async ({ db, log }) => {
    const id = uuid.parse(fd.get("id"));
    const assignee = String(fd.get("assigneeId") ?? "");
    const priority = z.enum(["normal", "urgent"]).parse(fd.get("priority") ?? "normal");
    if (assignee) {
      const [u] = await db.select({ role: users.role }).from(users).where(eq(users.id, assignee));
      if (!u || (u.role !== "carpenter" && u.role !== "workshop")) throw new UserError("Assign a carpenter.");
    }
    await db.update(jobCards).set({ assigneeId: assignee || null, priority, promisedDate: String(fd.get("promisedDate") ?? "") || null }).where(eq(jobCards.id, id));
    await log("job.assign", "job", id);
    return { ok: true, message: "Saved." };
  }, ["/workshop"]);
}

export async function newJobCardAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("workshop.manage", async ({ db, user, actor, log }) => {
    const v = z.object({ variantId: uuid, qty: z.coerce.number().int().min(1).max(50), locationId: uuid, promisedDate: z.string().optional().default("") }).parse(formObject(fd));
    const [variant] = await db.select({ productId: productVariants.productId }).from(productVariants).where(eq(productVariants.id, v.variantId));
    if (!variant) throw new UserError("Unknown product.");
    const jc = await db.transaction(async (tx) =>
      createJobCard(tx, { branchId: await opBranch(db, user), productId: variant.productId, variantId: v.variantId, title: String(fd.get("title") || "Production for stock"), specs: {}, qty: v.qty, forStock: true, stockLocationId: v.locationId, promisedDate: v.promisedDate || null }, actor),
    );
    await log("job.create", "job", jc.id, { forStock: true });
    return { ok: true, message: `Job card ${jc.number} created.`, data: { id: jc.id } };
  }, ["/workshop"]);
}

export async function issueMaterialAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("materials.issue", async ({ db, actor, log }) => {
    const v = z.object({ jobCardId: uuid, materialId: uuid, locationId: uuid, qty: z.coerce.number().positive().max(100000), direction: z.enum(["issue", "return"]).default("issue") }).parse(formObject(fd));
    if (v.direction === "return") await returnFromJob(db, v, actor);
    else await issueToJob(db, v, actor);
    await log(`material.${v.direction}`, "job", v.jobCardId, { materialId: v.materialId, qty: v.qty });
    return { ok: true, message: v.direction === "return" ? "Returned to store." : "Issued." };
  }, ["/workshop", "/materials"]);
}

export async function logLabourAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("workshop.labour", async ({ db, user, log }) => {
    const v = z.object({ jobCardId: uuid, hours: z.coerce.number().positive().max(16), userId: uuid.optional().or(z.literal("")), note: z.string().max(200).optional().default(""), workDate: z.string().optional().default("") }).parse(formObject(fd));
    const who = can(user.role, "workshop.manage") && v.userId ? v.userId : user.id;
    if (v.workDate && v.workDate > todayIST()) throw new UserError("Date is in the future.");
    await logLabour(db, { jobCardId: v.jobCardId, userId: who, hours: v.hours, note: v.note, workDate: v.workDate || undefined });
    await log("job.labour", "job", v.jobCardId, { hours: v.hours });
    return { ok: true, message: "Hours logged." };
  }, ["/workshop", "/m"]);
}

/* ───────────── Stock & materials ───────────── */

export async function adjustStockAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("stock.manage", async ({ db, actor, log }) => {
    const v = z.object({ locationId: uuid, variantId: uuid, delta: z.coerce.number().int(), reason: z.string().max(200) }).parse(formObject(fd));
    await adjustStock(db, v, actor);
    await log("stock.adjust", "variant", v.variantId, { delta: v.delta, reason: v.reason });
    return { ok: true, message: "Stock adjusted." };
  }, ["/stock", "/catalogue"]);
}

export async function displayAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("stock.manage", async ({ db, log }) => {
    const v = z.object({ locationId: uuid, variantId: uuid, display: z.coerce.number().int().min(0).max(99) }).parse(formObject(fd));
    await setDisplay(db, v);
    await log("stock.display", "variant", v.variantId, { display: v.display });
    return { ok: true, message: "Display pieces updated." };
  }, ["/stock", "/catalogue"]);
}

export async function adjustMaterialAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("stock.manage", async ({ db, actor, log }) => {
    const v = z.object({ locationId: uuid, materialId: uuid, delta: z.coerce.number(), reason: z.string().max(200) }).parse(formObject(fd));
    await adjustMaterial(db, v, actor);
    await log("material.adjust", "material", v.materialId, { delta: v.delta, reason: v.reason });
    return { ok: true, message: "Material stock adjusted." };
  }, ["/materials"]);
}

export async function transferAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("stock.manage", async ({ db, actor, log }) => {
    const v = z.object({ from: uuid, to: uuid, variantId: uuid.optional().or(z.literal("")), materialId: uuid.optional().or(z.literal("")), qty: z.coerce.number().positive(), display: z.string().optional(), note: z.string().max(200).optional().default("") }).parse(formObject(fd));
    const tr = await createTransfer(db, { fromLocationId: v.from, toLocationId: v.to, note: v.note, lines: [{ variantId: v.variantId || undefined, materialId: v.materialId || undefined, qty: v.qty, display: v.display === "on" }] }, actor);
    await log("transfer.create", "transfer", tr.id);
    return { ok: true, message: `Transfer ${tr.number} sent. Receive it at the other location.` };
  }, ["/stock", "/materials"]);
}

export async function receiveTransferAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("stock.manage", async ({ db, actor, log }) => {
    const id = uuid.parse(fd.get("id"));
    await receiveTransfer(db, { transferId: id }, actor);
    await log("transfer.receive", "transfer", id);
    return { ok: true, message: "Transfer received." };
  }, ["/stock", "/materials"]);
}

/* ───────────── Purchases ───────────── */

export async function createPurchaseAction(payload: { supplierId: string; locationId: string; expectedDate?: string; note?: string; lines: { materialId?: string | null; variantId?: string | null; qty: number; unitCost: number; taxRateBp: number }[] }): Promise<ActionState> {
  return act("purchases.manage", async ({ db, user, actor, log }) => {
    const v = z
      .object({ supplierId: uuid, locationId: uuid, expectedDate: z.string().optional(), note: z.string().max(300).optional(), lines: z.array(z.object({ materialId: uuid.nullable().optional(), variantId: uuid.nullable().optional(), qty: z.number().positive(), unitCost: z.number().int().min(0), taxRateBp: z.number().int().min(0).max(2800) })).min(1).max(40) })
      .parse(payload);
    const p = await createPurchase(db, { branchId: await opBranch(db, user), supplierId: v.supplierId, locationId: v.locationId, expectedDate: v.expectedDate || null, note: v.note, lines: v.lines }, actor);
    await log("purchase.create", "purchase", p.id, { total: p.total });
    return { ok: true, message: `Purchase order ${p.number} created.`, data: { id: p.id } };
  }, ["/purchases"]);
}

export async function receivePurchaseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("purchases.manage", async ({ db, actor, log }) => {
    const id = uuid.parse(fd.get("id"));
    const lines: { lineId: string; qty: number }[] = [];
    for (const [k, val] of fd.entries()) {
      const m = /^recv_(.+)$/.exec(k);
      if (m && String(val).trim()) lines.push({ lineId: uuid.parse(m[1]), qty: z.coerce.number().min(0).parse(val) });
    }
    await receivePurchase(db, { purchaseId: id, supplierInvoice: String(fd.get("supplierInvoice") ?? ""), lines }, actor);
    await log("purchase.receive", "purchase", id);
    return { ok: true, message: "Goods received into stock." };
  }, ["/purchases", "/materials", "/stock"]);
}

export async function cancelPurchaseAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("purchases.manage", async ({ db, log }) => {
    const id = uuid.parse(fd.get("id"));
    const [p] = await db.select().from(purchases).where(eq(purchases.id, id));
    if (!p || p.status !== "ordered") throw new UserError("Only purchase orders with nothing received can be cancelled.");
    await db.update(purchases).set({ status: "cancelled" }).where(eq(purchases.id, id));
    await log("purchase.cancel", "purchase", id);
    return { ok: true, message: "Cancelled." };
  }, ["/purchases"]);
}

export async function saveSupplierAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("purchases.manage", async ({ db, log }) => {
    const v = z.object({ id: uuid.optional().or(z.literal("")), name: z.string().trim().min(2).max(100), phone: z.string().max(16).optional().default(""), gstin: z.string().trim().toUpperCase().max(15).optional().default(""), address: z.string().max(300).optional().default(""), kind: z.enum(["material", "finished", "both"]), termsDays: z.coerce.number().int().min(0).max(180) }).parse(formObject(fd));
    await upsertSupplier(db, { ...v, id: v.id || undefined });
    await log("supplier.save", "supplier", v.id || "new");
    return { ok: true, message: "Supplier saved." };
  }, ["/purchases"]);
}

export async function paySupplierAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("suppliers.pay", async ({ db, actor, log }) => {
    const v = z.object({ supplierId: uuid, amount: z.string(), mode: z.enum(["bank", "cheque", "upi", "cash"]), reference: z.string().max(80).optional().default("") }).parse(formObject(fd));
    await paySupplier(db, { supplierId: v.supplierId, amount: paise(v.amount), mode: v.mode, reference: v.reference }, actor);
    await log("supplier.pay", "supplier", v.supplierId, { amount: paise(v.amount) });
    return { ok: true, message: "Payment recorded." };
  }, ["/purchases"]);
}

/* ───────────── Deliveries ───────────── */

const ScheduleSchema = z.object({
  orderId: uuid.optional().or(z.literal("")),
  kind: z.enum(["delivery", "installation", "pickup", "service_visit"]),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date"),
  slot: z.string(),
  vehicleId: uuid.optional().or(z.literal("")),
  driverId: uuid.optional().or(z.literal("")),
  fitterId: uuid.optional().or(z.literal("")),
  collect: z.string().optional().default(""),
  notes: z.string().max(300).optional().default(""),
  contactPhone: z.string().max(16).optional().default(""),
});

export async function scheduleDeliveryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("deliveries.plan", async ({ db, user, actor, log }) => {
    const v = ScheduleSchema.parse(formObject(fd));
    const lines: { orderLineId: string; qty: number }[] = [];
    for (const [k, val] of fd.entries()) {
      const m = /^line_(.+)$/.exec(k);
      if (m && Number(val) > 0) lines.push({ orderLineId: uuid.parse(m[1]), qty: z.coerce.number().int().parse(val) });
    }
    let branchId: string | undefined;
    if (v.orderId) {
      const [o] = await db.select({ branchId: orders.branchId }).from(orders).where(eq(orders.id, v.orderId));
      if (!o || !inScope(user, o.branchId)) throw new UserError("Order not found.");
    } else branchId = await opBranch(db, user);
    const d = await scheduleDelivery(
      db,
      { orderId: v.orderId || null, branchId, kind: v.kind, scheduledDate: v.scheduledDate, slot: v.slot, vehicleId: v.vehicleId || null, driverId: v.driverId || null, crew: v.fitterId ? [v.fitterId] : [], collectAmount: paise(v.collect), notes: v.notes, contactPhone: v.contactPhone || undefined, lines, ticketId: String(fd.get("ticketId") ?? "") || null, exchangeId: String(fd.get("exchangeId") ?? "") || null, address: String(fd.get("address") ?? "") || undefined },
      actor,
    );
    await log("delivery.schedule", "delivery", d.id, { date: v.scheduledDate, kind: v.kind });
    if (d.orderId) void emitWebhook(db, "delivery.scheduled", { order_id: d.orderId, delivery: d.number, date: d.scheduledDate, slot: d.slot });
    return { ok: true, message: `Trip ${d.number} scheduled for ${v.scheduledDate} (${v.slot}).`, data: { id: d.id } };
  }, ["/deliveries", "/orders", "/m", "/service", "/exchange"]);
}

export async function dispatchAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("deliveries.view", async ({ db, user, actor, log }) => {
    if (!can(user.role, "deliveries.plan") && !can(user.role, "crew.app")) throw new UserError("Not allowed.");
    const id = uuid.parse(fd.get("id"));
    await dispatchDelivery(db, { deliveryId: id, ewayNo: String(fd.get("ewayNo") ?? "").replace(/\s/g, "") || undefined }, actor);
    await log("delivery.dispatch", "delivery", id);
    return { ok: true, message: "Marked dispatched." };
  }, ["/deliveries", "/m"]);
}

export async function crewDispatchAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("crew.app", async ({ db, user, actor, log }) => {
    const id = uuid.parse(fd.get("id"));
    await assertCrew(db, id, user.id, user.role);
    await dispatchDelivery(db, { deliveryId: id }, actor);
    await log("delivery.dispatch", "delivery", id);
    return { ok: true, message: "On the way." };
  }, ["/deliveries", "/m"]);
}

async function assertCrew(db: Awaited<ReturnType<typeof getDb>>, deliveryId: string, userId: string, role: string) {
  if (role === "owner") return;
  const [d] = await db.select({ driverId: deliveries.driverId, crew: deliveries.crew }).from(deliveries).where(eq(deliveries.id, deliveryId));
  if (!d || (d.driverId !== userId && !d.crew.includes(userId))) throw new UserError("This trip is not assigned to you.");
}

export async function podAction(payload: { deliveryId: string; receivedBy: string; photoId: string; signatureId: string; collected: number; collectedMode?: string; note?: string; idemKey: string }): Promise<ActionState> {
  return act("crew.app", async ({ db, user, actor, log }) => {
    const v = z.object({ deliveryId: uuid, receivedBy: z.string().trim().min(2, "Enter who received it").max(80), photoId: uuid, signatureId: uuid, collected: z.number().int().min(0), collectedMode: z.enum(["cash", "upi", "card", "cheque", "bank"]).optional(), note: z.string().max(300).optional(), idemKey: z.string().min(8) }).parse(payload);
    await assertCrew(db, v.deliveryId, user.id, user.role);
    await completeDelivery(db, { deliveryId: v.deliveryId, receivedBy: v.receivedBy, photoId: v.photoId, signatureId: v.signatureId, collected: v.collected, collectedMode: v.collectedMode, note: v.note, idemKey: v.idemKey }, actor);
    await log("delivery.pod", "delivery", v.deliveryId, { collected: v.collected });
    void emitWebhook(db, "delivery.completed", { delivery_id: v.deliveryId });
    return { ok: true, message: "Delivered. Proof saved." };
  }, ["/deliveries", "/m", "/orders"]);
}

export async function failDeliveryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("deliveries.view", async ({ db, user, log }) => {
    const id = uuid.parse(fd.get("id"));
    if (!can(user.role, "deliveries.plan")) await assertCrew(db, id, user.id, user.role);
    await failDelivery(db, { deliveryId: id, reason: String(fd.get("reason") ?? "") });
    await log("delivery.fail", "delivery", id);
    return { ok: true, message: "Marked failed. Reschedule from the order." };
  }, ["/deliveries", "/m"]);
}

export async function cancelDeliveryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("deliveries.plan", async ({ db, log }) => {
    const id = uuid.parse(fd.get("id"));
    await cancelDelivery(db, { deliveryId: id });
    await log("delivery.cancel", "delivery", id);
    return { ok: true, message: "Trip cancelled." };
  }, ["/deliveries"]);
}

export async function reassignDeliveryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("deliveries.plan", async ({ db, log }) => {
    const v = z.object({ id: uuid, scheduledDate: z.string(), slot: z.string(), vehicleId: uuid.optional().or(z.literal("")), driverId: uuid.optional().or(z.literal("")), fitterId: uuid.optional().or(z.literal("")) }).parse(formObject(fd));
    await reassignDelivery(db, { deliveryId: v.id, scheduledDate: v.scheduledDate, slot: v.slot, vehicleId: v.vehicleId || null, driverId: v.driverId || null, crew: v.fitterId ? [v.fitterId] : [] });
    await log("delivery.reassign", "delivery", v.id);
    return { ok: true, message: "Trip updated." };
  }, ["/deliveries", "/m"]);
}

/* ───────────── Uploads (photos, signatures) ───────────── */

/** Receives a browser-compressed image as base64 (≤ 400 KB). Allowed for staff who take photos. */
export async function uploadImageAction(input: { dataUrl: string; kind: "product" | "pod_photo" | "signature" | "ticket" | "exchange" | "job"; refType: string; refId: string }): Promise<ActionState> {
  try {
    const perm = input.kind === "product" ? "catalogue.edit" : input.kind === "pod_photo" || input.kind === "signature" ? "crew.app" : input.kind === "ticket" ? "service.manage" : input.kind === "exchange" ? "exchange.propose" : "workshop.labour";
    const user = await requirePerm(perm);
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(input.dataUrl);
    if (!m) throw new UserError("Unsupported image.");
    const bytes = Buffer.from(m[2], "base64");
    const db = await getDb();
    const id = await saveImage(db, { bytes, kind: input.kind, refType: input.refType.slice(0, 20), refId: input.refId.slice(0, 40), userId: user.id });
    return { ok: true, data: { id } };
  } catch (e) {
    return toActionError(e);
  }
}

/** Driver/fitter list for planners (role filter). */
export async function crewOptions() {
  await requirePerm("deliveries.plan");
  const db = await getDb();
  return db.select({ id: users.id, name: users.name, role: users.role }).from(users).where(and(eq(users.active, true), inArray(users.role, ["delivery", "carpenter"])));
}
