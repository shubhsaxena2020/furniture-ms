import { sql } from "drizzle-orm";
import { boolean, check, customType, date, index, integer, jsonb, numeric, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/**
 * Conventions: money is integer paise; GST rates are basis points (1800 = 18%); product stock is
 * whole units; material quantities are numeric(14,3) in the material's unit; calendar dates are
 * IST `date` strings (YYYY-MM-DD); instants are timestamptz.
 * Every table has RLS enabled with no policies, so Supabase's auto-generated Data API (anon /
 * authenticated roles) cannot read anything. The app connects as the database owner.
 */
const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const qty = (name: string) => numeric(name, { precision: 14, scale: 3, mode: "number" });
const money = (name: string) => integer(name).notNull().default(0);
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

export const ROLES = ["owner", "sales", "workshop", "carpenter", "delivery", "accounts", "inventory"] as const;
export type Role = (typeof ROLES)[number];
export const LOCATION_KINDS = ["showroom", "godown", "workshop"] as const;
export const PRODUCT_KINDS = ["stock", "made_to_order", "both"] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];
export const MATERIAL_KINDS = ["timber", "plywood", "board", "laminate", "veneer", "hardware", "foam", "fabric", "polish", "adhesive", "packing", "other"] as const;
export const MATERIAL_UNITS = ["cft", "sheet", "sqft", "m", "pc", "pair", "set", "l", "kg"] as const;
export const LEAD_SOURCES = ["walk_in", "phone", "website", "instagram", "whatsapp", "referral", "justdial", "other"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];
export const LEAD_STAGES = ["new", "contacted", "visited", "quoted", "negotiation", "won", "lost"] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];
export const LINE_KINDS = ["stock", "custom", "service"] as const;
export type LineKind = (typeof LINE_KINDS)[number];
export const QUOTE_STATUSES = ["draft", "sent", "accepted", "rejected", "expired", "superseded", "converted"] as const;
export const ORDER_STATUSES = ["confirmed", "in_production", "ready", "partly_delivered", "delivered", "closed", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const ORDER_SOURCES = ["showroom", "phone", "website", "instagram", "api"] as const;
export const PAY_MODES = ["cash", "upi", "card", "bank", "cheque", "finance", "exchange"] as const;
export type PayMode = (typeof PAY_MODES)[number];
export const JOB_STATUSES = ["open", "in_progress", "on_hold", "done", "cancelled"] as const;
export const DELIVERY_KINDS = ["delivery", "installation", "pickup", "service_visit"] as const;
export const DELIVERY_STATUSES = ["scheduled", "dispatched", "delivered", "failed", "cancelled"] as const;
export const TICKET_STATUSES = ["open", "scheduled", "in_progress", "resolved", "closed", "rejected"] as const;
export const EXCHANGE_STATUSES = ["proposed", "approved", "picked_up", "refurbishing", "resold", "scrapped", "donated", "cancelled"] as const;

export const branches = pgTable("branches", {
  id: id(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["showroom", "workshop", "both"] }).notNull().default("showroom"),
  address: text("address").notNull().default(""),
  city: text("city").notNull().default(""),
  stateCode: text("state_code").notNull().default("09"),
  pincode: text("pincode").notNull().default(""),
  gstin: text("gstin").notNull().default(""),
  phone: text("phone").notNull().default(""),
  invoicePrefix: text("invoice_prefix").notNull(),
  upiId: text("upi_id").notNull().default(""),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("branches_code_uq").on(t.code)]).enableRLS();

export const locations = pgTable("locations", {
  id: id(),
  branchId: uuid("branch_id").notNull().references(() => branches.id),
  code: text("code").notNull(),
  name: text("name").notNull(),
  kind: text("kind", { enum: LOCATION_KINDS }).notNull(),
  sellable: boolean("sellable").notNull().default(true),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("locations_code_uq").on(t.code), index("locations_branch_idx").on(t.branchId)]).enableRLS();

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

export const counters = pgTable("counters", {
  key: text("key").primaryKey(),
  value: integer("value").notNull().default(0),
}).enableRLS();

export const users = pgTable("users", {
  id: id(),
  name: text("name").notNull(),
  email: text("email"),
  phone: text("phone"),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ROLES }).notNull(),
  branchId: uuid("branch_id").references(() => branches.id),
  active: boolean("active").notNull().default(true),
  commissionBp: integer("commission_bp").notNull().default(0),
  labourRate: integer("labour_rate").notNull().default(0),
  sessionVersion: integer("session_version").notNull().default(1),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("users_email_uq").on(sql`lower(${t.email})`).where(sql`${t.email} is not null`),
  uniqueIndex("users_phone_uq").on(t.phone).where(sql`${t.phone} is not null`),
]).enableRLS();

