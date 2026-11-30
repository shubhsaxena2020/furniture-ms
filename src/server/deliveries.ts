import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { Executor } from "@/db";
import { customers, deliveries, deliveryLines, exchanges, invoices, jobCards, orderLines, orders, serviceTickets, vehicles, type PayMode } from "@/db/schema";
import { UserError } from "@/lib/errors";
import { normalizePhone } from "@/lib/phone";
import { getSetting } from "@/lib/settings";
import { todayIST } from "@/lib/time";
import { type Actor, branchLite, nextDocNumber } from "./common";
import { receivePayment } from "./money";
import { consumeReserved } from "./stock";
import { refreshOrderStatus } from "./workshop";

export type ScheduleInput = {
  orderId?: string | null;
  ticketId?: string | null;
  exchangeId?: string | null;
  branchId?: string;
  kind: "delivery" | "installation" | "pickup" | "service_visit";
  scheduledDate: string;
  slot: string;
  vehicleId?: string | null;
  driverId?: string | null;
  crew?: string[];
  address?: string;
  pincode?: string;
  contactName?: string;
  contactPhone?: string;
  collectAmount?: number;
  notes?: string;
  lines?: { orderLineId: string; qty: number }[];
};

/** Units of each order line still to schedule (qty − delivered − units on other active deliveries). */
export async function remainingToSchedule(db: Executor, orderId: string, excludeDeliveryId?: string) {
  const lines = await db.select().from(orderLines).where(eq(orderLines.orderId, orderId));
  const active = await db
    .select({ orderLineId: deliveryLines.orderLineId, qty: deliveryLines.qty, deliveryId: deliveries.id })
    .from(deliveryLines)
    .innerJoin(deliveries, eq(deliveries.id, deliveryLines.deliveryId))
    .where(and(eq(deliveries.orderId, orderId), inArray(deliveries.status, ["scheduled", "dispatched"])));
  return new Map(
    lines
      .filter((l) => l.kind !== "service")
      .map((l) => [l.id, l.qty - l.delivered - active.filter((a) => a.orderLineId === l.id && a.deliveryId !== excludeDeliveryId).reduce((s, a) => s + a.qty, 0)]),
  );
}

