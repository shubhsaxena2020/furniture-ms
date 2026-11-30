import { and, eq, inArray, sql } from "drizzle-orm";
import { rowsOf, type Executor } from "@/db";
import { locations, materialMoves, materialStock, materials, productVariants, stock, stockMoves, transferLines, transfers } from "@/db/schema";
import { UserError } from "@/lib/errors";
import { type Actor, branchLite, nextDocNumber } from "./common";

/* ───────────── Finished goods ───────────── */

/**
 * Reserve `qty` units of a variant at a location for an order. One atomic UPDATE: it only succeeds
 * while free stock (on hand − reserved − display) covers the request, so the last unit can be
 * sold exactly once even under parallel orders. `fromDisplay` sells display pieces instead.
 */
export async function reserveStock(db: Executor, input: { locationId: string; variantId: string; qty: number; fromDisplay?: boolean }) {
  const res = input.fromDisplay
    ? await db.execute(sql`UPDATE stock SET display = display - ${input.qty}, reserved = reserved + ${input.qty}, updated_at = now()
        WHERE location_id = ${input.locationId} AND variant_id = ${input.variantId} AND display >= ${input.qty} RETURNING on_hand`)
    : await db.execute(sql`UPDATE stock SET reserved = reserved + ${input.qty}, updated_at = now()
        WHERE location_id = ${input.locationId} AND variant_id = ${input.variantId} AND on_hand - reserved - display >= ${input.qty} RETURNING on_hand`);
  if (rowsOf(res).length === 0) {
    const [s] = await db.select().from(stock).where(and(eq(stock.locationId, input.locationId), eq(stock.variantId, input.variantId)));
    const avail = s ? (input.fromDisplay ? s.display : s.onHand - s.reserved - s.display) : 0;
    throw new UserError(avail <= 0 ? `Out of stock${input.fromDisplay ? " (no display piece)" : ""} at this location.` : `Only ${avail} left at this location.`);
  }
}

/** Undo a reservation (order cancelled or line changed). Display pieces go back on display. */
export async function releaseStock(db: Executor, input: { locationId: string; variantId: string; qty: number; toDisplay?: boolean }) {
  await db.execute(sql`UPDATE stock SET reserved = reserved - ${input.qty}${input.toDisplay ? sql`, display = display + ${input.qty}` : sql``}, updated_at = now()
    WHERE location_id = ${input.locationId} AND variant_id = ${input.variantId}`);
}

/** Reserved units leave the building (delivered): on hand and reserved both drop. */
export async function consumeReserved(db: Executor, input: { locationId: string; variantId: string; qty: number; refType: string; refId: string; unitCost: number }, actor: Actor) {
  const res = await db.execute(sql`UPDATE stock SET on_hand = on_hand - ${input.qty}, reserved = reserved - ${input.qty}, updated_at = now()
    WHERE location_id = ${input.locationId} AND variant_id = ${input.variantId} AND reserved >= ${input.qty} RETURNING on_hand`);
  if (rowsOf(res).length === 0) throw new UserError("Reserved stock not found for this line.");
  await db.insert(stockMoves).values({ locationId: input.locationId, variantId: input.variantId, qty: -input.qty, kind: "sale", unitCost: input.unitCost, refType: input.refType, refId: input.refId, by: actor.userId });
}

