import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Executor } from "@/db";
import { bomLines, jobCards, jobLabour, jobMaterials, jobStageLog, materialMoves, materials, orderLines, orders, productVariants, products, users, type LineSpecs } from "@/db/schema";
import { bomFor, costOf, explodeBom, sizeFactor } from "@/lib/costing";
import { UserError } from "@/lib/errors";
import { getSetting } from "@/lib/settings";
import { todayIST } from "@/lib/time";
import { type Actor, branchLite, nextDocNumber } from "./common";
import { addMaterial, addStock, issueMaterialRaw } from "./stock";

/** Material plan + estimated cost for `qty` pieces of a product/variant, scaled for custom dimensions. */
export async function planFor(db: Executor, input: { productId: string; variantId?: string | null; qty: number; specs?: LineSpecs }) {
  const [p] = await db.select().from(products).where(eq(products.id, input.productId));
  if (!p) throw new UserError("Unknown product.");
  const all = await db.select().from(bomLines).where(eq(bomLines.productId, p.id));
  const lines = bomFor(all, input.variantId ?? null);
  let ref = null;
  if (input.variantId) [ref] = await db.select({ dims: productVariants.dims }).from(productVariants).where(eq(productVariants.id, input.variantId));
  if (!ref) [ref] = await db.select({ dims: productVariants.dims }).from(productVariants).where(eq(productVariants.productId, p.id)).limit(1);
  const factor = sizeFactor(input.specs?.l ? { l: input.specs.l, w: input.specs.w, h: input.specs.h } : null, ref?.dims ?? null);
  const need = explodeBom(lines, input.qty, factor);
  const mats = need.size ? await db.select().from(materials).where(inArray(materials.id, [...need.keys()])) : [];
  const ws = await getSetting(db, "workshop");
  const hours = Math.round(Number(p.labourHours) * input.qty * factor * 100) / 100;
  const cost = costOf({ materials: mats.map((m) => ({ qty: need.get(m.id) ?? 0, unitCost: m.avgCost })), labourHours: hours, labourRate: ws.defaultLabourRate, overheadPct: ws.overheadPct });
  return { product: p, factor, hours, need, materials: mats, cost };
}

/**
 * Job card for a made-to-order order line (or a stock production run). The BOM is exploded into
 * job_materials (required quantities incl. wastage) so issues can be checked against it.
 */
export async function createJobCard(
  db: Executor,
  input: { branchId: string; orderId?: string | null; orderLineId?: string | null; productId?: string | null; variantId?: string | null; title: string; specs: LineSpecs; qty: number; promisedDate?: string | null; priority?: "normal" | "urgent"; forStock?: boolean; stockLocationId?: string | null; assigneeId?: string | null },
  actor: Actor,
) {
  const ws = await getSetting(db, "workshop");
  const b = await branchLite(db, input.branchId);
  const number = await nextDocNumber(db, "job", b);
  let estHours = 0;
  let estMaterialCost = 0;
  let need = new Map<string, number>();
  if (input.productId) {
    const plan = await planFor(db, { productId: input.productId, variantId: input.variantId, qty: input.qty, specs: input.specs });
    estHours = plan.hours;
    estMaterialCost = plan.cost.material;
    need = plan.need;
  }
  const first = ws.stages[0].id;
  const [jc] = await db
    .insert(jobCards)
    .values({
      number,
      branchId: input.branchId,
      orderId: input.orderId ?? null,
      orderLineId: input.orderLineId ?? null,
      productId: input.productId ?? null,
      variantId: input.variantId ?? null,
      title: input.title.slice(0, 160),
      specs: input.specs,
      qty: input.qty,
      stage: first,
      priority: input.priority ?? "normal",
      promisedDate: input.promisedDate ?? null,
      estHours,
      estMaterialCost,
      supervisorId: actor.userId,
      assigneeId: input.assigneeId ?? null,
      forStock: Boolean(input.forStock),
      stockLocationId: input.stockLocationId ?? null,
    })
    .returning();
  if (need.size) await db.insert(jobMaterials).values([...need].map(([materialId, required]) => ({ jobCardId: jc.id, materialId, required })));
  await db.insert(jobStageLog).values({ jobCardId: jc.id, stage: first, by: actor.userId });
  if (input.orderLineId) await db.update(orderLines).set({ jobCardId: jc.id }).where(eq(orderLines.id, input.orderLineId));
  return jc;
}