export async function scheduleDelivery(db: Executor, input: ScheduleInput, actor: Actor) {
  const ds = await getSetting(db, "delivery");
  if (!ds.slots.includes(input.slot)) throw new UserError("Choose a time slot from the list.");
  if (input.scheduledDate < todayIST()) throw new UserError("The date is in the past.");
  const phone = input.contactPhone ? normalizePhone(input.contactPhone) : null;
  if (input.contactPhone && !phone) throw new UserError("Enter a valid 10-digit mobile number.");
  return db.transaction(async (tx) => {
    let branchId = input.branchId;
    let address = input.address ?? "";
    let pincode = input.pincode ?? "";
    let contactName = input.contactName ?? "";
    let contactPhone = phone ?? "";
    const lines = (input.lines ?? []).filter((l) => l.qty > 0);
    if (input.orderId) {
      const [o] = await tx.select().from(orders).where(eq(orders.id, input.orderId)).for("update");
      if (!o) throw new UserError("Order not found.");
      if (o.status === "cancelled") throw new UserError("This order is cancelled.");
      branchId = branchId ?? o.branchId;
      address = address || o.deliveryAddress;
      pincode = pincode || o.deliveryPincode;
      // The crew needs someone to call: default to the customer on the order.
      const [c] = await tx.select({ name: customers.name, phone: customers.phone }).from(customers).where(eq(customers.id, o.customerId));
      contactName = contactName || c?.name || "";
      contactPhone = contactPhone || c?.phone || "";
      if ((input.kind === "delivery" || input.kind === "installation") && !lines.length) throw new UserError("Choose the items to deliver.");
      const remaining = await remainingToSchedule(tx, o.id);
      for (const l of lines) {
        const r = remaining.get(l.orderLineId);
        if (r == null) throw new UserError("An item does not belong to this order.");
        if (!Number.isInteger(l.qty) || l.qty > r) throw new UserError(`Only ${Math.max(0, r)} unit(s) of an item are left to schedule.`);
      }
      if ((input.collectAmount ?? 0) > o.total - o.paid) throw new UserError("Amount to collect is more than the balance due.");
    } else if (lines.length) throw new UserError("Items can only be delivered against an order.");
    else if (input.ticketId || input.exchangeId) {
      // Pickup of an old piece or a service visit: the crew needs the customer's name, phone and address.
      const custId = input.ticketId
        ? (await tx.select({ id: serviceTickets.customerId }).from(serviceTickets).where(eq(serviceTickets.id, input.ticketId)))[0]?.id
        : (await tx.select({ id: exchanges.customerId }).from(exchanges).where(eq(exchanges.id, input.exchangeId!)))[0]?.id;
      if (!custId) throw new UserError("Ticket or exchange not found.");
      const [c] = await tx.select().from(customers).where(eq(customers.id, custId));
      contactName = contactName || c.name;
      contactPhone = contactPhone || c.phone;
      address = address || [c.address, c.city].filter(Boolean).join(", ");
      pincode = pincode || c.pincode;
    }
    if (!branchId) throw new UserError("Choose a branch.");
    if (input.vehicleId) {
      const [v] = await tx.select({ id: vehicles.id }).from(vehicles).where(and(eq(vehicles.id, input.vehicleId), eq(vehicles.active, true)));
      if (!v) throw new UserError("Unknown vehicle.");
      const stops = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(deliveries)
        .where(and(eq(deliveries.vehicleId, input.vehicleId), eq(deliveries.scheduledDate, input.scheduledDate), inArray(deliveries.status, ["scheduled", "dispatched"])));
      if (Number(stops[0]?.n ?? 0) >= ds.maxStopsPerVehicle) throw new UserError(`This vehicle already has ${ds.maxStopsPerVehicle} stops that day.`);
      const clash = await tx
        .select({ id: deliveries.id })
        .from(deliveries)
        .where(and(eq(deliveries.vehicleId, input.vehicleId), eq(deliveries.scheduledDate, input.scheduledDate), eq(deliveries.slot, input.slot), inArray(deliveries.status, ["scheduled", "dispatched"])));
      if (clash.length >= 2) throw new UserError("This vehicle already has two stops in that slot.");
    }
    const number = await nextDocNumber(tx, "delivery", await branchLite(tx, branchId));
    const [d] = await tx
      .insert(deliveries)
      .values({
        number,
        branchId,
        orderId: input.orderId ?? null,
        ticketId: input.ticketId ?? null,
        exchangeId: input.exchangeId ?? null,
        kind: input.kind,
        scheduledDate: input.scheduledDate,
        slot: input.slot,
        vehicleId: input.vehicleId ?? null,
        driverId: input.driverId ?? null,
        crew: input.crew ?? [],
        address,
        pincode,
        contactName,
        contactPhone,
        collectAmount: input.collectAmount ?? 0,
        notes: input.notes ?? "",
        createdBy: actor.userId,
      })
      .returning();
    if (lines.length) await tx.insert(deliveryLines).values(lines.map((l) => ({ deliveryId: d.id, orderLineId: l.orderLineId, qty: l.qty })));
    if (input.ticketId) await tx.update(serviceTickets).set({ status: "scheduled", visitDate: input.scheduledDate }).where(eq(serviceTickets.id, input.ticketId));
    if (input.exchangeId) await tx.update(exchanges).set({ pickupDeliveryId: d.id }).where(eq(exchanges.id, input.exchangeId));
    return d;
  });
}