export const userSessions = pgTable("user_sessions", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id),
  ip: text("ip").notNull().default(""),
  userAgent: text("user_agent").notNull().default(""),
  createdAt: createdAt(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (t) => [index("user_sessions_user_idx").on(t.userId)]).enableRLS();

export const files = pgTable("files", {
  id: id(),
  kind: text("kind", { enum: ["product", "pod_photo", "signature", "ticket", "exchange", "job"] }).notNull(),
  mime: text("mime").notNull(),
  bytes: bytea("bytes").notNull(),
  size: integer("size").notNull(),
  refType: text("ref_type").notNull().default(""),
  refId: text("ref_id").notNull().default(""),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("files_ref_idx").on(t.refType, t.refId)]).enableRLS();

/* ───────────── Catalogue ───────────── */

export const categories = pgTable("categories", {
  id: id(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  parentId: uuid("parent_id"),
  hsn: text("hsn").notNull().default("9403"),
  taxRateBp: integer("tax_rate_bp").notNull().default(1800),
  warrantyMonths: integer("warranty_months").notNull().default(12),
  sort: integer("sort").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("categories_slug_uq").on(t.slug)]).enableRLS();

export const products = pgTable("products", {
  id: id(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  categoryId: uuid("category_id").notNull().references(() => categories.id),
  kind: text("kind", { enum: PRODUCT_KINDS }).notNull().default("stock"),
  description: text("description").notNull().default(""),
  specs: jsonb("specs").$type<{ k: string; v: string }[]>().notNull().default([]),
  hsn: text("hsn").notNull().default("9403"),
  taxRateBp: integer("tax_rate_bp").notNull().default(1800),
  warrantyMonths: integer("warranty_months").notNull().default(12),
  leadDays: integer("lead_days").notNull().default(0),
  labourHours: numeric("labour_hours", { precision: 8, scale: 2, mode: "number" }).notNull().default(0),
  imageIds: jsonb("image_ids").$type<string[]>().notNull().default([]),
  tags: text("tags").notNull().default(""),
  published: boolean("published").notNull().default(true),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("products_code_uq").on(t.code), uniqueIndex("products_slug_uq").on(t.slug), index("products_cat_idx").on(t.categoryId)]).enableRLS();

export type VariantOptions = { size?: string; wood?: string; finish?: string; fabric?: string; colour?: string };
export type Dims = { l: number; w: number; h: number; unit: "in" | "mm" | "cm" };

export const productVariants = pgTable("product_variants", {
  id: id(),
  productId: uuid("product_id").notNull().references(() => products.id),
  sku: text("sku").notNull(),
  name: text("name").notNull(),
  options: jsonb("options").$type<VariantOptions>().notNull().default({}),
  price: money("price"),
  mrp: money("mrp"),
  avgCost: money("avg_cost"),
  dims: jsonb("dims").$type<Dims | null>(),
  weightKg: numeric("weight_kg", { precision: 8, scale: 2, mode: "number" }),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("variants_sku_uq").on(t.sku), index("variants_product_idx").on(t.productId)]).enableRLS();

export const suppliers = pgTable("suppliers", {
  id: id(),
  name: text("name").notNull(),
  phone: text("phone").notNull().default(""),
  gstin: text("gstin").notNull().default(""),
  stateCode: text("state_code").notNull().default("09"),
  address: text("address").notNull().default(""),
  kind: text("kind", { enum: ["material", "finished", "both"] }).notNull().default("material"),
  termsDays: integer("terms_days").notNull().default(30),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}).enableRLS();

export const materials = pgTable("materials", {
  id: id(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  kind: text("kind", { enum: MATERIAL_KINDS }).notNull(),
  unit: text("unit", { enum: MATERIAL_UNITS }).notNull(),
  avgCost: money("avg_cost"),
  reorderLevel: qty("reorder_level").notNull().default(0),
  hsn: text("hsn").notNull().default(""),
  taxRateBp: integer("tax_rate_bp").notNull().default(1800),
  supplierId: uuid("supplier_id").references(() => suppliers.id),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("materials_code_uq").on(t.code)]).enableRLS();

export const bomLines = pgTable("bom_lines", {
  id: id(),
  productId: uuid("product_id").notNull().references(() => products.id),
  variantId: uuid("variant_id").references(() => productVariants.id),
  materialId: uuid("material_id").notNull().references(() => materials.id),
  qty: qty("qty").notNull(),
  wastageBp: integer("wastage_bp").notNull().default(0),
  note: text("note").notNull().default(""),
}, (t) => [index("bom_product_idx").on(t.productId)]).enableRLS();

/* ───────────── Stock ───────────── */

export const stock = pgTable("stock", {
  locationId: uuid("location_id").notNull().references(() => locations.id),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id),
  onHand: integer("on_hand").notNull().default(0),
  reserved: integer("reserved").notNull().default(0),
  display: integer("display").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.locationId, t.variantId] }),
  index("stock_variant_idx").on(t.variantId),
  check("stock_nonneg", sql`${t.onHand} >= 0 and ${t.reserved} >= 0 and ${t.display} >= 0 and ${t.reserved} + ${t.display} <= ${t.onHand}`),
]).enableRLS();