/** Move a job card to another stage. Reaching the last stage completes it (and adds stock for production runs). */
export async function moveStage(db: Executor, input: { jobCardId: string; stage: string; allowSkip: boolean }, actor: Actor) {
  const ws = await getSetting(db, "workshop");
  const ids = ws.stages.map((s) => s.id);
  const to = ids.indexOf(input.stage);
  if (to < 0) throw new UserError("Unknown stage.");
  return db.transaction(async (tx) => {
    const [jc] = await tx.select().from(jobCards).where(eq(jobCards.id, input.jobCardId)).for("update");
    if (!jc) throw new UserError("Job card not found.");
    if (jc.status === "done" || jc.status === "cancelled") throw new UserError(`This job card is ${jc.status}.`);
    const from = ids.indexOf(jc.stage);
    if (to === from) return jc;
    if (to > from + 1 && !input.allowSkip) throw new UserError("Stages cannot be skipped. Ask the workshop supervisor.");
    const now = new Date();
    await tx.update(jobStageLog).set({ leftAt: now }).where(and(eq(jobStageLog.jobCardId, jc.id), isNull(jobStageLog.leftAt)));
    await tx.insert(jobStageLog).values({ jobCardId: jc.id, stage: input.stage, by: actor.userId, enteredAt: now });
    const done = to === ids.length - 1;
    const [upd] = await tx
      .update(jobCards)
      .set({ stage: input.stage, status: done ? "done" : "in_progress", startedAt: jc.startedAt ?? now, completedAt: done ? now : null, holdReason: "" })
      .where(eq(jobCards.id, jc.id))
      .returning();
    if (done && jc.forStock && jc.variantId && jc.stockLocationId) {
      const cost = await actualCost(tx, jc.id);
      await addStock(tx, { locationId: jc.stockLocationId, variantId: jc.variantId, qty: jc.qty, unitCost: Math.round(cost.total / Math.max(1, jc.qty)), kind: "production", refType: "job", refId: jc.id }, actor);
    }
    if (jc.orderId) await refreshOrderStatus(tx, jc.orderId);
    return upd;
  });
}

export async function holdJob(db: Executor, input: { jobCardId: string; hold: boolean; reason: string }) {
  const [jc] = await db.select().from(jobCards).where(eq(jobCards.id, input.jobCardId));
  if (!jc || jc.status === "done" || jc.status === "cancelled") throw new UserError("This job card cannot be changed.");
  if (input.hold && input.reason.trim().length < 3) throw new UserError("Give a reason for the hold.");
  await db.update(jobCards).set({ status: input.hold ? "on_hold" : jc.startedAt ? "in_progress" : "open", holdReason: input.hold ? input.reason.trim() : "" }).where(eq(jobCards.id, jc.id));
}

/** Issue material from a store to a job card (atomic, never below zero unless allowed in Settings). */
export async function issueToJob(db: Executor, input: { jobCardId: string; materialId: string; locationId: string; qty: number; note?: string }, actor: Actor) {
  if (!(input.qty > 0)) throw new UserError("Quantity must be positive.");
  const ws = await getSetting(db, "workshop");
  return db.transaction(async (tx) => {
    const [jc] = await tx.select({ id: jobCards.id, status: jobCards.status }).from(jobCards).where(eq(jobCards.id, input.jobCardId));
    if (!jc) throw new UserError("Job card not found.");
    if (jc.status === "done" || jc.status === "cancelled") throw new UserError(`This job card is ${jc.status}.`);
    await issueMaterialRaw(tx, { locationId: input.locationId, materialId: input.materialId, qty: input.qty, allowNegative: ws.allowNegativeMaterial });
    const [m] = await tx.select({ avgCost: materials.avgCost }).from(materials).where(eq(materials.id, input.materialId));
    await tx.insert(materialMoves).values({ locationId: input.locationId, materialId: input.materialId, qty: -input.qty, kind: "issue", unitCost: m?.avgCost ?? 0, refType: "job", refId: jc.id, note: input.note ?? "", by: actor.userId });
    await tx.execute(sql`INSERT INTO job_materials (job_card_id, material_id, required, issued) VALUES (${jc.id}, ${input.materialId}, 0, ${input.qty})
      ON CONFLICT (job_card_id, material_id) DO UPDATE SET issued = job_materials.issued + ${input.qty}`);
  });
}