/** Stock in (purchase, production, return, opening) with weighted-average cost on the variant. */
export async function addStock(
  db: Executor,
  input: { locationId: string; variantId: string; qty: number; unitCost?: number; kind: "opening" | "purchase" | "production" | "return" | "transfer_in" | "exchange_in"; refType?: string; refId?: string; note?: string; at?: Date },
  actor: Actor,
) {
  if (input.qty <= 0) throw new UserError("Quantity must be positive.");
  if (input.unitCost != null && input.kind !== "transfer_in" && input.kind !== "return") {
    const total = rowsOf<{ q: number }>(await db.execute(sql`SELECT coalesce(sum(on_hand),0)::int AS q FROM stock WHERE variant_id = ${input.variantId}`))[0]?.q ?? 0;
    const [v] = await db.select({ avgCost: productVariants.avgCost }).from(productVariants).where(eq(productVariants.id, input.variantId));
    const old = Math.max(0, Number(total));
    const avg = old + input.qty > 0 ? Math.round(((v?.avgCost ?? 0) * old + input.unitCost * input.qty) / (old + input.qty)) : input.unitCost;
    await db.update(productVariants).set({ avgCost: avg }).where(eq(productVariants.id, input.variantId));
  }
  await db.execute(sql`INSERT INTO stock (location_id, variant_id, on_hand) VALUES (${input.locationId}, ${input.variantId}, ${input.qty})
    ON CONFLICT (location_id, variant_id) DO UPDATE SET on_hand = stock.on_hand + ${input.qty}, updated_at = now()`);
  await db.insert(stockMoves).values({ locationId: input.locationId, variantId: input.variantId, qty: input.qty, kind: input.kind, unitCost: input.unitCost ?? 0, refType: input.refType ?? "", refId: input.refId ?? "", note: input.note ?? "", by: actor.userId, ...(input.at ? { at: input.at } : {}) });
}

/** Physical count / damage correction. Cannot take free stock below zero (reserved and display units are protected). */
export async function adjustStock(db: Executor, input: { locationId: string; variantId: string; delta: number; reason: string }, actor: Actor) {
  if (!input.delta) throw new UserError("Enter a non-zero change.");
  if (input.reason.trim().length < 3) throw new UserError("A reason is required.");
  if (input.delta > 0) {
    await db.execute(sql`INSERT INTO stock (location_id, variant_id, on_hand) VALUES (${input.locationId}, ${input.variantId}, ${input.delta})
      ON CONFLICT (location_id, variant_id) DO UPDATE SET on_hand = stock.on_hand + ${input.delta}, updated_at = now()`);
  } else {
    const res = await db.execute(sql`UPDATE stock SET on_hand = on_hand + ${input.delta}, updated_at = now()
      WHERE location_id = ${input.locationId} AND variant_id = ${input.variantId} AND on_hand - reserved - display >= ${-input.delta} RETURNING on_hand`);
    if (rowsOf(res).length === 0) throw new UserError("Not enough free stock to remove (reserved and display units are protected).");
  }
  await db.insert(stockMoves).values({ locationId: input.locationId, variantId: input.variantId, qty: input.delta, kind: "adjust", note: input.reason.trim().slice(0, 200), by: actor.userId });
}

/** Mark how many units at a showroom location are display pieces. */
export async function setDisplay(db: Executor, input: { locationId: string; variantId: string; display: number }) {
  if (input.display < 0) throw new UserError("Display count cannot be negative.");
  const res = await db.execute(sql`UPDATE stock SET display = ${input.display}, updated_at = now()
    WHERE location_id = ${input.locationId} AND variant_id = ${input.variantId} AND on_hand - reserved >= ${input.display} RETURNING on_hand`);
  if (rowsOf(res).length === 0) throw new UserError("Display pieces cannot exceed the free units at this location.");
}

/** Free units of each variant per sellable location (on hand − reserved − display). */
export async function availability(db: Executor, variantIds: string[]) {
  if (!variantIds.length) return [];
  return db
    .select({ variantId: stock.variantId, locationId: stock.locationId, onHand: stock.onHand, reserved: stock.reserved, display: stock.display, sellable: locations.sellable })
    .from(stock)
    .innerJoin(locations, eq(locations.id, stock.locationId))
    .where(and(inArray(stock.variantId, variantIds), eq(locations.active, true)));
}

/* ───────────── Transfers ───────────── */

