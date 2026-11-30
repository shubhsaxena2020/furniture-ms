"use server";

import bcrypt from "bcryptjs";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { apiKeys, API_SCOPES, commissionPayouts, ROLES, users, vehicles, type ApiScope } from "@/db/schema";
import { act, paise } from "@/lib/act";
import { UserError, formObject, type ActionState } from "@/lib/action";
import { invalidateSessionCache } from "@/lib/auth";
import { normalizePhone } from "@/lib/phone";
import { DEFAULT_SETTINGS, getSetting, saveSetting, SETTINGS_SCHEMAS, type SettingKey } from "@/lib/settings";
import { newApiKey } from "@/lib/sign";
import { isUniqueViolation } from "@/server/common";
import { addProductImage, removeProductImage, saveBom, saveCategory, saveProduct, saveVariant } from "@/server/catalogue";
import { approveExchange, createTicket, disposeExchange, proposeExchange, updateTicket } from "@/server/backoffice";
import { opBranch } from "@/lib/branch";
import { customers, exchanges, serviceTickets } from "@/db/schema";

const uuid = z.string().uuid();

/* ───────────── Catalogue ───────────── */

export async function saveProductAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("catalogue.edit", async ({ db, log }) => {
    const o = formObject(fd);
    const specs = String(o.specs ?? "")
      .split("\n")
      .map((l) => l.split(":"))
      .filter((p) => p.length >= 2)
      .map(([k, ...v]) => ({ k: k.trim(), v: v.join(":").trim() }));
    const v = z
      .object({ id: uuid.optional().or(z.literal("")), code: z.string().trim().toUpperCase(), name: z.string().trim().min(2).max(120), categoryId: uuid, kind: z.enum(["stock", "made_to_order", "both"]), description: z.string().max(2000).default(""), hsn: z.string().trim(), taxRateBp: z.coerce.number().int(), warrantyMonths: z.coerce.number().int().min(0).max(240), leadDays: z.coerce.number().int().min(0).max(180), labourHours: z.coerce.number().min(0).max(500), tags: z.string().max(200).default("") })
      .parse(o);
    const p = await saveProduct(db, { ...v, id: v.id || undefined, specs, published: o.published === "on", active: o.active !== "off" });
    await log(v.id ? "product.update" : "product.create", "product", p.id, { code: p.code });
    return { ok: true, message: "Product saved.", data: { id: p.id } };
  }, ["/catalogue"]);
}

export async function saveVariantAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("catalogue.edit", async ({ db, log }) => {
    const o = formObject(fd);
    const v = z.object({ id: uuid.optional().or(z.literal("")), productId: uuid, sku: z.string().trim().toUpperCase(), name: z.string().trim().min(1).max(80) }).parse(o);
    const num = (x: string | undefined) => (x && Number(x) > 0 ? Number(x) : 0);
    const dims = num(o.l) && num(o.w) ? { l: num(o.l), w: num(o.w), h: num(o.h), unit: "in" as const } : null;
    const r = await saveVariant(db, {
      id: v.id || undefined,
      productId: v.productId,
      sku: v.sku,
      name: v.name,
      options: Object.fromEntries((["size", "wood", "finish", "fabric", "colour"] as const).map((k) => [k, (o[k] ?? "").trim()]).filter(([, x]) => x)),
      price: paise(o.price, "price"),
      mrp: paise(o.mrp, "MRP"),
      dims,
      weightKg: o.weightKg ? Number(o.weightKg) : null,
      active: o.active !== "off",
    });
    await log("variant.save", "variant", r.id, { sku: r.sku, price: r.price });
    return { ok: true, message: "Variant saved." };
  }, ["/catalogue"]);
}

export async function saveBomAction(payload: { productId: string; lines: { materialId: string; variantId: string | null; qty: number; wastageBp: number; note?: string }[] }): Promise<ActionState> {
  return act("bom.edit", async ({ db, log }) => {
    await saveBom(db, payload);
    await log("bom.save", "product", payload.productId, { lines: payload.lines.length });
    return { ok: true, message: "Bill of materials saved." };
  }, ["/catalogue"]);
}