/** Reasons a delivery cannot leave yet (empty = ready). */
export async function dispatchBlockers(db: Executor, deliveryId: string): Promise<string[]> {
  const [d] = await db.select().from(deliveries).where(eq(deliveries.id, deliveryId));
  if (!d) return ["Delivery not found."];
  if (!d.orderId) return [];
  const ds = await getSetting(db, "delivery");
  const out: string[] = [];
  const [o] = await db.select().from(orders).where(eq(orders.id, d.orderId));
  const dl = await db.select().from(deliveryLines).where(eq(deliveryLines.deliveryId, d.id));
  const ol = dl.length ? await db.select().from(orderLines).where(inArray(orderLines.id, dl.map((x) => x.orderLineId))) : [];
  const jobIds = ol.map((l) => l.jobCardId).filter((x): x is string => Boolean(x));
  const jobs = jobIds.length ? await db.select({ id: jobCards.id, status: jobCards.status, number: jobCards.number }).from(jobCards).where(inArray(jobCards.id, jobIds)) : [];
  for (const x of dl) {
    const l = ol.find((y) => y.id === x.orderLineId);
    if (!l) continue;
    if (l.kind === "stock" && l.reserved - 0 < x.qty) out.push(`"${l.description}" is not reserved in stock.`);
    if (l.kind === "custom") {
      const j = jobs.find((y) => y.id === l.jobCardId);
      if (!j || j.status !== "done") out.push(`"${l.description}" is still in the workshop${j ? ` (${j.number})` : ""}.`);
    }
  }
  if (ds.requireFullPayment && o.paid + d.collectAmount < o.total) out.push("Balance is not fully paid or set to collect on delivery.");
  const [inv] = await db.select().from(invoices).where(and(eq(invoices.orderId, o.id), eq(invoices.status, "issued")));
  if (!inv) out.push("Issue the tax invoice before goods leave.");
  else if (ds.requireEway && inv.ewayRequired && !inv.ewayNo && !d.ewayNo) out.push(`Invoice is over ₹${(ds.ewayThreshold / 100).toLocaleString("en-IN")}: enter the e-way bill number first.`);
  return out;
}

export async function dispatchDelivery(db: Executor, input: { deliveryId: string; ewayNo?: string }, actor: Actor) {
  if (input.ewayNo) {
    if (!/^\d{12}$/.test(input.ewayNo)) throw new UserError("E-way bill numbers have 12 digits.");
    await db.update(deliveries).set({ ewayNo: input.ewayNo }).where(eq(deliveries.id, input.deliveryId));
  }
  const [d] = await db.select().from(deliveries).where(eq(deliveries.id, input.deliveryId));
  if (!d) throw new UserError("Delivery not found.");
  if (d.status !== "scheduled") throw new UserError(`This trip is already ${d.status}.`);
  const blockers = await dispatchBlockers(db, d.id);
  if (blockers.length) throw new UserError(blockers.join(" "));
  await db.update(deliveries).set({ status: "dispatched", dispatchedAt: new Date() }).where(and(eq(deliveries.id, d.id), eq(deliveries.status, "scheduled")));
  void actor;
}

export type PodInput = { deliveryId: string; receivedBy: string; photoId: string; signatureId: string; collected?: number; collectedMode?: PayMode; note?: string; idemKey: string };

/**
 * Proof of delivery (crew phone): photo + customer signature + receiver's name are mandatory.
 * Reserved stock leaves the books, order lines are marked delivered, cash/UPI collected on the
 * doorstep becomes a receipt (idempotent per delivery).
 */