export async function createTransfer(
  db: Executor,
  input: { fromLocationId: string; toLocationId: string; note: string; lines: { variantId?: string; materialId?: string; qty: number; display?: boolean }[] },
  actor: Actor,
) {
  if (input.fromLocationId === input.toLocationId) throw new UserError("Choose two different locations.");
  if (!input.lines.length) throw new UserError("Add at least one item.");
  return db.transaction(async (tx) => {
    const [from] = await tx.select().from(locations).where(eq(locations.id, input.fromLocationId));
    const [to] = await tx.select().from(locations).where(eq(locations.id, input.toLocationId));
    if (!from || !to) throw new UserError("Unknown location.");
    const b = await branchLite(tx, from.branchId);
    const number = await nextDocNumber(tx, "transfer", b);
    const [tr] = await tx.insert(transfers).values({ number, fromLocationId: from.id, toLocationId: to.id, note: input.note, createdBy: actor.userId }).returning();
    for (const l of input.lines) {
      if (!(l.qty > 0)) throw new UserError("Quantities must be positive.");
      if (l.variantId) {
        if (!Number.isInteger(l.qty)) throw new UserError("Products move in whole units.");
        const res = await tx.execute(sql`UPDATE stock SET on_hand = on_hand - ${l.qty}, updated_at = now()
          WHERE location_id = ${from.id} AND variant_id = ${l.variantId} AND on_hand - reserved - display >= ${l.qty} RETURNING on_hand`);
        if (rowsOf(res).length === 0) throw new UserError("Not enough free stock at the source location.");
        await tx.insert(stockMoves).values({ locationId: from.id, variantId: l.variantId, qty: -l.qty, kind: "transfer_out", refType: "transfer", refId: tr.id, by: actor.userId });
      } else if (l.materialId) {
        await issueMaterialRaw(tx, { locationId: from.id, materialId: l.materialId, qty: l.qty, allowNegative: false });
        await tx.insert(materialMoves).values({ locationId: from.id, materialId: l.materialId, qty: -l.qty, kind: "transfer_out", refType: "transfer", refId: tr.id, by: actor.userId });
      } else throw new UserError("Each line needs a product or a material.");
      await tx.insert(transferLines).values({ transferId: tr.id, variantId: l.variantId ?? null, materialId: l.materialId ?? null, qty: l.qty, display: Boolean(l.display) });
    }
    return tr;
  });
}

export async function receiveTransfer(db: Executor, input: { transferId: string }, actor: Actor) {
  return db.transaction(async (tx) => {
    const [tr] = await tx.select().from(transfers).where(eq(transfers.id, input.transferId)).for("update");
    if (!tr) throw new UserError("Transfer not found.");
    if (tr.status !== "in_transit") throw new UserError("This transfer was already received.");
    const lines = await tx.select().from(transferLines).where(eq(transferLines.transferId, tr.id));
    for (const l of lines) {
      if (l.variantId) {
        await addStock(tx, { locationId: tr.toLocationId, variantId: l.variantId, qty: l.qty, kind: "transfer_in", refType: "transfer", refId: tr.id }, actor);
        if (l.display) await tx.execute(sql`UPDATE stock SET display = display + ${l.qty} WHERE location_id = ${tr.toLocationId} AND variant_id = ${l.variantId}`);
      } else if (l.materialId) {
        await addMaterial(tx, { locationId: tr.toLocationId, materialId: l.materialId, qty: l.qty, kind: "transfer_in", refType: "transfer", refId: tr.id }, actor);
      }
    }
    await tx.update(transfers).set({ status: "received", receivedBy: actor.userId, receivedAt: new Date() }).where(eq(transfers.id, tr.id));
    return tr;
  });
}

/* ───────────── Raw materials ───────────── */

/**
 * Atomic material draw: `UPDATE … SET qty = qty − x WHERE qty ≥ x`. Two job cards drawing the last
 * sheets of ply cannot both succeed (race-tested). Negative stock only when the setting allows it.
 */
