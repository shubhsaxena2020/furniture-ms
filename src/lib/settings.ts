import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Executor } from "@/db";
import { settings } from "@/db/schema";
import { isValidVpa } from "./upi";

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #7c2d12");
const list = z.array(z.string().trim().min(1).max(60)).min(1).max(40);
const slotRe = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;

/** Every business-specific value lives here, so one build can be white-labelled for any furniture business. */
export const SETTINGS_SCHEMAS = {
  brand: z.object({
    name: z.string().trim().min(2).max(80),
    shortName: z.string().trim().min(1).max(24),
    tagline: z.string().max(120),
    legalName: z.string().max(120),
    primaryColor: hex,
    accentColor: hex,
    phone: z.string().max(20),
    email: z.string().max(120),
    website: z.string().max(200),
  }),
  billing: z.object({
    gstScheme: z.enum(["regular", "composition"]),
    defaultPriceMode: z.enum(["inclusive", "exclusive"]),
    roundOff: z.boolean(),
    upiPayeeName: z.string().max(50),
    upiId: z.string().trim().max(80).refine((v) => !v || isValidVpa(v), "Enter a UPI ID like name@okaxis"),
    invoiceTerms: z.string().max(1200),
    bankDetails: z.string().max(400),
  }),
  sales: z.object({
    quoteValidityDays: z.number().int().min(1).max(90),
    maxDiscountPctSales: z.number().int().min(0).max(60),
    minAdvancePctCustom: z.number().int().min(0).max(100),
    minAdvancePctStock: z.number().int().min(0).max(100),
    quoteTerms: z.string().max(1500),
    commissionBasis: z.enum(["delivered", "paid"]),
  }),
  workshop: z.object({
    stages: z.array(z.object({ id: z.string().regex(/^[a-z0-9_]{1,24}$/), name: z.string().min(1).max(40), days: z.number().min(0).max(60) })).min(2).max(15),
    defaultLabourRate: z.number().int().min(0).max(1_000_000),
    overheadPct: z.number().int().min(0).max(100),
    allowNegativeMaterial: z.boolean(),
  }),
  delivery: z.object({
    slots: z.array(z.string().regex(slotRe, "Use HH:MM-HH:MM")).min(1).max(8),
    ewayThreshold: z.number().int().min(0).max(100_000_000),
    requireEway: z.boolean(),
    requireFullPayment: z.boolean(),
    maxStopsPerVehicle: z.number().int().min(1).max(30),
  }),
  pricing: z.object({
    marginRules: z.array(z.object({ category: z.string().max(60), targetPct: z.number().min(0).max(300), floorPct: z.number().min(0).max(300) })).min(1).max(40),
    markdownLadder: z.array(z.object({ days: z.number().int().min(1).max(2000), pct: z.number().int().min(0).max(80) })).min(1).max(10),
    displayExtraPct: z.number().int().min(0).max(50),
    deadStockDays: z.number().int().min(30).max(1000),
  }),
  seasons: z.object({
    // Seasonal priors per month (1.0 = average); used when history is thin.
    monthIndex: z.array(z.number().min(0.1).max(5)).length(12),
    festivals: z.array(z.object({ name: z.string().min(1).max(40), month: z.number().int().min(1).max(12), note: z.string().max(120) })).max(20),
  }),
  finance: z.object({
    partners: z.array(z.object({ name: z.string().min(1).max(40), subventionBp: z.number().int().min(0).max(3000), tenures: z.string().max(40) })).max(10),
  }),
  lists: z.object({
    issueTypes: list,
    lostReasons: list,
    cancelReasons: list,
    woods: list,
    finishes: list,
    fabrics: list,
    holdReasons: list,
  }),
  templates: z.object({
    followUp: z.string().max(600),
    quoteShare: z.string().max(600),
    invoiceShare: z.string().max(600),
    deliveryScheduled: z.string().max(600),
    paymentReminder: z.string().max(600),
    serviceUpdate: z.string().max(600),
  }),
  api: z.object({
    webhookUrl: z.string().max(300).refine((v) => !v || /^https:\/\//.test(v), "Must start with https://"),
    publishZeroStock: z.boolean(),
  }),
  ai: z.object({ enabled: z.boolean() }),
} as const;

export type SettingKey = keyof typeof SETTINGS_SCHEMAS;
export type SettingValue<K extends SettingKey> = z.infer<(typeof SETTINGS_SCHEMAS)[K]>;

export const DEFAULT_SETTINGS: { [K in SettingKey]: SettingValue<K> } = {
  brand: {
    name: "Darukala Furniture",
    shortName: "Darukala",
    tagline: "Solid wood, made in Kanpur (DEMO brand)",
    legalName: "Darukala Furnishers (DEMO legal name)",
    primaryColor: "#7c2d12",
    accentColor: "#0f766e",
    phone: "9000000000",
    email: "",
    website: "",
  },
  billing: {
    gstScheme: "regular",
    defaultPriceMode: "inclusive",
    roundOff: true,
    upiPayeeName: "Darukala Furniture",
    upiId: "darukala.demo@okaxis",
    invoiceTerms: "Goods once delivered will not be taken back except under warranty. Warranty covers manufacturing defects only, not misuse, moisture or termite damage after delivery. Subject to Kanpur jurisdiction.",
    bankDetails: "DEMO BANK · A/c 000000000000 · IFSC DEMO0000000",
  },
  sales: {
    quoteValidityDays: 15,
    maxDiscountPctSales: 10,
    minAdvancePctCustom: 50,
    minAdvancePctStock: 10,
    quoteTerms: "Prices include GST unless stated. 50% advance to start made-to-order work, balance before delivery. Delivery and installation free within Kanpur city limits. Timber prices are valid for the quote validity period only.",
    commissionBasis: "delivered",
  },
  workshop: {
    stages: [
      { id: "design", name: "Design approved", days: 1 },
      { id: "cutting", name: "Cutting", days: 1 },
      { id: "frame", name: "Frame / carcass", days: 3 },
      { id: "joinery", name: "Joinery & carving", days: 2 },
      { id: "sanding", name: "Sanding", days: 1 },
      { id: "polish", name: "Polish / finish", days: 3 },
      { id: "upholstery", name: "Upholstery", days: 2 },
      { id: "qc", name: "Quality check", days: 1 },
      { id: "ready", name: "Ready for dispatch", days: 0 },
    ],
    defaultLabourRate: 12500,
    overheadPct: 12,
    allowNegativeMaterial: false,
  },
  delivery: {
    slots: ["09:00-12:00", "12:00-15:00", "15:00-18:00", "18:00-20:00"],
    ewayThreshold: 5_000_000,
    requireEway: true,
    requireFullPayment: false,
    maxStopsPerVehicle: 6,
  },
  pricing: {
    marginRules: [
      { category: "*", targetPct: 45, floorPct: 18 },
      { category: "sofas", targetPct: 50, floorPct: 20 },
      { category: "beds", targetPct: 45, floorPct: 18 },
      { category: "wardrobes", targetPct: 40, floorPct: 15 },
      { category: "dining", targetPct: 45, floorPct: 18 },
      { category: "office-chairs", targetPct: 35, floorPct: 12 },
      { category: "mattresses", targetPct: 30, floorPct: 10 },
      { category: "decor", targetPct: 80, floorPct: 25 },
      { category: "custom", targetPct: 40, floorPct: 15 },
    ],
    markdownLadder: [
      { days: 90, pct: 5 },
      { days: 150, pct: 10 },
      { days: 240, pct: 18 },
      { days: 365, pct: 25 },
    ],
    displayExtraPct: 5,
    deadStockDays: 120,
  },
  seasons: {
    // Jan … Dec: North India wedding seasons (Nov-Feb, Apr-May), Diwali/Dhanteras (Oct-Nov), slow monsoon and Pitru Paksha.
    monthIndex: [1.15, 1.2, 0.95, 1.05, 1.1, 0.8, 0.7, 0.75, 0.7, 1.25, 1.4, 1.1],
    festivals: [
      { name: "Wedding season (winter)", month: 11, note: "Bedroom sets, sofas, dining; book production 4-6 weeks ahead" },
      { name: "Dhanteras / Diwali", month: 10, note: "Auspicious purchases; offers and exchange campaigns" },
      { name: "Akshaya Tritiya", month: 5, note: "Wedding season (summer) peak" },
      { name: "Monsoon", month: 7, note: "Slow; moisture risk for solid wood, push mattresses and office chairs" },
      { name: "Pitru Paksha", month: 9, note: "New purchases traditionally avoided; plan maintenance and stock counts" },
    ],
  },
  finance: {
    partners: [
      { name: "Bajaj Finserv (EMI Network)", subventionBp: 400, tenures: "3,6,9,12" },
      { name: "HDB Financial", subventionBp: 350, tenures: "6,9,12" },
      { name: "Card EMI (POS)", subventionBp: 300, tenures: "3,6,9,12" },
    ],
  },
  lists: {
    issueTypes: ["Wobbly / loose joint", "Drawer or channel problem", "Hinge / handle broken", "Polish peeling or marks", "Fabric tear or pilling", "Mattress sagging", "Termite", "Crack in wood", "Installation issue", "Other"],
    lostReasons: ["Price too high", "Bought elsewhere", "Delivery time too long", "Design not liked", "Postponed purchase", "Not reachable", "Other"],
    cancelReasons: ["Customer changed mind", "Price dispute", "Delivery delay", "Duplicate order", "Payment not received", "Other"],
    woods: ["Sheesham (Indian rosewood)", "Mango wood", "Teak (Sagwan)", "Rubberwood", "Engineered wood", "BWP plywood", "MR plywood"],
    finishes: ["Natural (Teak) PU", "Honey PU", "Walnut PU", "Melamine matte", "Duco white", "Laminate (code)", "Distressed"],
    fabrics: ["Velvet", "Linen look", "Leatherette", "Jute", "Chenille", "Customer's own fabric"],
    holdReasons: ["Waiting for customer approval", "Material shortage", "Payment pending", "Design change", "Carpenter on leave"],
  },
  templates: {
    followUp: "Namaste {name} ji, {brand} se {staff}. Aapne {interest} dekha tha. Naye designs aur offer ke liye aaj showroom aaiye ya yahin reply kijiye.",
    quoteShare: "Hi {name}, here is your quotation {number} from {brand} for {amount}, valid till {valid}: {link}",
    invoiceShare: "Hi {name}, thank you for shopping at {brand}. Your invoice {number} for {amount}: {link}",
    deliveryScheduled: "Hi {name}, your {brand} order {number} is scheduled for delivery on {date} between {slot}. Our team will call before arriving.",
    paymentReminder: "Hi {name}, a balance of {amount} is due on your {brand} order {number}. UPI: {upi}. Thank you!",
    serviceUpdate: "Hi {name}, your service request {number} with {brand} is now {status}. {note}",
  },
  api: { webhookUrl: "", publishZeroStock: true },
  ai: { enabled: true },
};

const cache = new Map<SettingKey, { value: unknown; until: number }>();
const TTL = 30_000;

export async function getSetting<K extends SettingKey>(db: Executor, key: K): Promise<SettingValue<K>> {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value as SettingValue<K>;
  const [row] = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  const def = DEFAULT_SETTINGS[key];
  const value = (row ? (Array.isArray(def) ? row.value : { ...(def as object), ...(row.value as object) }) : def) as SettingValue<K>;
  cache.set(key, { value, until: Date.now() + TTL });
  return value;
}

export async function getSettings<K extends SettingKey>(db: Executor, keys: K[]): Promise<{ [P in K]: SettingValue<P> }> {
  const values = await Promise.all(keys.map((k) => getSetting(db, k)));
  return Object.fromEntries(keys.map((k, i) => [k, values[i]])) as { [P in K]: SettingValue<P> };
}

export async function saveSetting<K extends SettingKey>(db: Executor, key: K, value: SettingValue<K>) {
  const parsed = SETTINGS_SCHEMAS[key].parse(value);
  await db
    .insert(settings)
    .values({ key, value: parsed })
    .onConflictDoUpdate({ target: settings.key, set: { value: parsed, updatedAt: new Date() } });
  cache.delete(key);
}

export function clearSettingsCache() {
  cache.clear();
}