export const stockMoves = pgTable("stock_moves", {
  id: id(),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  variantId: uuid("variant_id").notNull().references(() => productVariants.id),
  qty: integer("qty").notNull(),
  kind: text("kind", { enum: ["opening", "purchase", "sale", "return", "transfer_out", "transfer_in", "adjust", "production", "exchange_in"] }).notNull(),
  unitCost: money("unit_cost"),
  refType: text("ref_type").notNull().default(""),
  refId: text("ref_id").notNull().default(""),
  note: text("note").notNull().default(""),
  by: uuid("by").references(() => users.id),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("stock_moves_variant_idx").on(t.variantId, t.at), index("stock_moves_loc_idx").on(t.locationId, t.at)]).enableRLS();

export const materialStock = pgTable("material_stock", {
  locationId: uuid("location_id").notNull().references(() => locations.id),
  materialId: uuid("material_id").notNull().references(() => materials.id),
  qty: qty("qty").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.locationId, t.materialId] })]).enableRLS();

export const materialMoves = pgTable("material_moves", {
  id: id(),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  materialId: uuid("material_id").notNull().references(() => materials.id),
  qty: qty("qty").notNull(),
  kind: text("kind", { enum: ["opening", "purchase", "issue", "return", "adjust", "transfer_out", "transfer_in"] }).notNull(),
  unitCost: money("unit_cost"),
  refType: text("ref_type").notNull().default(""),
  refId: text("ref_id").notNull().default(""),
  note: text("note").notNull().default(""),
  by: uuid("by").references(() => users.id),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("material_moves_mat_idx").on(t.materialId, t.at)]).enableRLS();

export const transfers = pgTable("transfers", {
  id: id(),
  number: text("number").notNull(),
  fromLocationId: uuid("from_location_id").notNull().references(() => locations.id),
  toLocationId: uuid("to_location_id").notNull().references(() => locations.id),
  status: text("status", { enum: ["in_transit", "received", "cancelled"] }).notNull().default("in_transit"),
  note: text("note").notNull().default(""),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  receivedBy: uuid("received_by").references(() => users.id),
  receivedAt: timestamp("received_at", { withTimezone: true }),
}, (t) => [uniqueIndex("transfers_number_uq").on(t.number)]).enableRLS();

export const transferLines = pgTable("transfer_lines", {
  id: id(),
  transferId: uuid("transfer_id").notNull().references(() => transfers.id),
  variantId: uuid("variant_id").references(() => productVariants.id),
  materialId: uuid("material_id").references(() => materials.id),
  qty: qty("qty").notNull(),
  display: boolean("display").notNull().default(false),
}, (t) => [index("transfer_lines_tr_idx").on(t.transferId)]).enableRLS();

/* ───────────── Customers & leads ───────────── */