export async function issueMaterialRaw(db: Executor, input: { locationId: string; materialId: string; qty: number; allowNegative: boolean }) {
  if (input.allowNegative) {
    await db.execute(sql`INSERT INTO material_stock (location_id, material_id, qty) VALUES (${input.locationId}, ${input.materialId}, ${-input.qty})
      ON CONFLICT (location_id, material_id) DO UPDATE SET qty = material_stock.qty - ${input.qty}, updated_at = now()`);
    return;
  }
  const res = await db.execute(sql`UPDATE material_stock SET qty = qty - ${input.qty}, updated_at = now()
    WHERE location_id = ${input.locationId} AND material_id = ${input.materialId} AND qty >= ${input.qty} RETURNING qty`);
  if (rowsOf(res).length === 0) {
    const [m] = await db.select({ name: materials.name, unit: materials.unit }).from(materials).where(eq(materials.id, input.materialId));
    const [s] = await db.select().from(materialStock).where(and(eq(materialStock.locationId, input.locationId), eq(materialStock.materialId, input.materialId)));
    throw new UserError(`Not enough ${m?.name ?? "material"}: ${Number(s?.qty ?? 0)} ${m?.unit ?? ""} in store.`);
  }
}

export async function addMaterial(
  db: Executor,
  input: { locationId: string; materialId: string; qty: number; unitCost?: number; kind: "opening" | "purchase" | "return" | "adjust" | "transfer_in"; refType?: string; refId?: string; note?: string; at?: Date },
  actor: Actor,
) {
  if (input.unitCost != null && (input.kind === "purchase" || input.kind === "opening")) {
    const total = rowsOf<{ q: string | number }>(await db.execute(sql`SELECT coalesce(sum(qty),0) AS q FROM material_stock WHERE material_id = ${input.materialId}`))[0]?.q ?? 0;
    const [m] = await db.select({ avgCost: materials.avgCost }).from(materials).where(eq(materials.id, input.materialId));
    const old = Math.max(0, Number(total));
    const avg = old + input.qty > 0 ? Math.round(((m?.avgCost ?? 0) * old + input.unitCost * input.qty) / (old + input.qty)) : input.unitCost;
    await db.update(materials).set({ avgCost: avg }).where(eq(materials.id, input.materialId));
  }
  await db.execute(sql`INSERT INTO material_stock (location_id, material_id, qty) VALUES (${input.locationId}, ${input.materialId}, ${input.qty})
    ON CONFLICT (location_id, material_id) DO UPDATE SET qty = material_stock.qty + ${input.qty}, updated_at = now()`);
  await db.insert(materialMoves).values({ locationId: input.locationId, materialId: input.materialId, qty: input.qty, kind: input.kind, unitCost: input.unitCost ?? 0, refType: input.refType ?? "", refId: input.refId ?? "", note: input.note ?? "", by: actor.userId, ...(input.at ? { at: input.at } : {}) });
}

export async function adjustMaterial(db: Executor, input: { locationId: string; materialId: string; delta: number; reason: string }, actor: Actor) {
  if (!input.delta) throw new UserError("Enter a non-zero change.");
  if (input.reason.trim().length < 3) throw new UserError("A reason is required.");
  if (input.delta < 0) await issueMaterialRaw(db, { locationId: input.locationId, materialId: input.materialId, qty: -input.delta, allowNegative: false });
  else
    await db.execute(sql`INSERT INTO material_stock (location_id, material_id, qty) VALUES (${input.locationId}, ${input.materialId}, ${input.delta})
      ON CONFLICT (location_id, material_id) DO UPDATE SET qty = material_stock.qty + ${input.delta}, updated_at = now()`);
  await db.insert(materialMoves).values({ locationId: input.locationId, materialId: input.materialId, qty: input.delta, kind: "adjust", note: input.reason.trim().slice(0, 200), by: actor.userId });
}