export async function completeDelivery(db: Executor, input: PodInput, actor: Actor) {
  if (input.receivedBy.trim().length < 2) throw new UserError("Enter the name of the person who received the goods.");
  if (!input.photoId || !input.signatureId) throw new UserError("A photo and the customer's signature are required.");
  const [d0] = await db.select().from(deliveries).where(eq(deliveries.id, input.deliveryId));
  if (!d0) throw new UserError("Delivery not found.");
  if (d0.status === "delivered") return d0;
  if (d0.kind !== "service_visit" && d0.kind !== "pickup" && d0.status !== "dispatched") throw new UserError("Mark the trip as dispatched first.");
  if (d0.status === "cancelled" || d0.status === "failed") throw new UserError(`This trip is ${d0.status}.`);
  const collected = input.collected ?? 0;
  if (collected > 0 && d0.orderId) {
    if (!input.collectedMode || !["cash", "upi", "card", "cheque", "bank"].includes(input.collectedMode)) throw new UserError("Choose how the money was collected.");
    await receivePayment(db, { orderId: d0.orderId, amount: collected, mode: input.collectedMode, kind: "balance", deliveryId: d0.id, note: `Collected on delivery ${d0.number}`, idemKey: `pod:${d0.id}` }, actor);
  }
  return db.transaction(async (tx) => {
    const [d] = await tx.select().from(deliveries).where(eq(deliveries.id, input.deliveryId)).for("update");
    if (d.status === "delivered") return d;
    const dl = await tx.select().from(deliveryLines).where(eq(deliveryLines.deliveryId, d.id));
    for (const x of dl) {
      const [l] = await tx.select().from(orderLines).where(eq(orderLines.id, x.orderLineId)).for("update");
      if (l.kind === "stock" && l.locationId && l.variantId) {
        await consumeReserved(tx, { locationId: l.locationId, variantId: l.variantId, qty: x.qty, refType: "delivery", refId: d.id, unitCost: l.unitCost }, actor);
        await tx.update(orderLines).set({ reserved: l.reserved - x.qty, delivered: l.delivered + x.qty }).where(eq(orderLines.id, l.id));
      } else {
        await tx.update(orderLines).set({ delivered: l.delivered + x.qty }).where(eq(orderLines.id, l.id));
      }
    }
    const [upd] = await tx
      .update(deliveries)
      .set({ status: "delivered", deliveredAt: new Date(), receivedBy: input.receivedBy.trim().slice(0, 80), podPhotoId: input.photoId, podSignatureId: input.signatureId, collected, collectedMode: collected > 0 ? input.collectedMode ?? "" : "", podNote: (input.note ?? "").slice(0, 300) })
      .where(eq(deliveries.id, d.id))
      .returning();
    if (d.orderId) await refreshOrderStatus(tx, d.orderId);
    if (d.exchangeId) await tx.update(exchanges).set({ status: "picked_up" }).where(and(eq(exchanges.id, d.exchangeId), eq(exchanges.status, "approved")));
    if (d.ticketId) await tx.update(serviceTickets).set({ status: "in_progress" }).where(and(eq(serviceTickets.id, d.ticketId), ne(serviceTickets.status, "resolved")));
    return upd;
  });
}

export async function failDelivery(db: Executor, input: { deliveryId: string; reason: string }) {
  if (input.reason.trim().length < 3) throw new UserError("Give a reason (e.g. customer not at home).");
  const [d] = await db.select().from(deliveries).where(eq(deliveries.id, input.deliveryId));
  if (!d || !["scheduled", "dispatched"].includes(d.status)) throw new UserError("This trip cannot be marked failed.");
  // Stock stays reserved for the order; the items can be rescheduled.
  await db.update(deliveries).set({ status: "failed", failureReason: input.reason.trim().slice(0, 200) }).where(eq(deliveries.id, d.id));
}

export async function cancelDelivery(db: Executor, input: { deliveryId: string }) {
  const [d] = await db.select().from(deliveries).where(eq(deliveries.id, input.deliveryId));
  if (!d || d.status !== "scheduled") throw new UserError("Only scheduled trips can be cancelled.");
  await db.update(deliveries).set({ status: "cancelled" }).where(eq(deliveries.id, d.id));
}

export async function reassignDelivery(db: Executor, input: { deliveryId: string; scheduledDate: string; slot: string; vehicleId: string | null; driverId: string | null; crew: string[] }) {
  const ds = await getSetting(db, "delivery");
  if (!ds.slots.includes(input.slot)) throw new UserError("Choose a time slot from the list.");
  if (input.scheduledDate < todayIST()) throw new UserError("The date is in the past.");
  const [d] = await db.select().from(deliveries).where(eq(deliveries.id, input.deliveryId));
  if (!d || d.status !== "scheduled") throw new UserError("Only scheduled trips can be changed.");
  await db.update(deliveries).set({ scheduledDate: input.scheduledDate, slot: input.slot, vehicleId: input.vehicleId, driverId: input.driverId, crew: input.crew }).where(eq(deliveries.id, d.id));
}