export const customers = pgTable("customers", {
  id: id(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  altPhone: text("alt_phone").notNull().default(""),
  email: text("email").notNull().default(""),
  address: text("address").notNull().default(""),
  city: text("city").notNull().default(""),
  pincode: text("pincode").notNull().default(""),
  stateCode: text("state_code").notNull().default("09"),
  gstin: text("gstin").notNull().default(""),
  source: text("source", { enum: LEAD_SOURCES }).notNull().default("walk_in"),
  tags: text("tags").notNull().default(""),
  notes: text("notes").notNull().default(""),
  marketingOk: boolean("marketing_ok").notNull().default(false),
  occasionDate: date("occasion_date"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("customers_phone_uq").on(t.phone), uniqueIndex("customers_code_uq").on(t.code)]).enableRLS();

export const leads = pgTable("leads", {
  id: id(),
  branchId: uuid("branch_id").notNull().references(() => branches.id),
  customerId: uuid("customer_id").references(() => customers.id),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  source: text("source", { enum: LEAD_SOURCES }).notNull(),
  interest: text("interest").notNull().default(""),
  categoryId: uuid("category_id").references(() => categories.id),
  budget: money("budget"),
  neededBy: date("needed_by"),
  stage: text("stage", { enum: LEAD_STAGES }).notNull().default("new"),
  ownerId: uuid("owner_id").references(() => users.id),
  nextFollowUpAt: timestamp("next_follow_up_at", { withTimezone: true }),
  lastContactAt: timestamp("last_contact_at", { withTimezone: true }),
  lostReason: text("lost_reason").notNull().default(""),
  score: integer("score").notNull().default(0),
  notes: text("notes").notNull().default(""),
  externalRef: text("external_ref"),
  createdAt: createdAt(),
}, (t) => [index("leads_stage_idx").on(t.stage), index("leads_owner_idx").on(t.ownerId), index("leads_phone_idx").on(t.phone)]).enableRLS();

export const leadActivities = pgTable("lead_activities", {
  id: id(),
  leadId: uuid("lead_id").notNull().references(() => leads.id),
  kind: text("kind", { enum: ["call", "whatsapp", "visit", "note", "quote", "status"] }).notNull(),
  note: text("note").notNull().default(""),
  outcome: text("outcome").notNull().default(""),
  by: uuid("by").references(() => users.id),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("lead_activities_lead_idx").on(t.leadId)]).enableRLS();

/* ───────────── Quotes, orders, money ───────────── */

export type LineSpecs = { l?: number; w?: number; h?: number; unit?: string; wood?: string; finish?: string; fabric?: string; hardware?: string; notes?: string; size?: string };

export const quotes = pgTable("quotes", {
  id: id(),
  number: text("number").notNull(),
  revision: integer("revision").notNull().default(1),
  rootId: uuid("root_id"),
  branchId: uuid("branch_id").notNull().references(() => branches.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  leadId: uuid("lead_id").references(() => leads.id),
  salespersonId: uuid("salesperson_id").references(() => users.id),
  status: text("status", { enum: QUOTE_STATUSES }).notNull().default("draft"),
  validUntil: date("valid_until").notNull(),
  priceMode: text("price_mode", { enum: ["inclusive", "exclusive"] }).notNull().default("inclusive"),
  subtotal: money("subtotal"),
  discount: money("discount"),
  taxable: money("taxable"),
  taxTotal: money("tax_total"),
  total: money("total"),
  terms: text("terms").notNull().default(""),
  notes: text("notes").notNull().default(""),
  orderId: uuid("order_id"),
  createdAt: createdAt(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
}, (t) => [uniqueIndex("quotes_number_uq").on(t.number), index("quotes_customer_idx").on(t.customerId), index("quotes_created_idx").on(t.createdAt)]).enableRLS();

export const quoteLines = pgTable("quote_lines", {
  id: id(),
  quoteId: uuid("quote_id").notNull().references(() => quotes.id),
  sort: integer("sort").notNull().default(0),
  kind: text("kind", { enum: LINE_KINDS }).notNull(),
  productId: uuid("product_id").references(() => products.id),
  variantId: uuid("variant_id").references(() => productVariants.id),
  description: text("description").notNull(),
  specs: jsonb("specs").$type<LineSpecs>().notNull().default({}),
  qty: integer("qty").notNull(),
  unitPrice: money("unit_price"),
  discount: money("discount"),
  hsn: text("hsn").notNull().default(""),
  taxRateBp: integer("tax_rate_bp").notNull().default(1800),
  taxable: money("taxable"),
  tax: money("tax"),
  amount: money("amount"),
  estCost: money("est_cost"),
}, (t) => [index("quote_lines_quote_idx").on(t.quoteId)]).enableRLS();

export const orders = pgTable("orders", {
  id: id(),
  number: text("number").notNull(),
  branchId: uuid("branch_id").notNull().references(() => branches.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  quoteId: uuid("quote_id"),
  salespersonId: uuid("salesperson_id").references(() => users.id),
  source: text("source", { enum: ORDER_SOURCES }).notNull().default("showroom"),
  externalRef: text("external_ref"),
  status: text("status", { enum: ORDER_STATUSES }).notNull().default("confirmed"),
  orderDate: date("order_date").notNull(),
  promisedDate: date("promised_date"),
  priceMode: text("price_mode", { enum: ["inclusive", "exclusive"] }).notNull().default("inclusive"),
  subtotal: money("subtotal"),
  discount: money("discount"),
  taxable: money("taxable"),
  taxTotal: money("tax_total"),
  total: money("total"),
  paid: money("paid"),
  placeOfSupply: text("place_of_supply").notNull().default("09"),
  deliveryAddress: text("delivery_address").notNull().default(""),
  deliveryPincode: text("delivery_pincode").notNull().default(""),
  notes: text("notes").notNull().default(""),
  cancelledReason: text("cancelled_reason").notNull().default(""),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
}, (t) => [
  uniqueIndex("orders_number_uq").on(t.number),
  uniqueIndex("orders_external_uq").on(t.source, t.externalRef).where(sql`${t.externalRef} is not null`),
  index("orders_customer_idx").on(t.customerId),
  index("orders_date_idx").on(t.orderDate),
  index("orders_status_idx").on(t.status),
  check("orders_paid_le_total", sql`${t.paid} >= 0 and ${t.paid} <= ${t.total}`),
]).enableRLS();

export const orderLines = pgTable("order_lines", {
  id: id(),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  sort: integer("sort").notNull().default(0),
  kind: text("kind", { enum: LINE_KINDS }).notNull(),
  productId: uuid("product_id").references(() => products.id),
  variantId: uuid("variant_id").references(() => productVariants.id),
  description: text("description").notNull(),
  specs: jsonb("specs").$type<LineSpecs>().notNull().default({}),
  qty: integer("qty").notNull(),
  unitPrice: money("unit_price"),
  discount: money("discount"),
  hsn: text("hsn").notNull().default(""),
  taxRateBp: integer("tax_rate_bp").notNull().default(1800),
  taxable: money("taxable"),
  tax: money("tax"),
  amount: money("amount"),
  locationId: uuid("location_id").references(() => locations.id),
  fromDisplay: boolean("from_display").notNull().default(false),
  reserved: integer("reserved").notNull().default(0),
  delivered: integer("delivered").notNull().default(0),
  unitCost: money("unit_cost"),
  jobCardId: uuid("job_card_id"),
}, (t) => [index("order_lines_order_idx").on(t.orderId), index("order_lines_variant_idx").on(t.variantId)]).enableRLS();

export const payments = pgTable("payments", {
  id: id(),
  number: text("number").notNull(),
  branchId: uuid("branch_id").notNull().references(() => branches.id),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  kind: text("kind", { enum: ["advance", "balance", "refund"] }).notNull(),
  mode: text("mode", { enum: PAY_MODES }).notNull(),
  amount: integer("amount").notNull(),
  reference: text("reference").notNull().default(""),
  idemKey: text("idem_key").notNull(),
  deliveryId: uuid("delivery_id"),
  note: text("note").notNull().default(""),
  by: uuid("by").references(() => users.id),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("payments_idem_uq").on(t.idemKey), uniqueIndex("payments_number_uq").on(t.number), index("payments_order_idx").on(t.orderId), index("payments_at_idx").on(t.at), check("payments_amount_pos", sql`${t.amount} > 0`)]).enableRLS();

export const financeCases = pgTable("finance_cases", {
  id: id(),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  partner: text("partner").notNull(),
  loanRef: text("loan_ref").notNull().default(""),
  financed: money("financed"),
  downPayment: money("down_payment"),
  subventionBp: integer("subvention_bp").notNull().default(0),
  tenureMonths: integer("tenure_months").notNull().default(6),
  status: text("status", { enum: ["applied", "approved", "disbursed", "rejected"] }).notNull().default("applied"),
  expectedOn: date("expected_on"),
  disbursedAmount: money("disbursed_amount"),
  disbursedAt: timestamp("disbursed_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("finance_order_idx").on(t.orderId)]).enableRLS();

export type InvoiceLine = { description: string; hsn: string; qty: number; unitPrice: number; discount: number; taxable: number; rateBp: number; cgst: number; sgst: number; igst: number; amount: number };
export type HsnRow = { hsn: string; rateBp: number; qty: number; taxable: number; cgst: number; sgst: number; igst: number };

export const invoices = pgTable("invoices", {
  id: id(),
  number: text("number").notNull(),
  branchId: uuid("branch_id").notNull().references(() => branches.id),
  orderId: uuid("order_id").notNull().references(() => orders.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  invoiceDate: date("invoice_date").notNull(),
  kind: text("kind", { enum: ["tax_invoice", "bill_of_supply"] }).notNull().default("tax_invoice"),
  buyerName: text("buyer_name").notNull(),
  buyerGstin: text("buyer_gstin").notNull().default(""),
  buyerAddress: text("buyer_address").notNull().default(""),
  placeOfSupply: text("place_of_supply").notNull(),
  intra: boolean("intra").notNull().default(true),
  lines: jsonb("lines").$type<InvoiceLine[]>().notNull(),
  hsnSummary: jsonb("hsn_summary").$type<HsnRow[]>().notNull(),
  taxable: money("taxable"),
  cgst: money("cgst"),
  sgst: money("sgst"),
  igst: money("igst"),
  roundOff: integer("round_off").notNull().default(0),
  total: money("total"),
  ewayRequired: boolean("eway_required").notNull().default(false),
  ewayNo: text("eway_no").notNull().default(""),
  ewayDate: date("eway_date"),
  ewayValidUntil: date("eway_valid_until"),
  vehicleNo: text("vehicle_no").notNull().default(""),
  distanceKm: integer("distance_km").notNull().default(0),
  status: text("status", { enum: ["issued", "cancelled"] }).notNull().default("issued"),
  cancelReason: text("cancel_reason").notNull().default(""),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("invoices_number_uq").on(t.number),
  uniqueIndex("invoices_order_issued_uq").on(t.orderId).where(sql`${t.status} = 'issued'`),
  index("invoices_date_idx").on(t.invoiceDate),
]).enableRLS();

/* ───────────── Workshop ───────────── */

export const jobCards = pgTable("job_cards", {
  id: id(),
  number: text("number").notNull(),
  branchId: uuid("branch_id").notNull().references(() => branches.id),
  orderId: uuid("order_id").references(() => orders.id),
  orderLineId: uuid("order_line_id").references(() => orderLines.id),
  productId: uuid("product_id").references(() => products.id),
  variantId: uuid("variant_id").references(() => productVariants.id),
  title: text("title").notNull(),
  specs: jsonb("specs").$type<LineSpecs>().notNull().default({}),
  qty: integer("qty").notNull().default(1),
  stage: text("stage").notNull(),
  status: text("status", { enum: JOB_STATUSES }).notNull().default("open"),
  priority: text("priority", { enum: ["normal", "urgent"] }).notNull().default("normal"),
  promisedDate: date("promised_date"),
  estHours: numeric("est_hours", { precision: 8, scale: 2, mode: "number" }).notNull().default(0),
  estMaterialCost: money("est_material_cost"),
  supervisorId: uuid("supervisor_id").references(() => users.id),
  assigneeId: uuid("assignee_id").references(() => users.id),
  forStock: boolean("for_stock").notNull().default(false),
  stockLocationId: uuid("stock_location_id").references(() => locations.id),
  holdReason: text("hold_reason").notNull().default(""),
  startedAt: timestamp("started_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("job_cards_number_uq").on(t.number), uniqueIndex("job_cards_line_uq").on(t.orderLineId).where(sql`${t.orderLineId} is not null and ${t.status} <> 'cancelled'`), index("job_cards_status_idx").on(t.status)]).enableRLS();

export const jobStageLog = pgTable("job_stage_log", {
  id: id(),
  jobCardId: uuid("job_card_id").notNull().references(() => jobCards.id),
  stage: text("stage").notNull(),
  enteredAt: timestamp("entered_at", { withTimezone: true }).notNull().defaultNow(),
  leftAt: timestamp("left_at", { withTimezone: true }),
  by: uuid("by").references(() => users.id),
}, (t) => [index("job_stage_log_job_idx").on(t.jobCardId)]).enableRLS();

export const jobMaterials = pgTable("job_materials", {
  id: id(),
  jobCardId: uuid("job_card_id").notNull().references(() => jobCards.id),
  materialId: uuid("material_id").notNull().references(() => materials.id),
  required: qty("required").notNull().default(0),
  issued: qty("issued").notNull().default(0),
}, (t) => [uniqueIndex("job_materials_uq").on(t.jobCardId, t.materialId)]).enableRLS();

export const jobLabour = pgTable("job_labour", {
  id: id(),
  jobCardId: uuid("job_card_id").notNull().references(() => jobCards.id),
  userId: uuid("user_id").notNull().references(() => users.id),
  workDate: date("work_date").notNull(),
  hours: numeric("hours", { precision: 6, scale: 2, mode: "number" }).notNull(),
  rate: money("rate"),
  amount: money("amount"),
  stage: text("stage").notNull().default(""),
  note: text("note").notNull().default(""),
  createdAt: createdAt(),
}, (t) => [index("job_labour_job_idx").on(t.jobCardId), index("job_labour_user_idx").on(t.userId, t.workDate)]).enableRLS();

/* ───────────── Delivery ───────────── */

export const vehicles = pgTable("vehicles", {
  id: id(),
  branchId: uuid("branch_id").notNull().references(() => branches.id),
  name: text("name").notNull(),
  regNo: text("reg_no").notNull(),
  capacityNote: text("capacity_note").notNull().default(""),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}).enableRLS();

export const deliveries = pgTable("deliveries", {
  id: id(),
  number: text("number").notNull(),
  branchId: uuid("branch_id").notNull().references(() => branches.id),
  orderId: uuid("order_id").references(() => orders.id),
  ticketId: uuid("ticket_id"),
  exchangeId: uuid("exchange_id"),
  kind: text("kind", { enum: DELIVERY_KINDS }).notNull().default("delivery"),
  scheduledDate: date("scheduled_date").notNull(),
  slot: text("slot").notNull(),
  vehicleId: uuid("vehicle_id").references(() => vehicles.id),
  driverId: uuid("driver_id").references(() => users.id),
  crew: jsonb("crew").$type<string[]>().notNull().default([]),
  address: text("address").notNull().default(""),
  pincode: text("pincode").notNull().default(""),
  contactName: text("contact_name").notNull().default(""),
  contactPhone: text("contact_phone").notNull().default(""),
  status: text("status", { enum: DELIVERY_STATUSES }).notNull().default("scheduled"),
  collectAmount: money("collect_amount"),
  collected: money("collected"),
  collectedMode: text("collected_mode").notNull().default(""),
  ewayNo: text("eway_no").notNull().default(""),
  podPhotoId: uuid("pod_photo_id"),
  podSignatureId: uuid("pod_signature_id"),
  receivedBy: text("received_by").notNull().default(""),
  podNote: text("pod_note").notNull().default(""),
  dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  failureReason: text("failure_reason").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("deliveries_number_uq").on(t.number), index("deliveries_date_idx").on(t.scheduledDate), index("deliveries_order_idx").on(t.orderId)]).enableRLS();

export const deliveryLines = pgTable("delivery_lines", {
  id: id(),
  deliveryId: uuid("delivery_id").notNull().references(() => deliveries.id),
  orderLineId: uuid("order_line_id").notNull().references(() => orderLines.id),
  qty: integer("qty").notNull(),
}, (t) => [index("delivery_lines_del_idx").on(t.deliveryId)]).enableRLS();

/* ───────────── Purchases ───────────── */

export const purchases = pgTable("purchases", {
  id: id(),
  number: text("number").notNull(),
  branchId: uuid("branch_id").notNull().references(() => branches.id),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
  locationId: uuid("location_id").notNull().references(() => locations.id),
  status: text("status", { enum: ["ordered", "partly_received", "received", "cancelled"] }).notNull().default("ordered"),
  orderDate: date("order_date").notNull(),
  expectedDate: date("expected_date"),
  supplierInvoice: text("supplier_invoice").notNull().default(""),
  subtotal: money("subtotal"),
  tax: money("tax"),
  total: money("total"),
  receivedValue: money("received_value"),
  note: text("note").notNull().default(""),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("purchases_number_uq").on(t.number), index("purchases_supplier_idx").on(t.supplierId)]).enableRLS();

export const purchaseLines = pgTable("purchase_lines", {
  id: id(),
  purchaseId: uuid("purchase_id").notNull().references(() => purchases.id),
  materialId: uuid("material_id").references(() => materials.id),
  variantId: uuid("variant_id").references(() => productVariants.id),
  qty: qty("qty").notNull(),
  received: qty("received").notNull().default(0),
  unitCost: money("unit_cost"),
  taxRateBp: integer("tax_rate_bp").notNull().default(1800),
}, (t) => [index("purchase_lines_p_idx").on(t.purchaseId)]).enableRLS();

export const supplierPayments = pgTable("supplier_payments", {
  id: id(),
  supplierId: uuid("supplier_id").notNull().references(() => suppliers.id),
  amount: integer("amount").notNull(),
  mode: text("mode").notNull(),
  reference: text("reference").notNull().default(""),
  note: text("note").notNull().default(""),
  by: uuid("by").references(() => users.id),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("supplier_payments_s_idx").on(t.supplierId)]).enableRLS();

/* ───────────── After-sales ───────────── */

export const serviceTickets = pgTable("service_tickets", {
  id: id(),
  number: text("number").notNull(),
  branchId: uuid("branch_id").notNull().references(() => branches.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  orderId: uuid("order_id").references(() => orders.id),
  orderLineId: uuid("order_line_id").references(() => orderLines.id),
  item: text("item").notNull(),
  issueType: text("issue_type").notNull(),
  description: text("description").notNull().default(""),
  photoIds: jsonb("photo_ids").$type<string[]>().notNull().default([]),
  inWarranty: boolean("in_warranty").notNull().default(false),
  warrantyUntil: date("warranty_until"),
  status: text("status", { enum: TICKET_STATUSES }).notNull().default("open"),
  priority: text("priority", { enum: ["low", "normal", "high"] }).notNull().default("normal"),
  assignedTo: uuid("assigned_to").references(() => users.id),
  visitDate: date("visit_date"),
  resolution: text("resolution").notNull().default(""),
  charge: money("charge"),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
}, (t) => [uniqueIndex("tickets_number_uq").on(t.number), index("tickets_status_idx").on(t.status)]).enableRLS();

export const exchanges = pgTable("exchanges", {
  id: id(),
  number: text("number").notNull(),
  branchId: uuid("branch_id").notNull().references(() => branches.id),
  customerId: uuid("customer_id").notNull().references(() => customers.id),
  orderId: uuid("order_id").references(() => orders.id),
  item: text("item").notNull(),
  category: text("category").notNull().default(""),
  condition: text("condition", { enum: ["good", "fair", "poor"] }).notNull(),
  ageYears: integer("age_years").notNull().default(0),
  photoIds: jsonb("photo_ids").$type<string[]>().notNull().default([]),
  offered: money("offered"),
  approvedValue: money("approved_value"),
  approvedBy: uuid("approved_by").references(() => users.id),
  status: text("status", { enum: EXCHANGE_STATUSES }).notNull().default("proposed"),
  pickupDeliveryId: uuid("pickup_delivery_id"),
  paymentId: uuid("payment_id"),
  disposalValue: money("disposal_value"),
  disposedAt: timestamp("disposed_at", { withTimezone: true }),
  notes: text("notes").notNull().default(""),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("exchanges_number_uq").on(t.number)]).enableRLS();

export const commissionPayouts = pgTable("commission_payouts", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id),
  month: text("month").notNull(),
  amount: integer("amount").notNull(),
  note: text("note").notNull().default(""),
  paidBy: uuid("paid_by").references(() => users.id),
  paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("commission_payouts_uq").on(t.userId, t.month)]).enableRLS();

/* ───────────── API, audit, AI ───────────── */

export const API_SCOPES = ["catalog:read", "stock:read", "customers:write", "orders:read", "orders:write", "leads:write"] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const apiKeys = pgTable("api_keys", {
  id: id(),
  name: text("name").notNull(),
  prefix: text("prefix").notNull(),
  hash: text("hash").notNull(),
  scopes: jsonb("scopes").$type<ApiScope[]>().notNull(),
  active: boolean("active").notNull().default(true),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
}, (t) => [uniqueIndex("api_keys_prefix_uq").on(t.prefix)]).enableRLS();

export const apiIdempotency = pgTable("api_idempotency", {
  apiKeyId: uuid("api_key_id").notNull().references(() => apiKeys.id),
  key: text("key").notNull(),
  method: text("method").notNull(),
  path: text("path").notNull(),
  bodyHash: text("body_hash").notNull(),
  status: integer("status").notNull().default(0),
  response: jsonb("response"),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.apiKeyId, t.key] })]).enableRLS();

export const auditLog = pgTable("audit_log", {
  id: id(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  userId: uuid("user_id"),
  userName: text("user_name").notNull().default(""),
  branchId: uuid("branch_id"),
  action: text("action").notNull(),
  entity: text("entity").notNull().default(""),
  entityId: text("entity_id").notNull().default(""),
  details: jsonb("details").notNull().default({}),
  ip: text("ip").notNull().default(""),
}, (t) => [index("audit_at_idx").on(t.at), index("audit_entity_idx").on(t.entity, t.entityId)]).enableRLS();

export const aiInteractions = pgTable("ai_interactions", {
  id: id(),
  feature: text("feature").notNull(),
  engine: text("engine", { enum: ["rules", "llm"] }).notNull(),
  inputRef: text("input_ref").notNull().default(""),
  output: text("output").notNull().default(""),
  latencyMs: integer("latency_ms").notNull().default(0),
  userId: uuid("user_id"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();