/** Return unused material from a job card to a store. */
export async function returnFromJob(db: Executor, input: { jobCardId: string; materialId: string; locationId: string; qty: number }, actor: Actor) {
  if (!(input.qty > 0)) throw new UserError("Quantity must be positive.");
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(jobMaterials).where(and(eq(jobMaterials.jobCardId, input.jobCardId), eq(jobMaterials.materialId, input.materialId))).for("update");
    if (!row || Number(row.issued) < input.qty) throw new UserError("You cannot return more than was issued.");
    const [m] = await tx.select({ avgCost: materials.avgCost }).from(materials).where(eq(materials.id, input.materialId));
    await addMaterial(tx, { locationId: input.locationId, materialId: input.materialId, qty: input.qty, kind: "return", unitCost: m?.avgCost ?? 0, refType: "job", refId: input.jobCardId }, actor);
    await tx.update(jobMaterials).set({ issued: Number(row.issued) - input.qty }).where(eq(jobMaterials.id, row.id));
  });
}

export async function logLabour(db: Executor, input: { jobCardId: string; userId: string; hours: number; workDate?: string; note?: string }) {
  if (!(input.hours > 0 && input.hours <= 16)) throw new UserError("Hours must be between 0 and 16.");
  const [jc] = await db.select().from(jobCards).where(eq(jobCards.id, input.jobCardId));
  if (!jc) throw new UserError("Job card not found.");
  if (jc.status === "cancelled") throw new UserError("This job card is cancelled.");
  const [u] = await db.select({ rate: users.labourRate }).from(users).where(eq(users.id, input.userId));
  const ws = await getSetting(db, "workshop");
  const rate = u?.rate || ws.defaultLabourRate;
  await db.insert(jobLabour).values({ jobCardId: jc.id, userId: input.userId, workDate: input.workDate ?? todayIST(), hours: input.hours, rate, amount: Math.round(rate * input.hours), stage: jc.stage, note: (input.note ?? "").slice(0, 200) });
}

/** Actual cost so far: issued materials at moving-average cost + logged labour + overhead. */
export async function actualCost(db: Executor, jobCardId: string) {
  const mats = await db.select({ qty: jobMaterials.issued, unitCost: materials.avgCost }).from(jobMaterials).innerJoin(materials, eq(materials.id, jobMaterials.materialId)).where(eq(jobMaterials.jobCardId, jobCardId));
  const lab = await db.select({ amount: jobLabour.amount, hours: jobLabour.hours }).from(jobLabour).where(eq(jobLabour.jobCardId, jobCardId));
  const ws = await getSetting(db, "workshop");
  const material = Math.round(mats.reduce((s, m) => s + Number(m.qty) * m.unitCost, 0));
  const labour = lab.reduce((s, l) => s + l.amount, 0);
  const overhead = Math.round(((material + labour) * ws.overheadPct) / 100);
  return { material, labour, overhead, total: material + labour + overhead, hours: lab.reduce((s, l) => s + Number(l.hours), 0) };
}

/**
 * Order status from its lines: delivered → partly delivered → in production (open job cards) →
 * ready (all stock reserved and custom pieces done) → confirmed.
 */
export async function refreshOrderStatus(db: Executor, orderId: string) {
  const [o] = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, orderId));
  if (!o || o.status === "cancelled" || o.status === "closed") return;
  const lines = await db.select().from(orderLines).where(eq(orderLines.orderId, orderId)).orderBy(asc(orderLines.sort));
  const goods = lines.filter((l) => l.kind !== "service");
  const jobIds = goods.map((l) => l.jobCardId).filter((x): x is string => Boolean(x));
  const jobs = jobIds.length ? await db.select({ id: jobCards.id, status: jobCards.status }).from(jobCards).where(inArray(jobCards.id, jobIds)) : [];
  const allDelivered = goods.length > 0 && goods.every((l) => l.delivered >= l.qty);
  const someDelivered = goods.some((l) => l.delivered > 0);
  const openJobs = jobs.some((j) => j.status !== "done" && j.status !== "cancelled");
  const status = allDelivered ? "delivered" : someDelivered ? "partly_delivered" : openJobs ? "in_production" : "ready";
  await db.update(orders).set({ status, ...(allDelivered ? { deliveredAt: new Date() } : {}) }).where(eq(orders.id, orderId));
}