export async function productImageAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("catalogue.edit", async ({ db, log }) => {
    const productId = uuid.parse(fd.get("productId"));
    const fileId = uuid.parse(fd.get("fileId"));
    if (fd.get("remove") === "1") await removeProductImage(db, { productId, fileId });
    else await addProductImage(db, { productId, fileId });
    await log("product.image", "product", productId);
    return { ok: true, message: fd.get("remove") === "1" ? "Photo removed." : "Photo added." };
  }, ["/catalogue"]);
}

export async function saveCategoryAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("catalogue.edit", async ({ db, log }) => {
    const v = z.object({ id: uuid.optional().or(z.literal("")), name: z.string().trim().min(2).max(60), hsn: z.string().regex(/^\d{4,8}$/, "4-8 digits"), taxRateBp: z.coerce.number().int().min(0).max(2800), warrantyMonths: z.coerce.number().int().min(0).max(240), sort: z.coerce.number().int().default(0) }).parse(formObject(fd));
    await saveCategory(db, { ...v, id: v.id || undefined });
    await log("category.save", "category", v.id || "new");
    return { ok: true, message: "Category saved." };
  }, ["/catalogue", "/settings"]);
}

/* ───────────── Staff ───────────── */

const StaffSchema = z.object({
  id: uuid.optional().or(z.literal("")),
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email").optional().or(z.literal("")),
  phone: z.string().trim().optional().default(""),
  role: z.enum(ROLES),
  branchId: uuid.optional().or(z.literal("")),
  commissionPct: z.coerce.number().min(0).max(20).default(0),
  labourRate: z.string().optional().default(""),
  password: z.string().max(100).optional().default(""),
  active: z.string().optional(),
});

export async function saveStaffAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("staff.manage", async ({ db, user, log }) => {
    const v = StaffSchema.parse(formObject(fd));
    const phone = v.phone ? normalizePhone(v.phone) : null;
    if (v.phone && !phone) throw new UserError("Enter a valid mobile number.");
    if (!v.email && !phone) throw new UserError("Give an email or a mobile number to sign in with.");
    if (!v.id && v.password.length < 8) throw new UserError("Set a password of at least 8 characters.");
    if (v.password && v.password.length < 8) throw new UserError("Password: at least 8 characters.");
    if (v.id === user.id && (v.role !== "owner" || v.active !== "on")) throw new UserError("You cannot remove your own owner access.");
    const vals = { name: v.name, email: v.email || null, phone, role: v.role, branchId: v.branchId || null, commissionBp: Math.round(v.commissionPct * 100), labourRate: paise(v.labourRate, "labour rate"), active: v.active === "on" };
    try {
      if (v.id) {
        const [cur] = await db.select().from(users).where(eq(users.id, v.id));
        if (!cur) throw new UserError("Staff member not found.");
        const bump = v.password || cur.role !== v.role || !vals.active;
        await db.update(users).set({ ...vals, ...(v.password ? { passwordHash: await bcrypt.hash(v.password, 10), failedLogins: 0, lockedUntil: null } : {}), ...(bump ? { sessionVersion: cur.sessionVersion + 1 } : {}) }).where(eq(users.id, v.id));
        invalidateSessionCache({ userId: v.id });
        await log("staff.update", "user", v.id, { role: v.role, passwordReset: Boolean(v.password) });
      } else {
        const [u] = await db.insert(users).values({ ...vals, passwordHash: await bcrypt.hash(v.password, 10) }).returning({ id: users.id });
        await log("staff.create", "user", u.id, { role: v.role });
      }
    } catch (e) {
      if (isUniqueViolation(e)) throw new UserError("Another staff member uses this email or mobile number.");
      throw e;
    }
    return { ok: true, message: "Staff saved." };
  }, ["/staff"]);
}

export async function payCommissionAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("commissions.pay", async ({ db, user, log }) => {
    const v = z.object({ userId: uuid, month: z.string().regex(/^\d{4}-\d{2}$/), amount: z.string() }).parse(formObject(fd));
    try {
      await db.insert(commissionPayouts).values({ userId: v.userId, month: v.month, amount: paise(v.amount), paidBy: user.id, note: String(fd.get("note") ?? "") });
    } catch (e) {
      if (isUniqueViolation(e)) throw new UserError("Commission for this month was already paid.");
      throw e;
    }
    await log("commission.pay", "user", v.userId, { month: v.month });
    return { ok: true, message: "Commission marked paid." };
  }, ["/staff"]);
}

export async function saveVehicleAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("settings.manage", async ({ db, user, log }) => {
    const v = z.object({ id: uuid.optional().or(z.literal("")), name: z.string().trim().min(2).max(60), regNo: z.string().trim().toUpperCase().regex(/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/, "Like UP78AB1234"), capacityNote: z.string().max(120).default(""), active: z.string().optional() }).parse(formObject(fd));
    if (v.id) await db.update(vehicles).set({ name: v.name, regNo: v.regNo, capacityNote: v.capacityNote, active: v.active === "on" }).where(eq(vehicles.id, v.id));
    else await db.insert(vehicles).values({ branchId: await opBranch(db, user), name: v.name, regNo: v.regNo, capacityNote: v.capacityNote });
    await log("vehicle.save", "vehicle", v.id || "new");
    return { ok: true, message: "Vehicle saved." };
  }, ["/settings", "/deliveries"]);
}

/* ───────────── Settings ───────────── */

/** Saves one settings section from a JSON payload (the settings page builds it from the form). */
export async function saveSettingsAction(key: SettingKey, value: unknown): Promise<ActionState> {
  return act("settings.manage", async ({ db, log }) => {
    if (!(key in SETTINGS_SCHEMAS)) throw new UserError("Unknown settings section.");
    const parsed = SETTINGS_SCHEMAS[key].parse(value);
    await saveSetting(db, key, parsed as never);
    await log("settings.save", "settings", key, { fields: Object.keys(parsed as object).slice(0, 20) });
    return { ok: true, message: "Settings saved." };
  }, ["/settings", "/", "/dashboard"]);
}

export async function resetSettingsAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("settings.manage", async ({ db, log }) => {
    const key = z.enum(Object.keys(SETTINGS_SCHEMAS) as [SettingKey, ...SettingKey[]]).parse(fd.get("key"));
    await saveSetting(db, key, DEFAULT_SETTINGS[key] as never);
    await log("settings.reset", "settings", key);
    return { ok: true, message: "Defaults restored." };
  }, ["/settings"]);
}

/* ───────────── API keys ───────────── */

export async function createApiKeyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("api.manage", async ({ db, user, log }) => {
    const name = z.string().trim().min(2, "Name the key (e.g. Website production)").max(60).parse(fd.get("name"));
    const scopes = API_SCOPES.filter((s) => fd.get(`scope_${s}`) === "on") as ApiScope[];
    if (!scopes.length) throw new UserError("Choose at least one scope.");
    const k = newApiKey();
    const [row] = await db.insert(apiKeys).values({ name, prefix: k.prefix, hash: k.hash, scopes, createdBy: user.id }).returning({ id: apiKeys.id });
    await log("api_key.create", "api_key", row.id, { scopes });
    return { ok: true, message: "Key created. Copy it now: it will not be shown again.", data: { key: k.key } };
  }, ["/developers"]);
}

export async function revokeApiKeyAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("api.manage", async ({ db, log }) => {
    const id = uuid.parse(fd.get("id"));
    await db.update(apiKeys).set({ active: false, revokedAt: new Date() }).where(eq(apiKeys.id, id));
    await log("api_key.revoke", "api_key", id);
    return { ok: true, message: "Key revoked." };
  }, ["/developers"]);
}

/* ───────────── Service tickets & exchange ───────────── */

export async function createTicketAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("service.manage", async ({ db, user, actor, log }) => {
    const v = z.object({ customerId: uuid, orderLineId: uuid.optional().or(z.literal("")), item: z.string().max(160).optional().default(""), issueType: z.string().min(2).max(60), description: z.string().max(1000), priority: z.enum(["low", "normal", "high"]).default("normal"), photoId: uuid.optional().or(z.literal("")) }).parse(formObject(fd));
    const t = await createTicket(db, { branchId: await opBranch(db, user), customerId: v.customerId, orderLineId: v.orderLineId || null, item: v.item, issueType: v.issueType, description: v.description, priority: v.priority, photoIds: v.photoId ? [v.photoId] : [] }, actor);
    await log("ticket.create", "ticket", t.id, { inWarranty: t.inWarranty });
    return { ok: true, message: `Ticket ${t.number} opened (${t.inWarranty ? "in warranty" : "out of warranty"}).`, data: { id: t.id } };
  }, ["/service"]);
}

export async function updateTicketAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("service.manage", async ({ db, log }) => {
    const v = z.object({ id: uuid, status: z.enum(["open", "scheduled", "in_progress", "resolved", "closed", "rejected"]), assignedTo: uuid.optional().or(z.literal("")), resolution: z.string().max(1000).optional(), charge: z.string().optional().default("") }).parse(formObject(fd));
    await updateTicket(db, { ticketId: v.id, status: v.status, assignedTo: v.assignedTo || null, resolution: v.resolution, charge: paise(v.charge) });
    await log("ticket.update", "ticket", v.id, { status: v.status });
    return { ok: true, message: "Ticket updated." };
  }, ["/service"]);
}

export async function proposeExchangeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("exchange.propose", async ({ db, user, actor, log }) => {
    const v = z.object({ customerId: uuid, orderId: uuid.optional().or(z.literal("")), item: z.string().max(160), category: z.string().max(40).default("furniture"), condition: z.enum(["good", "fair", "poor"]), ageYears: z.coerce.number().int().min(0).max(80), offered: z.string(), notes: z.string().max(500).optional().default(""), photoId: uuid.optional().or(z.literal("")) }).parse(formObject(fd));
    const ex = await proposeExchange(db, { branchId: await opBranch(db, user), customerId: v.customerId, orderId: v.orderId || null, item: v.item, category: v.category, condition: v.condition, ageYears: v.ageYears, offered: paise(v.offered), notes: v.notes, photoIds: v.photoId ? [v.photoId] : [] }, actor);
    await log("exchange.propose", "exchange", ex.id);
    return { ok: true, message: `Exchange ${ex.number} proposed. The owner approves the value.` };
  }, ["/exchange", "/orders"]);
}

export async function approveExchangeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("exchange.approve", async ({ db, actor, log }) => {
    const id = uuid.parse(fd.get("id"));
    await approveExchange(db, { exchangeId: id, approvedValue: paise(fd.get("approved"), "approved value") }, actor);
    await log("exchange.approve", "exchange", id);
    return { ok: true, message: "Approved." };
  }, ["/exchange", "/orders"]);
}

export async function disposeExchangeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("exchange.dispose", async ({ db, log }) => {
    const id = uuid.parse(fd.get("id"));
    const status = z.enum(["refurbishing", "resold", "scrapped", "donated", "cancelled"]).parse(fd.get("status"));
    await disposeExchange(db, { exchangeId: id, status, disposalValue: paise(fd.get("value"), "value") || undefined });
    await log("exchange.dispose", "exchange", id, { status });
    return { ok: true, message: "Updated." };
  }, ["/exchange"]);
}

/** Used by the ticket/exchange forms to look up a customer by mobile. */
export async function findCustomerAction(phone: string): Promise<ActionState> {
  return act("customers.view", async ({ db }) => {
    const p = normalizePhone(phone);
    if (!p) throw new UserError("Enter a 10-digit mobile number.");
    const [c] = await db.select({ id: customers.id, name: customers.name, phone: customers.phone }).from(customers).where(eq(customers.phone, p));
    if (!c) throw new UserError("No customer with this number.");
    return { ok: true, data: c };
  });
}

export async function setLinkedOrderAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return act("exchange.propose", async ({ db }) => {
    const id = uuid.parse(fd.get("id"));
    const orderId = uuid.parse(fd.get("orderId"));
    const [ex] = await db.select().from(exchanges).where(eq(exchanges.id, id));
    if (!ex || ex.paymentId) throw new UserError("Cannot relink this exchange.");
    await db.update(exchanges).set({ orderId }).where(eq(exchanges.id, id));
    return { ok: true, message: "Linked." };
  }, ["/exchange"]);
}

export async function ticketChargeInfo(id: string) {
  return act("service.view", async ({ db }) => {
    const [t] = await db.select().from(serviceTickets).where(eq(serviceTickets.id, id));
    return { ok: true, data: t };
  });
}

export async function settingsSnapshot(key: SettingKey) {
  return act("settings.manage", async ({ db }) => ({ ok: true, data: await getSetting(db, key) }));
}
