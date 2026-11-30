/**
 * DEMO dataset for "Darukala Furniture" (fictional), Kanpur: 2 locations, ~150 products, ~45 raw
 * materials with BOMs, staff for every role and `days` of consistent history (leads → quotes →
 * orders → job cards → deliveries → invoices → payments, purchases, service tickets, exchanges).
 * Everything is generated in memory first (stock and numbering kept consistent), then inserted in
 * batches. Skips if any user exists.
 */
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import type { DB } from "./index";
import * as s from "./schema";
import { AREAS, BOM_TEMPLATES, CATEGORIES, FIRST, LABOUR_HOURS, LAST, MATERIALS, SUPPLIERS, catalogue } from "./demo-data";
import { DEFAULT_SETTINGS } from "@/lib/settings";
import { computeLines, ewayRequired, hsnSummary, roundOff } from "@/lib/gst";
import { counterKey, formatDocNumber, type DocKind } from "@/lib/numbering";
import { addDays, istInstant, todayIST, weekday } from "@/lib/time";
import { rng, slugify } from "@/lib/text";
import { explodeBom, costOf } from "@/lib/costing";

type Ins<T extends { $inferInsert: unknown }> = T["$inferInsert"];
const uuid = () => crypto.randomUUID();
const P = (rupees: number) => Math.round(rupees * 100);

export async function seed(db: DB, opts: { days?: number; live?: boolean } = {}) {
  const days = opts.days ?? 90;
  const existing = await db.select({ id: s.users.id }).from(s.users).limit(1);
  if (existing.length) return { skipped: true, orders: 0 };
  const R = rng(20261130);
  const pick = <T>(a: readonly T[]) => a[Math.floor(R() * a.length)];
  const chance = (p: number) => R() < p;
  const between = (a: number, b: number) => a + Math.floor(R() * (b - a + 1));
  const today = todayIST();
  const at = (d: string, hhmm: string) => istInstant(d, hhmm);
  const hhmm = (h0: number, h1: number) => `${String(between(h0, h1)).padStart(2, "0")}:${String(between(0, 59)).padStart(2, "0")}`;

  /* ───────────── settings, branches, locations ───────────── */
  await db.insert(s.settings).values(Object.entries(DEFAULT_SETTINGS).map(([key, value]) => ({ key, value })));
  const GSTIN = "09AAAAA0000A1Z5";
  const MRD = { id: uuid(), code: "MRD", name: "Mall Road Showroom", kind: "showroom" as const, address: "14/112 The Mall (DEMO address)", city: "Kanpur", pincode: "208001", gstin: GSTIN, phone: "9000000001", invoicePrefix: "MRD", upiId: "darukala.mrd.demo@okaxis" };
  const PNK = { id: uuid(), code: "PNK", name: "Panki Workshop & Godown", kind: "workshop" as const, address: "Plot B-7, Panki Industrial Area (DEMO address)", city: "Kanpur", pincode: "208020", gstin: GSTIN, phone: "9000000002", invoicePrefix: "PNK", upiId: "" };
  await db.insert(s.branches).values([{ ...MRD, createdAt: new Date(Date.now() - 400 * 86400_000) }, { ...PNK, createdAt: new Date(Date.now() - 399 * 86400_000) }]);
  const L = {
    floor: { id: uuid(), branchId: MRD.id, code: "MRD-SR", name: "Mall Road showroom floor", kind: "showroom" as const, sellable: true },
    back: { id: uuid(), branchId: MRD.id, code: "MRD-BS", name: "Mall Road back store", kind: "godown" as const, sellable: true },
    godown: { id: uuid(), branchId: PNK.id, code: "PNK-GD", name: "Panki godown", kind: "godown" as const, sellable: true },
    ws: { id: uuid(), branchId: PNK.id, code: "PNK-WS", name: "Panki workshop store", kind: "workshop" as const, sellable: false },
  };
  await db.insert(s.locations).values(Object.values(L));

  /* ───────────── staff ───────────── */
  const hashes = new Map<string, string>();
  const hash = async (pw: string) => {
    if (!hashes.has(pw)) hashes.set(pw, await bcrypt.hash(pw, 10));
    return hashes.get(pw)!;
  };
  type U = Ins<typeof s.users> & { id: string };
  const staff: U[] = [];
  const addUser = async (name: string, email: string, phone: string, role: s.Role, pw: string, branchId: string | null, extra: Partial<U> = {}) => {
    const u: U = { id: uuid(), name, email, phone, role, passwordHash: await hash(pw), branchId, ...extra };
    staff.push(u);
    return u;
  };
  const owner = await addUser("Rajeev Mehrotra (DEMO)", "owner@darukala.demo", "9000010001", "owner", "Owner@2026", null);
  const sales1 = await addUser("Ankit Srivastava (DEMO)", "sales@darukala.demo", "9000020011", "sales", "Sales@2026", MRD.id, { commissionBp: 100 });
  const sales2 = await addUser("Pooja Tiwari (DEMO)", "sales2@darukala.demo", "9000020012", "sales", "Sales@2026", MRD.id, { commissionBp: 100 });
  const sales3 = await addUser("Farhan Siddiqui (DEMO)", "sales3@darukala.demo", "9000020013", "sales", "Sales@2026", PNK.id, { commissionBp: 75 });
  const supervisor = await addUser("Mohd. Salim (DEMO)", "workshop@darukala.demo", "9000030001", "workshop", "Workshop@2026", PNK.id, { labourRate: P(180) });
  const carp1 = await addUser("Ramesh Vishwakarma (DEMO)", "carpenter@darukala.demo", "9000030011", "carpenter", "Carpenter@2026", PNK.id, { labourRate: P(150) });
  const carp2 = await addUser("Suresh Sharma (DEMO)", "carpenter2@darukala.demo", "9000030012", "carpenter", "Carpenter@2026", PNK.id, { labourRate: P(140) });
  const carp3 = await addUser("Imran Ali (DEMO)", "carpenter3@darukala.demo", "9000030013", "carpenter", "Carpenter@2026", PNK.id, { labourRate: P(130) });
  const polisher = await addUser("Kallu Prajapati (DEMO, polish)", "polish@darukala.demo", "9000030014", "carpenter", "Carpenter@2026", PNK.id, { labourRate: P(120) });
  const fitter = await addUser("Dinesh Kumar (DEMO, fitter)", "fitter@darukala.demo", "9000030015", "carpenter", "Carpenter@2026", PNK.id, { labourRate: P(130) });
  const driver = await addUser("Pappu Yadav (DEMO)", "driver@darukala.demo", "9000040011", "delivery", "Delivery@2026", PNK.id);
  const driver2 = await addUser("Raju Kushwaha (DEMO)", "driver2@darukala.demo", "9000040012", "delivery", "Delivery@2026", PNK.id);
  const accounts = await addUser("Neha Agarwal (DEMO)", "accounts@darukala.demo", "9000050101", "accounts", "Accounts@2026", null);
  const godown = await addUser("Vikas Gupta (DEMO)", "inventory@darukala.demo", "9000060001", "inventory", "Inventory@2026", PNK.id);
  await db.insert(s.users).values(staff);
  const salesStaff = [sales1, sales1, sales2, sales2, sales3];
  const carpenters = [carp1, carp2, carp3];

  /* ───────────── catalogue ───────────── */
  const catIds = new Map<string, string>();
  await db.insert(s.categories).values(
    CATEGORIES.map((c) => {
      const id = uuid();
      catIds.set(c.slug, id);
      return { id, name: c.name, slug: c.slug, hsn: c.hsn, taxRateBp: c.rateBp, warrantyMonths: c.warranty, sort: c.sort };
    }),
  );
  const supIds = SUPPLIERS.map(() => uuid());
  await db.insert(s.suppliers).values(SUPPLIERS.map((x, i) => ({ id: supIds[i], name: x.name, phone: x.phone, kind: x.kind, termsDays: x.terms, gstin: "", stateCode: x.name.includes("Delhi") ? "07" : "09" })));
  const matByCode = new Map<string, { id: string; cost: number; unit: string; reorder: number; supplier: number; rateBp: number }>();
  await db.insert(s.materials).values(
    MATERIALS.map((m) => {
      const id = uuid();
      matByCode.set(m.code, { id, cost: P(m.cost), unit: m.unit, reorder: m.reorder, supplier: m.supplier, rateBp: m.rateBp });
      return { id, code: m.code, name: m.name, kind: m.kind as (typeof s.MATERIAL_KINDS)[number], unit: m.unit as (typeof s.MATERIAL_UNITS)[number], avgCost: P(m.cost), reorderLevel: m.reorder, hsn: m.hsn, taxRateBp: m.rateBp, supplierId: supIds[m.supplier] };
    }),
  );

  type VarRow = Ins<typeof s.productVariants> & { id: string; productId: string; price: number; avgCost: number };
  type ProdInfo = { id: string; code: string; name: string; cat: string; kind: s.ProductKind; hsn: string; rateBp: number; warranty: number; lead: number; buyIn: boolean; labour: number; variants: VarRow[] };
  const prods: ProdInfo[] = [];
  const productRows: Ins<typeof s.products>[] = [];
  const variantRows: VarRow[] = [];
  const bomRows: Ins<typeof s.bomLines>[] = [];
  const ws = DEFAULT_SETTINGS.workshop;
  const margins = DEFAULT_SETTINGS.pricing.marginRules;
  for (const d of catalogue()) {
    const cat = CATEGORIES.find((c) => c.slug === d.cat)!;
    const id = uuid();
    const info: ProdInfo = { id, code: d.code, name: d.name, cat: d.cat, kind: d.kind, hsn: d.hsn ?? cat.hsn, rateBp: d.rateBp ?? cat.rateBp, warranty: d.warranty ?? cat.warranty, lead: d.lead ?? 0, buyIn: Boolean(d.buyIn), labour: LABOUR_HOURS[d.cat] ?? 0, variants: [] };
    productRows.push({
      id,
      code: d.code,
      name: d.name,
      slug: slugify(d.name),
      categoryId: catIds.get(d.cat)!,
      kind: d.kind,
      description: d.desc,
      specs: d.specs.map(([k, v]) => ({ k, v })),
      hsn: info.hsn,
      taxRateBp: info.rateBp,
      warrantyMonths: info.warranty,
      leadDays: info.lead,
      labourHours: info.labour,
      tags: d.tags ?? "",
      published: true,
      createdAt: new Date(Date.now() - 300 * 86400_000),
      updatedAt: new Date(Date.now() - between(1, 60) * 86400_000),
    });
    const tpl = BOM_TEMPLATES[d.cat];
    if (tpl) for (const b of tpl) bomRows.push({ productId: id, variantId: null, materialId: matByCode.get(b.code)!.id, qty: b.qty, wastageBp: b.waste * 100 });
    const rule = margins.find((m) => m.category === d.cat) ?? margins[0];
    d.variants.forEach((v, i) => {
      const price = P(v.price);
      let cost: number;
      if (tpl) {
        const need = explodeBom(tpl.map((b) => ({ materialId: b.code, variantId: null, qty: b.qty, wastageBp: b.waste * 100 })), 1, v.factor ?? 1);
        cost = costOf({ materials: [...need].map(([code, q]) => ({ qty: q, unitCost: matByCode.get(code)!.cost })), labourHours: info.labour * (v.factor ?? 1), labourRate: ws.defaultLabourRate, overheadPct: ws.overheadPct }).total;
        // Keep catalogue prices sane relative to cost (net of GST at roughly the target mark-up).
        const implied = price / (1 + info.rateBp / 10000) / (1 + rule.targetPct / 100);
        cost = Math.round((cost * 0.5 + implied * 0.5) / 100) * 100;
      } else {
        cost = Math.round(price / (1 + info.rateBp / 10000) / (1 + (rule.targetPct + between(-6, 6)) / 100) / 100) * 100;
      }
      const sku = `${d.code}-${String(i + 1).padStart(2, "0")}`;
      const row: VarRow = {
        id: uuid(),
        productId: id,
        sku,
        name: v.name,
        options: v.options,
        price,
        mrp: Math.round((price * 1.15) / 10000) * 10000 - 100,
        avgCost: cost,
        dims: v.dims ? { l: v.dims[0], w: v.dims[1], h: v.dims[2], unit: "in" } : null,
        weightKg: null,
      };
      variantRows.push(row);
      info.variants.push(row);
    });
    prods.push(info);
  }
  await insertChunks(db, s.products, productRows);
  await insertChunks(db, s.productVariants, variantRows);
  await insertChunks(db, s.bomLines, bomRows);
  const vehicles = [
    { id: uuid(), branchId: PNK.id, name: "Tata Ace (DEMO)", regNo: "UP78XX0001", capacityNote: "1 bedroom set or 2 sofas" },
    { id: uuid(), branchId: PNK.id, name: "Bolero Pickup (DEMO)", regNo: "UP78XX0002", capacityNote: "Full home (3-4 large items)" },
  ];
  await db.insert(s.vehicles).values(vehicles);

  /* ───────────── customers ───────────── */
  const nCust = days > 0 ? 260 : 30;
  type C = Ins<typeof s.customers> & { id: string; phone: string; name: string; stateCode: string };
  const customers: C[] = [];
  for (let i = 0; i < nCust; i++) {
    const [area, pin] = pick(AREAS);
    const out = i % 37 === 5; // a few out-of-state buyers (IGST)
    const lucknow = !out && i % 23 === 7;
    customers.push({
      id: uuid(),
      code: `C${String(i + 1).padStart(5, "0")}`,
      name: `${pick(FIRST)} ${pick(LAST)}`,
      phone: `90001${String(10000 + i).slice(-5)}`,
      address: out ? `${between(1, 200)}, Sector ${between(1, 60)} (DEMO)` : `${between(1, 150)}/${between(1, 300)}, ${area} (DEMO)`,
      city: out ? "New Delhi" : lucknow ? "Lucknow" : "Kanpur",
      pincode: out ? "110017" : lucknow ? "226010" : pin,
      stateCode: out ? "07" : "09",
      gstin: i % 41 === 3 ? `09AAAAB${String(1000 + i).slice(-4)}C1Z${i % 10}` : "",
      source: pick(["walk_in", "walk_in", "phone", "instagram", "website", "referral", "whatsapp", "justdial"] as const),
      marketingOk: chance(0.7),
      occasionDate: chance(0.15) ? addDays(today, between(5, 120)) : null,
      tags: i % 41 === 3 ? "B2B" : "",
      createdAt: new Date(Date.now() - between(1, days + 200) * 86400_000),
    });
  }

  /* ───────────── stock simulation state ───────────── */
  const free = new Map<string, number>(); // `${loc}|${variant}` → free units (on hand − reserved − display)
  const onHand = new Map<string, number>();
  const reservedM = new Map<string, number>();
  const displayM = new Map<string, number>();
  const k = (loc: string, v: string) => `${loc}|${v}`;
  const inc = (m: Map<string, number>, key: string, n: number) => m.set(key, (m.get(key) ?? 0) + n);
  const stockMoves: Ins<typeof s.stockMoves>[] = [];
  const matMoves: Ins<typeof s.materialMoves>[] = [];
  const matQty = new Map<string, number>(); // workshop store
  const startDay = addDays(today, -days);
  const deadVariants = new Set<string>();
  const stockable = prods.filter((p) => p.kind !== "made_to_order");
  stockable.forEach((p, pi) => {
    p.variants.forEach((v, vi) => {
      const dead = pi % 11 === 4 && vi === 0;
      if (dead) deadVariants.add(v.id);
      const openDate = addDays(startDay, dead ? -between(160, 260) : -between(20, 140));
      const plan: [string, number][] = p.buyIn
        ? [[L.floor.id, vi === 0 ? between(1, 2) : 0], [L.back.id, between(1, 4)], [L.godown.id, between(2, 8)]]
        : [[L.floor.id, vi === 0 ? 1 : 0], [L.back.id, between(0, 1)], [L.godown.id, between(1, 4)]];
      for (const [loc, q] of plan) {
        if (q <= 0) continue;
        inc(onHand, k(loc, v.id), q);
        inc(free, k(loc, v.id), q);
        stockMoves.push({ locationId: loc, variantId: v.id, qty: q, kind: "opening", unitCost: v.avgCost, note: "Opening stock", at: at(openDate, "10:00") });
      }
      // Showroom samples are display pieces (sold "as is" only when chosen).
      if (!p.buyIn && vi === 0 && (onHand.get(k(L.floor.id, v.id)) ?? 0) > 0) {
        inc(displayM, k(L.floor.id, v.id), 1);
        inc(free, k(L.floor.id, v.id), -1);
      }
    });
  });
  for (const m of MATERIALS) {
    const info = matByCode.get(m.code)!;
    const q = Math.round(info.reorder * (2 + R() * 2) * 1000) / 1000;
    matQty.set(info.id, q);
    matMoves.push({ locationId: L.ws.id, materialId: info.id, qty: q, kind: "opening", unitCost: info.cost, note: "Opening stock", at: at(addDays(startDay, -15), "11:00") });
  }

  /* ───────────── document collections ───────────── */
  type Num = { kind: DocKind; branch: typeof MRD | typeof PNK; date: string; t: number; set: (n: string) => void };
  const numbering: Num[] = [];
  const num = (kind: DocKind, branch: typeof MRD | typeof PNK, date: Date, set: (n: string) => void) => numbering.push({ kind, branch, date: dateOf(date), t: date.getTime(), set });
  const leadsRows: Ins<typeof s.leads>[] = [];
  const leadActs: Ins<typeof s.leadActivities>[] = [];
  const quoteRows: (Ins<typeof s.quotes> & { id: string })[] = [];
  const quoteLineRows: Ins<typeof s.quoteLines>[] = [];
  const orderRows: (Ins<typeof s.orders> & { id: string; total: number; paid: number })[] = [];
  const orderLineRows: (Ins<typeof s.orderLines> & { id: string })[] = [];
  const paymentRows: Ins<typeof s.payments>[] = [];
  const invoiceRows: Ins<typeof s.invoices>[] = [];
  const jobRows: Ins<typeof s.jobCards>[] = [];
  const stageRows: Ins<typeof s.jobStageLog>[] = [];
  const jobMatRows: Ins<typeof s.jobMaterials>[] = [];
  const labourRows: Ins<typeof s.jobLabour>[] = [];
  const deliveryRows: Ins<typeof s.deliveries>[] = [];
  const deliveryLineRows: Ins<typeof s.deliveryLines>[] = [];
  const purchaseRows: Ins<typeof s.purchases>[] = [];
  const purchaseLineRows: Ins<typeof s.purchaseLines>[] = [];
  const supplierPays: Ins<typeof s.supplierPayments>[] = [];
  const ticketRows: Ins<typeof s.serviceTickets>[] = [];
  const exchangeRows: Ins<typeof s.exchanges>[] = [];
  const financeRows: Ins<typeof s.financeCases>[] = [];
  const auditRows: Ins<typeof s.auditLog>[] = [];
  let idem = 0;

  const stageDefs = ws.stages;
  const payMode = () => pick(["upi", "upi", "upi", "cash", "cash", "card", "bank"] as const);

  /* purchases helpers */
  const buyMaterials = (date: string) => {
    const lines: { m: ReturnType<typeof matByCode.get> & {}; q: number }[] = [];
    for (const [, info] of matByCode) {
      const q = matQty.get(info.id) ?? 0;
      if (q < info.reorder * 1.2) lines.push({ m: info, q: Math.round(info.reorder * 3 * 1000) / 1000 });
    }
    const bySup = new Map<number, typeof lines>();
    for (const l of lines) bySup.set(l.m.supplier, [...(bySup.get(l.m.supplier) ?? []), l]);
    for (const [sup, ls] of bySup) {
      const id = uuid();
      const ordered = at(date, "11:30");
      const recvDate = addDays(date, between(1, 3));
      const received = recvDate < today;
      let sub = 0, tax = 0;
      for (const l of ls) {
        const cost = Math.round(l.m.cost * (0.96 + R() * 0.1));
        sub += Math.round(l.q * cost);
        tax += Math.round((l.q * cost * l.m.rateBp) / 10000);
        purchaseLineRows.push({ purchaseId: id, materialId: l.m.id, qty: l.q, received: received ? l.q : 0, unitCost: cost, taxRateBp: l.m.rateBp });
        if (received) {
          matQty.set(l.m.id, (matQty.get(l.m.id) ?? 0) + l.q);
          matMoves.push({ locationId: L.ws.id, materialId: l.m.id, qty: l.q, kind: "purchase", unitCost: cost, refType: "purchase", refId: id, at: at(recvDate, "15:00") });
        }
      }
      const row: Ins<typeof s.purchases> = { id, number: "", branchId: PNK.id, supplierId: supIds[sup], locationId: L.ws.id, status: received ? "received" : "ordered", orderDate: date, expectedDate: recvDate, supplierInvoice: received ? `INV-${between(1000, 9999)}` : "", subtotal: sub, tax, total: sub + tax, receivedValue: received ? sub + tax : 0, createdBy: godown.id, createdAt: ordered };
      purchaseRows.push(row);
      num("purchase", PNK, ordered, (n) => (row.number = n));
      const payDate = addDays(recvDate, between(5, 25));
      if (received && payDate < today && chance(0.75)) supplierPays.push({ supplierId: supIds[sup], amount: sub + tax, mode: "bank", reference: `NEFT${between(100000, 999999)}`, by: accounts.id, at: at(payDate, "16:00") });
    }
  };
  const restockVariant = (p: ProdInfo, v: VarRow, date: string) => {
    const id = uuid();
    const q = p.buyIn ? between(3, 6) : between(2, 3);
    const recv = addDays(date, between(3, 8));
    const received = recv < today;
    const cost = Math.round(v.avgCost * (0.97 + R() * 0.06));
    const sup = p.cat === "office-chairs" ? 9 : p.cat === "mattresses" ? 10 : p.cat === "decor" ? 11 : 8;
    const sub = q * cost, tax = Math.round((sub * p.rateBp) / 10000);
    purchaseLineRows.push({ purchaseId: id, variantId: v.id, qty: q, received: received ? q : 0, unitCost: cost, taxRateBp: p.rateBp });
    const ordered = at(date, "12:15");
    const row: Ins<typeof s.purchases> = { id, number: "", branchId: PNK.id, supplierId: supIds[sup], locationId: L.godown.id, status: received ? "received" : "ordered", orderDate: date, expectedDate: recv, supplierInvoice: received ? `TI/${between(100, 999)}` : "", subtotal: sub, tax, total: sub + tax, receivedValue: received ? sub + tax : 0, createdBy: godown.id, createdAt: ordered };
    purchaseRows.push(row);
    num("purchase", PNK, ordered, (n) => (row.number = n));
    if (received) {
      inc(onHand, k(L.godown.id, v.id), q);
      inc(free, k(L.godown.id, v.id), q);
      stockMoves.push({ locationId: L.godown.id, variantId: v.id, qty: q, kind: "purchase", unitCost: cost, refType: "purchase", refId: id, at: at(recv, "16:00") });
      if (chance(0.6)) supplierPays.push({ supplierId: supIds[sup], amount: sub + tax, mode: "bank", reference: `NEFT${between(100000, 999999)}`, by: accounts.id, at: at(recv, "17:00") });
    }
    return received ? 0 : -1;
  };
  const pendingRestock = new Set<string>();

  /* ───────────── order factory ───────────── */
  const catWeights: [string, number][] = [["sofas", 20], ["beds", 19], ["wardrobes", 9], ["dining", 11], ["office-chairs", 9], ["mattresses", 15], ["decor", 8], ["custom", 14]];
  const pickCat = () => {
    const tot = catWeights.reduce((s2, [, w]) => s2 + w, 0);
    let r = R() * tot;
    for (const [c, w] of catWeights) if ((r -= w) <= 0) return c;
    return "sofas";
  };
  const findStock = (v: VarRow, qty: number): string | null => {
    for (const loc of [L.floor.id, L.back.id, L.godown.id]) if ((free.get(k(loc, v.id)) ?? 0) >= qty) return loc;
    return null;
  };

  type LineSpec = { kind: s.LineKind; p: ProdInfo | null; v: VarRow | null; qty: number; unitPrice: number; discount: number; specs: s.LineSpecs; desc: string; loc: string | null; fromDisplay: boolean; cost: number };
  const buildLines = (date: string): LineSpec[] => {
    const lines: LineSpec[] = [];
    const n = chance(0.55) ? 1 : chance(0.7) ? 2 : 3;
    for (let i = 0; i < n; i++) {
      const cat = i === 1 && lines[0]?.p?.cat === "beds" && chance(0.6) ? "mattresses" : pickCat();
      const pool = prods.filter((p) => p.cat === cat);
      const p = pick(pool);
      if (lines.some((l) => l.p?.id === p.id)) continue;
      const v = pick(p.variants);
      if (deadVariants.has(v.id) && !chance(0.02)) continue;
      const qty = cat === "office-chairs" && chance(0.3) ? between(2, 6) : cat === "decor" && chance(0.3) ? 2 : 1;
      const discPct = chance(0.45) ? between(2, 10) : chance(0.08) ? between(11, 15) : 0;
      if (p.kind === "made_to_order" || (p.kind === "both" && chance(0.22))) {
        const f = 0.85 + R() * 0.55;
        const unitPrice = Math.round((v.price * f) / 50000) * 50000 || v.price;
        const specs: s.LineSpecs = {
          l: v.dims ? Math.round(v.dims.l * Math.sqrt(f)) : undefined,
          w: v.dims ? Math.round(v.dims.w * Math.sqrt(f)) : undefined,
          h: v.dims?.h,
          unit: "in",
          wood: pick(DEFAULT_SETTINGS.lists.woods),
          finish: pick(DEFAULT_SETTINGS.lists.finishes),
          fabric: p.cat === "sofas" || p.cat === "dining" ? pick(DEFAULT_SETTINGS.lists.fabrics) : undefined,
          notes: chance(0.3) ? pick(["Customer wants extra drawer", "Match existing door colour", "Rounded corners (kids)", "Brass handles", "Headboard with cushioning"]) : undefined,
        };
        lines.push({ kind: "custom", p, v, qty: 1, unitPrice, discount: Math.round((unitPrice * discPct) / 100 / 100) * 100, specs, desc: `${p.name} (custom ${specs.l ?? ""}×${specs.w ?? ""} in, ${specs.wood?.split(" (")[0]})`, loc: null, fromDisplay: false, cost: Math.round(v.avgCost * f) });
      } else {
        let loc = findStock(v, qty);
        let fromDisplay = false;
        if (!loc && (displayM.get(k(L.floor.id, v.id)) ?? 0) >= qty && chance(0.5)) {
          loc = L.floor.id;
          fromDisplay = true;
        }
        if (!loc) {
          if (!pendingRestock.has(v.id) && !deadVariants.has(v.id)) {
            pendingRestock.add(v.id);
            restockVariant(p, v, date);
          }
          continue;
        }
        const unitPrice = fromDisplay ? Math.round((v.price * 0.85) / 10000) * 10000 : v.price;
        lines.push({ kind: "stock", p, v, qty, unitPrice, discount: Math.round((qty * unitPrice * discPct) / 100 / 100) * 100, specs: {}, desc: `${p.name} (${v.name})${fromDisplay ? " (display piece)" : ""}`, loc, fromDisplay, cost: v.avgCost });
        if (fromDisplay) inc(displayM, k(loc, v.id), -qty);
        else inc(free, k(loc, v.id), -qty);
        inc(reservedM, k(loc, v.id), qty);
        if ((free.get(k(L.floor.id, v.id)) ?? 0) + (free.get(k(L.back.id, v.id)) ?? 0) + (free.get(k(L.godown.id, v.id)) ?? 0) <= 0 && !pendingRestock.has(v.id) && !deadVariants.has(v.id)) {
          pendingRestock.add(v.id);
          restockVariant(p, v, date);
        }
      }
    }
    if (lines.some((l) => ["beds", "wardrobes"].includes(l.p?.cat ?? "")) && chance(0.15)) {
      lines.push({ kind: "service", p: null, v: null, qty: 1, unitPrice: P(pick([500, 800, 1200])), discount: 0, specs: {}, desc: pick(["Old bed dismantling", "Wall fixing & extra fitting", "Termite treatment"]), loc: null, fromDisplay: false, cost: 0 });
    }
    return lines;
  };

  const salesOf = new Map<string, number>(); // variant → units sold (for restock pacing)
  let orderCount = 0;
  const makeOrder = (date: string, cust: C, sp: U, quote: { id: string; lines?: LineSpec[] } | null, source: "showroom" | "phone" | "website" | "instagram") => {
    const lines = quote?.lines ?? buildLines(date);
    if (!lines.length) return null;
    const branch = sp.branchId === PNK.id ? PNK : MRD;
    const created = at(date, hhmm(11, 20));
    const intra = cust.stateCode === "09";
    const { lines: priced, totals } = computeLines(lines.map((l) => ({ qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, rateBp: l.kind === "service" ? 1800 : l.p!.rateBp, hsn: l.kind === "service" ? "9987" : l.p!.hsn })), { mode: "inclusive", intra });
    const id = uuid();
    const hasCustom = lines.some((l) => l.kind === "custom");
    const lead = Math.max(...lines.map((l) => l.p?.lead ?? 0), 3);
    const promised = addDays(date, hasCustom ? lead + between(0, 5) : between(2, 6));
    const o = {
      id,
      number: "",
      branchId: branch.id,
      customerId: cust.id,
      quoteId: quote?.id ?? null,
      salespersonId: sp.id,
      source: source as "showroom",
      status: "confirmed" as s.OrderStatus,
      orderDate: date,
      promisedDate: promised,
      priceMode: "inclusive" as const,
      subtotal: totals.subtotal,
      discount: totals.discount,
      taxable: totals.taxable,
      taxTotal: totals.tax,
      total: totals.total,
      paid: 0,
      placeOfSupply: cust.stateCode,
      deliveryAddress: `${cust.address}, ${cust.city}`,
      deliveryPincode: cust.pincode ?? "",
      createdBy: sp.id,
      createdAt: created,
    };
    orderRows.push(o);
    orderCount++;
    num("order", branch, created, (n) => (o.number = n));
    const olines = lines.map((l, i) => {
      const row = {
        id: uuid(),
        orderId: id,
        sort: i,
        kind: l.kind,
        productId: l.p?.id ?? null,
        variantId: l.v?.id ?? null,
        description: l.desc,
        specs: l.specs,
        qty: l.qty,
        unitPrice: l.unitPrice,
        discount: priced[i].discount,
        hsn: priced[i].hsn ?? "",
        taxRateBp: priced[i].rateBp,
        taxable: priced[i].taxable,
        tax: priced[i].tax,
        amount: priced[i].amount,
        locationId: l.loc,
        fromDisplay: l.fromDisplay,
        reserved: l.kind === "stock" ? l.qty : 0,
        delivered: 0,
        unitCost: l.cost,
        jobCardId: null as string | null,
      };
      orderLineRows.push(row);
      return { row, spec: l };
    });
    // cancellations (~3%)
    const cancel = chance(0.03) && addDays(date, 2) < today;
    // payments at order
    const pay = (amount: number, d: Date, mode: s.PayMode, kind: "advance" | "balance" | "refund", note = "", deliveryId: string | null = null, reference = "") => {
      if (amount <= 0) return;
      const row: Ins<typeof s.payments> = { id: uuid(), number: "", branchId: branch.id, orderId: id, customerId: cust.id, kind, mode, amount, reference, idemKey: `seed-${++idem}`, deliveryId, note, by: kind === "refund" ? accounts.id : sp.id, at: d };
      paymentRows.push(row);
      num("receipt", branch, d, (n) => (row.number = n));
      o.paid += kind === "refund" ? -amount : amount;
    };
    const finance = !cancel && o.total > P(30000) && chance(0.08);
    const exchange = !cancel && lines.some((l) => ["sofas", "beds", "mattresses"].includes(l.p?.cat ?? "")) && chance(0.06);
    if (exchange) {
      const value = P(pick([1500, 2000, 2500, 3500, 5000, 6000]));
      const exId = uuid();
      const exRow: Ins<typeof s.exchanges> = {
        id: exId, number: "", branchId: branch.id, customerId: cust.id, orderId: id,
        item: pick(["Old 3-seater sofa", "Old double bed (no mattress)", "Old coir mattress", "Old wooden diwan", "Old steel almirah"]), category: "furniture", condition: pick(["good", "fair", "fair", "poor"] as const), ageYears: between(4, 15),
        offered: value, approvedValue: value, approvedBy: owner.id, status: "approved", createdBy: sp.id, createdAt: created,
      };
      exchangeRows.push(exRow);
      num("exchange", branch, created, (n) => (exRow.number = n));
      pay(value, new Date(created.getTime() + 60_000), "exchange", "advance", "Exchange credit", null, "");
      (o as { _exchange?: typeof exRow })._exchange = exRow;
    }
    const custom = lines.some((l) => l.kind === "custom");
    if (finance) {
      const down = Math.round((o.total - o.paid) * 0.2 / 50000) * 50000;
      pay(down, new Date(created.getTime() + 120_000), payMode(), "advance", "Down payment");
      const financed = o.total - o.paid;
      const partner = pick(DEFAULT_SETTINGS.finance.partners);
      const disb = addDays(date, between(3, 6));
      const done = disb < today;
      financeRows.push({ orderId: id, partner: partner.name, loanRef: `LN${between(10000000, 99999999)}`, financed, downPayment: down, subventionBp: partner.subventionBp, tenureMonths: pick([6, 9, 12]), status: done ? "disbursed" : "approved", expectedOn: disb, disbursedAmount: done ? Math.round(financed * (1 - partner.subventionBp / 10000)) : 0, disbursedAt: done ? at(disb, "13:00") : null, createdBy: sp.id, createdAt: created });
      if (done) pay(financed, at(disb, "13:00"), "finance", "balance", `${partner.name} disbursal`, null, partner.name);
    } else {
      const due = o.total - o.paid;
      const adv = custom ? Math.round((due * 0.5) / 50000) * 50000 : chance(0.55) ? due : Math.round((due * (0.1 + R() * 0.25)) / 50000) * 50000;
      pay(Math.min(due, Math.max(adv, P(1000))), new Date(created.getTime() + 180_000), payMode(), adv >= due ? "balance" : "advance");
    }
    if (cancel) {
      o.status = "cancelled";
      (o as { cancelledReason?: string }).cancelledReason = pick(DEFAULT_SETTINGS.lists.cancelReasons);
      for (const { row, spec } of olines) {
        if (spec.kind === "stock" && spec.loc && spec.v) {
          inc(reservedM, k(spec.loc, spec.v.id), -spec.qty);
          if (spec.fromDisplay) inc(displayM, k(spec.loc, spec.v.id), spec.qty);
          else inc(free, k(spec.loc, spec.v.id), spec.qty);
          row.reserved = 0;
        }
      }
      if (o.paid > 0) pay(o.paid, at(addDays(date, 2), "12:00"), "upi", "refund", "Order cancelled: advance refunded");
      return o;
    }

    /* job cards */
    let ready = addDays(date, custom ? 1 : between(1, 4));
    for (const { row, spec } of olines) {
      if (spec.kind !== "custom" || !spec.p) continue;
      const jid = uuid();
      row.jobCardId = jid;
      const created2 = new Date(created.getTime() + 600_000);
      const tpl = BOM_TEMPLATES[spec.p.cat] ?? BOM_TEMPLATES.custom;
      const factor = Math.min(3, Math.max(0.4, spec.unitPrice / Math.max(1, spec.v!.price)));
      const need = explodeBom(tpl.map((b) => ({ materialId: matByCode.get(b.code)!.id, variantId: null, qty: b.qty, wastageBp: b.waste * 100 })), spec.qty, factor * (spec.v?.dims && spec.v.dims.l < 20 ? 0.15 : 1));
      const estMat = Math.round([...need].reduce((a, [mid, q]) => a + q * [...matByCode.values()].find((m) => m.id === mid)!.cost, 0));
      const estHours = Math.round(spec.p.labour * factor * 10) / 10;
      const slow = chance(0.14);
      let cursor = at(addDays(date, 1), "09:30").getTime();
      let stageIdx = 0;
      let doneAt: Date | null = null;
      const carp = pick(carpenters);
      for (let si = 0; si < stageDefs.length; si++) {
        const st = stageDefs[si];
        if (st.id === "upholstery" && !["sofas", "dining"].includes(spec.p.cat) && !spec.specs.fabric) continue;
        const enter = new Date(cursor);
        if (enter.getTime() > Date.now()) {
          if (si === 0) stageRows.push({ jobCardId: jid, stage: st.id, enteredAt: created2, leftAt: null, by: supervisor.id });
          break;
        }
        stageIdx = si;
        const dur = Math.max(0.25, st.days * (0.6 + R() * 0.9) * (slow && (st.id === "polish" || st.id === "frame") ? 2.6 : 1));
        const leave = new Date(cursor + dur * 86400_000);
        const isLast = si === stageDefs.length - 1;
        const left = !isLast && leave.getTime() < Date.now() ? leave : null;
        stageRows.push({ jobCardId: jid, stage: st.id, enteredAt: enter, leftAt: left, by: supervisor.id });
        if (isLast) doneAt = enter;
        if (st.days > 0 && st.id !== "design") {
          const share = estHours * (st.days / 14);
          const who = st.id === "polish" ? polisher : st.id === "qc" ? supervisor : carp;
          labourRows.push({ jobCardId: jid, userId: who.id, workDate: dateOf(enter), hours: Math.round(Math.max(1, share * (0.85 + R() * 0.4)) * 2) / 2, rate: who.labourRate ?? P(130), amount: 0, stage: st.id, createdAt: enter });
        }
        if (st.id === "cutting") {
          for (const [mid, q] of need) {
            const issued = Math.round(q * (0.95 + R() * 0.17) * 1000) / 1000;
            matQty.set(mid, (matQty.get(mid) ?? 0) - issued);
            const m = [...matByCode.values()].find((x) => x.id === mid)!;
            matMoves.push({ locationId: L.ws.id, materialId: mid, qty: -issued, kind: "issue", unitCost: m.cost, refType: "job", refId: jid, at: enter, by: godown.id });
            jobMatRows.push({ jobCardId: jid, materialId: mid, required: q, issued });
          }
          if ([...matQty.entries()].some(([mid, q]) => q < ([...matByCode.values()].find((x) => x.id === mid)?.reorder ?? 0))) buyMaterials(dateOf(enter));
        }
        if (!left) break;
        cursor = leave.getTime();
      }
      if (!jobMatRows.some((r) => r.jobCardId === jid)) for (const [mid, q] of need) jobMatRows.push({ jobCardId: jid, materialId: mid, required: q, issued: 0 });
      const stage = stageDefs[stageIdx].id;
      const status = doneAt ? "done" : stageIdx === 0 ? "open" : slow && chance(0.3) ? "on_hold" : "in_progress";
      const jr: Ins<typeof s.jobCards> = {
        id: jid, number: "", branchId: PNK.id, orderId: id, orderLineId: row.id, productId: spec.p.id, variantId: spec.v?.id ?? null, title: `${spec.desc} × ${spec.qty}`, specs: spec.specs, qty: spec.qty, stage,
        status, priority: chance(0.12) ? "urgent" : "normal", promisedDate: o.promisedDate, estHours, estMaterialCost: estMat, supervisorId: supervisor.id, assigneeId: carp.id,
        holdReason: status === "on_hold" ? pick(DEFAULT_SETTINGS.lists.holdReasons) : "", startedAt: stageIdx > 0 || doneAt ? at(addDays(date, 1), "09:30") : null, completedAt: doneAt, createdAt: created2,
      };
      jobRows.push(jr);
      num("job", PNK, created2, (n) => (jr.number = n));
      if (!doneAt) ready = "9999-12-31";
      else if (dateOf(doneAt) > ready) ready = dateOf(doneAt);
    }

    /* delivery */
    o.status = ready === "9999-12-31" ? "in_production" : "ready";
    if (ready === "9999-12-31") return o;
    const late = chance(0.12);
    let delDate = addDays(ready, between(0, 2) + (late ? between(3, 6) : 0));
    if (!late && delDate > o.promisedDate) delDate = o.promisedDate > ready ? o.promisedDate : ready;
    if (delDate > addDays(today, 2)) return o;
    const status = delDate < today ? "delivered" : "scheduled";
    if (delDate < today && !chance(0.97)) return o; // a few ready orders awaiting scheduling
    const did = uuid();
    const slot = pick(DEFAULT_SETTINGS.delivery.slots);
    const needsFit = lines.some((l) => ["beds", "wardrobes", "sofas", "dining"].includes(l.p?.cat ?? ""));
    const veh = pick(vehicles);
    const dRow: Ins<typeof s.deliveries> = {
      id: did, number: "", branchId: PNK.id, orderId: id, kind: needsFit ? "installation" : "delivery", scheduledDate: delDate < today ? (late ? addDays(delDate, -between(1, 3)) : delDate) : delDate, slot,
      vehicleId: veh.id, driverId: veh === vehicles[0] ? driver.id : driver2.id, crew: needsFit ? [fitter.id] : [], address: o.deliveryAddress, pincode: o.deliveryPincode, contactName: cust.name, contactPhone: cust.phone,
      status: status === "delivered" ? "delivered" : delDate === today && chance(0.5) ? "dispatched" : "scheduled", collectAmount: 0, createdBy: sp.id, createdAt: at(addDays(delDate, -1), "17:00"),
    };
    if (dRow.status === "dispatched") dRow.dispatchedAt = at(today, "08:45");
    if (late && status === "delivered") dRow.notes = "Rescheduled (customer / vehicle)";
    deliveryRows.push(dRow);
    num("delivery", PNK, dRow.createdAt as Date, (n) => (dRow.number = n));
    for (const { row, spec } of olines) if (spec.kind !== "service") deliveryLineRows.push({ deliveryId: did, orderLineId: row.id, qty: spec.qty });
    const exRow = (o as { _exchange?: Ins<typeof s.exchanges> })._exchange;
    if (exRow) {
      exRow.pickupDeliveryId = did;
      if (status === "delivered") {
        exRow.status = pick(["picked_up", "refurbishing", "resold", "scrapped"] as const);
        if (exRow.status === "resold" || exRow.status === "scrapped") {
          exRow.disposalValue = exRow.status === "resold" ? Math.round((exRow.approvedValue ?? 0) * (0.8 + R() * 0.8)) : P(between(200, 800));
          const dd = addDays(delDate, between(3, 15));
          exRow.disposedAt = at(dd < today ? dd : addDays(today, -1), "15:00");
        }
      }
    }
    // invoice before dispatch
    const invDate = delDate < today ? addDays(delDate, -(chance(0.5) ? 1 : 0)) : today;
    const invT = at(invDate, "10:15");
    const { lines: pl, totals: tt } = computeLines(olines.map(({ row }) => ({ qty: row.qty, unitPrice: row.unitPrice, discount: row.discount, rateBp: row.taxRateBp ?? 1800, hsn: row.hsn ?? "" })), { mode: "inclusive", intra });
    const ro = roundOff(tt.total);
    const ew = ewayRequired(tt.total + ro, DEFAULT_SETTINGS.delivery.ewayThreshold);
    const invRow: Ins<typeof s.invoices> = {
      number: "", branchId: branch.id, orderId: id, customerId: cust.id, invoiceDate: invDate, kind: "tax_invoice", buyerName: cust.name, buyerGstin: cust.gstin ?? "", buyerAddress: `${cust.address}, ${cust.city}, ${cust.pincode}`,
      placeOfSupply: cust.stateCode, intra, lines: pl.map((p2, i) => ({ description: olines[i].row.description, hsn: olines[i].row.hsn ?? "", qty: p2.qty, unitPrice: p2.unitPrice, discount: p2.discount, taxable: p2.taxable, rateBp: p2.rateBp, cgst: p2.cgst, sgst: p2.sgst, igst: p2.igst, amount: p2.amount })),
      hsnSummary: hsnSummary(pl), taxable: tt.taxable, cgst: tt.cgst, sgst: tt.sgst, igst: tt.igst, roundOff: ro, total: tt.total + ro, ewayRequired: ew,
      ewayNo: ew && status === "delivered" ? String(between(100000, 999999)) + String(between(100000, 999999)) : "", ewayDate: ew && status === "delivered" ? invDate : null, ewayValidUntil: ew && status === "delivered" ? addDays(invDate, 1) : null,
      vehicleNo: ew && status === "delivered" ? veh.regNo : "", distanceKm: ew && status === "delivered" ? between(5, 25) : 0, createdBy: sp.id, createdAt: invT,
    };
    invoiceRows.push(invRow);
    num("invoice", branch, invT, (n) => (invRow.number = n));
    if (status === "delivered") {
      const dAt = at(delDate, `${slot.slice(0, 2)}:${String(between(10, 50))}`);
      dRow.dispatchedAt = new Date(dAt.getTime() - 90 * 60_000);
      dRow.deliveredAt = dAt;
      dRow.receivedBy = chance(0.7) ? cust.name : `${pick(["Mrs.", "Mr."])} ${pick(LAST)} (family)`;
      const due = o.total - o.paid;
      if (due > 0 && chance(0.9)) {
        const mode = pick(["cash", "upi", "upi"] as const);
        pay(due, dAt, mode, "balance", `Collected on delivery`, did);
        dRow.collected = due;
        dRow.collectAmount = due;
        dRow.collectedMode = mode;
      }
      for (const { row, spec } of olines) {
        if (spec.kind === "service") continue;
        row.delivered = spec.qty;
        if (spec.kind === "stock" && spec.loc && spec.v) {
          row.reserved = 0;
          inc(reservedM, k(spec.loc, spec.v.id), -spec.qty);
          inc(onHand, k(spec.loc, spec.v.id), -spec.qty);
          stockMoves.push({ locationId: spec.loc, variantId: spec.v.id, qty: -spec.qty, kind: "sale", unitCost: spec.cost, refType: "delivery", refId: did, at: dAt });
          salesOf.set(spec.v.id, (salesOf.get(spec.v.id) ?? 0) + spec.qty);
          pendingRestock.delete(spec.v.id);
        }
      }
      o.status = "delivered";
      (o as { deliveredAt?: Date }).deliveredAt = dAt;
      // service tickets on some delivered orders
      if (chance(0.2)) {
        const tDate = addDays(delDate, between(4, 50));
        if (tDate < today) {
          const line = olines.find((x) => x.spec.kind !== "service")!;
          const resolved = addDays(tDate, between(2, 8)) < today && chance(0.75);
          const tRow: Ins<typeof s.serviceTickets> = {
            number: "", branchId: branch.id, customerId: cust.id, orderId: id, orderLineId: line.row.id, item: line.row.description, issueType: pick(DEFAULT_SETTINGS.lists.issueTypes),
            description: pick(["Customer says it shakes when sitting.", "Drawer does not close fully.", "White marks on the top after a hot plate.", "Fabric seam opened near the arm.", "Door alignment uneven.", "Small crack near the joint."]),
            inWarranty: true, warrantyUntil: addDays(delDate, (line.spec.p?.warranty ?? 12) * 30), status: resolved ? pick(["resolved", "closed"] as const) : pick(["open", "scheduled", "in_progress"] as const),
            priority: pick(["normal", "normal", "high", "low"] as const), assignedTo: pick([fitter.id, carp1.id]), visitDate: addDays(tDate, between(1, 4)), resolution: resolved ? pick(["Joint re-glued and tightened on site.", "Channel replaced.", "Polish touch-up done.", "Seam re-stitched at workshop."]) : "",
            createdBy: sp.id, createdAt: at(tDate, hhmm(11, 18)), resolvedAt: resolved ? at(addDays(tDate, between(2, 8)), "16:00") : null,
          };
          ticketRows.push(tRow);
          num("ticket", branch, tRow.createdAt as Date, (n) => (tRow.number = n));
        }
      }
    } else {
      dRow.collectAmount = Math.max(0, o.total - o.paid);
    }
    return o;
  };

  /* ───────────── day-by-day simulation ───────────── */
  const sourceConv: Record<string, number> = { walk_in: 0.42, referral: 0.5, phone: 0.25, whatsapp: 0.22, website: 0.16, instagram: 0.12, justdial: 0.08, other: 0.15 };
  const srcPool = ["walk_in", "walk_in", "walk_in", "instagram", "instagram", "phone", "website", "whatsapp", "referral", "justdial"] as const;
  let custIdx = 0;
  const nextCustomer = () => customers[custIdx++ % customers.length];
  const priors = DEFAULT_SETTINGS.seasons.monthIndex;
  for (let d = days; d >= 1 && days > 0; d--) {
    const date = addDays(today, -d);
    const sf = priors[Number(date.slice(5, 7)) - 1];
    const wd = weekday(date);
    const wf = wd === 0 ? 1.45 : wd === 6 ? 1.2 : wd === 2 ? 0.55 : 1;
    if (d % 12 === 0) buyMaterials(date);
    // leads
    const nLeads = Math.round((2.2 + R() * 2.6) * sf * wf);
    for (let i = 0; i < nLeads; i++) {
      const src = pick(srcPool);
      const cust = nextCustomer();
      const sp = pick(salesStaff);
      const cat = pickCat();
      const created = at(date, hhmm(10, 20));
      const lid = uuid();
      const avg = prods.filter((p) => p.cat === cat).flatMap((p) => p.variants).reduce((a, v, _, arr) => a + v.price / arr.length, 0);
      const budget = chance(0.6) ? Math.round((avg * (0.5 + R())) / 100000) * 100000 : 0;
      const converts = chance(sourceConv[src] * (budget && budget < avg * 0.6 ? 0.5 : 1));
      const quoteAfter = between(0, 4);
      const quoteDate = addDays(date, quoteAfter);
      const reachesQuote = converts || chance(0.45);
      const decideAfter = between(1, 8);
      const decideDate = addDays(quoteDate, decideAfter);
      let stage: s.LeadStage = "new";
      const acts: Ins<typeof s.leadActivities>[] = [{ leadId: lid, kind: "note", note: `Lead created (${src.replace("_", " ")})`, by: sp.id, at: created }];
      if (src !== "walk_in" && addDays(date, 0) <= today) {
        acts.push({ leadId: lid, kind: src === "instagram" || src === "whatsapp" ? "whatsapp" : "call", note: pick(["Shared catalogue photos", "Discussed sizes and budget", "Invited to showroom", "Asked about EMI options"]), outcome: "interested", by: sp.id, at: new Date(created.getTime() + 3600_000 * between(1, 20)) });
        stage = "contacted";
      } else stage = "visited";
      let lostReason = "";
      let orderId: string | null = null;
      if (reachesQuote && quoteDate < today) {
        const lines = buildLines(quoteDate);
        if (lines.length) {
          const qid = uuid();
          const qCreated = at(quoteDate, hhmm(11, 19));
          const intra = cust.stateCode === "09";
          const disc = converts ? between(3, 10) : between(0, 6);
          for (const l of lines) if (l.kind !== "service") l.discount = Math.round((l.qty * l.unitPrice * disc) / 100 / 100) * 100;
          const { lines: pl, totals } = computeLines(lines.map((l) => ({ qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, rateBp: l.kind === "service" ? 1800 : l.p!.rateBp, hsn: l.kind === "service" ? "9987" : l.p!.hsn })), { mode: "inclusive", intra });
          const decided = decideDate < today;
          const valid = addDays(quoteDate, 15);
          const qStatus = converts && decided ? "converted" : decided ? (chance(0.5) ? "rejected" : "expired") : valid < today ? "expired" : "sent";
          const qRow = { id: qid, number: "", revision: 1, rootId: null, branchId: sp.branchId === PNK.id ? PNK.id : MRD.id, customerId: cust.id, leadId: lid, salespersonId: sp.id, status: qStatus as (typeof s.QUOTE_STATUSES)[number], validUntil: valid, priceMode: "inclusive" as const, subtotal: totals.subtotal, discount: totals.discount, taxable: totals.taxable, taxTotal: totals.tax, total: totals.total, terms: DEFAULT_SETTINGS.sales.quoteTerms, createdAt: qCreated, sentAt: qCreated };
          quoteRows.push(qRow);
          num("quote", sp.branchId === PNK.id ? PNK : MRD, qCreated, (n) => (qRow.number = n));
          lines.forEach((l, i) => quoteLineRows.push({ quoteId: qid, sort: i, kind: l.kind, productId: l.p?.id ?? null, variantId: l.v?.id ?? null, description: l.desc, specs: l.specs, qty: l.qty, unitPrice: l.unitPrice, discount: pl[i].discount, hsn: pl[i].hsn ?? "", taxRateBp: pl[i].rateBp, taxable: pl[i].taxable, tax: pl[i].tax, amount: pl[i].amount, estCost: l.cost }));
          acts.push({ leadId: lid, kind: "quote", note: `Quotation for ₹${Math.round(totals.total / 100).toLocaleString("en-IN")}`, by: sp.id, at: qCreated });
          stage = "quoted";
          // Quoted stock was "held" in the simulation; release it, the order re-reserves.
          for (const l of lines) if (l.kind === "stock" && l.loc && l.v) {
            inc(reservedM, k(l.loc, l.v.id), -l.qty);
            if (l.fromDisplay) inc(displayM, k(l.loc, l.v.id), l.qty);
            else inc(free, k(l.loc, l.v.id), l.qty);
          }
          if (qStatus === "converted") {
            const ok = lines.every((l) => l.kind !== "stock" || (l.fromDisplay ? (displayM.get(k(l.loc!, l.v!.id)) ?? 0) >= l.qty : (free.get(k(l.loc!, l.v!.id)) ?? 0) >= l.qty));
            if (ok) {
              for (const l of lines) if (l.kind === "stock" && l.loc && l.v) {
                if (l.fromDisplay) inc(displayM, k(l.loc, l.v.id), -l.qty);
                else inc(free, k(l.loc, l.v.id), -l.qty);
                inc(reservedM, k(l.loc, l.v.id), l.qty);
              }
              const o = makeOrder(decideDate, cust, sp, { id: qid, lines }, src === "website" ? "website" : src === "instagram" ? "instagram" : src === "phone" ? "phone" : "showroom");
              if (o) {
                orderId = o.id;
                (qRow as { orderId?: string }).orderId = o.id;
                stage = "won";
                acts.push({ leadId: lid, kind: "status", note: `Won: order created`, by: sp.id, at: at(decideDate, "13:00") });
              }
            } else qRow.status = "expired";
          }
          if (stage !== "won" && decided && qRow.status !== "sent") {
            if (chance(0.7)) {
              stage = "lost";
              lostReason = pick(DEFAULT_SETTINGS.lists.lostReasons);
              acts.push({ leadId: lid, kind: "status", note: `Lost: ${lostReason}`, by: sp.id, at: at(decideDate, "18:00") });
            } else stage = "negotiation";
          }
        }
      } else if (addDays(date, 10) < today && chance(0.6)) {
        stage = "lost";
        lostReason = pick(DEFAULT_SETTINGS.lists.lostReasons);
      }
      // Leads that went quiet for 3+ weeks are closed as lost (as a sales team would), so the open
      // list holds only live enquiries with follow-ups around today.
      if (!["won", "lost"].includes(stage) && addDays(date, 21) < today) {
        stage = "lost";
        lostReason = chance(0.6) ? "Not reachable" : "Postponed purchase";
      }
      const open = !["won", "lost"].includes(stage);
      const lastAct = acts[acts.length - 1].at as Date;
      leadsRows.push({
        id: lid, branchId: sp.branchId === PNK.id ? PNK.id : MRD.id, customerId: cust.id, name: cust.name, phone: cust.phone, source: src, interest: `${CATEGORIES.find((c) => c.slug === cat)!.name}${budget ? `, budget ₹${Math.round(budget / 100).toLocaleString("en-IN")}` : ""}`,
        categoryId: catIds.get(cat), budget, neededBy: chance(0.35) ? addDays(date, between(10, 90)) : null, stage, ownerId: sp.id,
        nextFollowUpAt: open ? at(addDays(today, between(-2, 4)), `${String(between(10, 18)).padStart(2, "0")}:00`) : null, lastContactAt: lastAct, lostReason, createdAt: created, externalRef: src === "website" ? `WEB-${lid.slice(0, 8)}` : null,
      });
      leadActs.push(...acts);
      void orderId;
    }
    // direct walk-in sales (no lead)
    const direct = Math.round((0.6 + R() * 1.4) * sf * wf);
    for (let i = 0; i < direct; i++) makeOrder(date, nextCustomer(), pick(salesStaff), null, "showroom");
  }
  // Pending purchase orders (open POs) for the live view.
  if (days > 0) buyMaterials(addDays(today, -1));

  /* ───────────── numbering ───────────── */
  numbering.sort((a, b) => a.t - b.t);
  const counters = new Map<string, number>();
  for (const n of numbering) {
    const key = counterKey(n.kind, n.branch.code, n.date);
    const v = (counters.get(key) ?? 0) + 1;
    counters.set(key, v);
    n.set(formatDocNumber(n.kind, n.kind === "invoice" ? n.branch.invoicePrefix : n.branch.code, n.date, v));
  }
  for (const r of labourRows) r.amount = Math.round((r.rate ?? 0) * Number(r.hours));

  /* ───────────── stock rows ───────────── */
  const stockRows: Ins<typeof s.stock>[] = [];
  const keys = new Set([...onHand.keys()]);
  for (const key of keys) {
    const [loc, v] = key.split("|");
    const oh = onHand.get(key) ?? 0;
    const rs = reservedM.get(key) ?? 0;
    const dp = Math.min(displayM.get(key) ?? 0, oh - rs);
    if (oh < 0 || rs < 0 || rs + dp > oh) throw new Error(`seed stock inconsistent at ${key}: ${oh}/${rs}/${dp}`);
    stockRows.push({ locationId: loc, variantId: v, onHand: oh, reserved: rs, display: Math.max(0, dp) });
  }
  const matStockRows = [...matQty].map(([materialId, q]) => ({ locationId: L.ws.id, materialId, qty: Math.round(q * 1000) / 1000 }));
  // Plant two low materials for the dashboard (still non-negative).
  for (const code of ["HW-BEDLIFT", "FB-CHENILLE"]) {
    const m = matByCode.get(code)!;
    const row = matStockRows.find((r) => r.materialId === m.id);
    if (row && row.qty > m.reorder * 0.5) {
      const drop = Math.round((row.qty - m.reorder * 0.4) * 1000) / 1000;
      row.qty = Math.round((row.qty - drop) * 1000) / 1000;
      matMoves.push({ locationId: L.ws.id, materialId: m.id, qty: -drop, kind: "adjust", note: "Damaged in monsoon storage (count correction)", by: godown.id, at: at(addDays(today, -3), "18:00") });
    }
  }
  for (const r of matStockRows) if (r.qty < 0) {
    matMoves.push({ locationId: L.ws.id, materialId: r.materialId, qty: -r.qty + 5, kind: "adjust", note: "Physical count correction", by: godown.id, at: at(addDays(today, -1), "18:30") });
    r.qty = 5;
  }

  /* ───────────── transfers + audit samples (live) ───────────── */
  const transferRows: Ins<typeof s.transfers>[] = [];
  const transferLineRows: Ins<typeof s.transferLines>[] = [];
  if (days > 0) {
    const sofa = prods.find((p) => p.cat === "sofas")!.variants[1];
    const gKey = k(L.godown.id, sofa.id);
    if ((free.get(gKey) ?? 0) >= 1) {
      const tid = uuid();
      const tAt = at(today, "09:40");
      const tr: Ins<typeof s.transfers> = { id: tid, number: "", fromLocationId: L.godown.id, toLocationId: L.floor.id, status: "in_transit", note: "New display piece for the showroom", createdBy: godown.id, createdAt: tAt };
      transferRows.push(tr);
      transferLineRows.push({ transferId: tid, variantId: sofa.id, qty: 1, display: true });
      const row = stockRows.find((r) => r.locationId === L.godown.id && r.variantId === sofa.id)!;
      row.onHand = (row.onHand ?? 0) - 1;
      stockMoves.push({ locationId: L.godown.id, variantId: sofa.id, qty: -1, kind: "transfer_out", refType: "transfer", refId: tid, by: godown.id, at: tAt });
      const n = (counters.get(counterKey("transfer", PNK.code, today)) ?? 0) + 1;
      counters.set(counterKey("transfer", PNK.code, today), n);
      tr.number = formatDocNumber("transfer", PNK.code, today, n);
    }
    auditRows.push(
      { userId: owner.id, userName: owner.name, action: "settings.save", entity: "settings", entityId: "pricing", details: { fields: ["marginRules"] }, at: at(addDays(today, -20), "21:10") },
      { userId: sales1.id, userName: sales1.name, branchId: MRD.id, action: "quote.discount_override_denied", entity: "quote", details: { pct: 14 }, at: at(addDays(today, -6), "17:42") },
      { userId: accounts.id, userName: accounts.name, action: "invoice.eway_saved", entity: "invoice", details: {}, at: at(addDays(today, -2), "11:05") },
    );
  }

  // Commission payouts for complete past months.
  const commissionRows: Ins<typeof s.commissionPayouts>[] = [];
  const months = [...new Set(orderRows.filter((o) => o.status === "delivered").map((o) => dateOf((o as { deliveredAt?: Date }).deliveredAt ?? new Date()).slice(0, 7)))].filter((m) => m < today.slice(0, 7)).sort();
  for (const m of months.slice(0, -1)) {
    for (const sp of [sales1, sales2, sales3]) {
      const taxable = orderRows.filter((o) => o.salespersonId === sp.id && o.status === "delivered" && dateOf((o as { deliveredAt?: Date }).deliveredAt!).startsWith(m)).reduce((a, o) => a + (o.taxable ?? 0), 0);
      const amount = Math.round((taxable * (sp.commissionBp ?? 0)) / 10000);
      if (amount > 0) commissionRows.push({ userId: sp.id, month: m, amount, note: "Paid with salary", paidBy: accounts.id, paidAt: at(`${m}-28`, "18:00") });
    }
  }

  /* ───────────── insert ───────────── */
  await insertChunks(db, s.customers, customers);
  await insertChunks(db, s.leads, leadsRows);
  await insertChunks(db, s.leadActivities, leadActs);
  await insertChunks(db, s.quotes, quoteRows);
  await insertChunks(db, s.quoteLines, quoteLineRows);
  await insertChunks(db, s.orders, orderRows.map((o) => {
    const { _exchange, ...rest } = o as typeof o & { _exchange?: unknown };
    void _exchange;
    return rest;
  }));
  await insertChunks(db, s.orderLines, orderLineRows);
  await insertChunks(db, s.jobCards, jobRows);
  await insertChunks(db, s.jobStageLog, stageRows);
  await insertChunks(db, s.jobMaterials, jobMatRows);
  await insertChunks(db, s.jobLabour, labourRows);
  await insertChunks(db, s.purchases, purchaseRows);
  await insertChunks(db, s.purchaseLines, purchaseLineRows);
  await insertChunks(db, s.supplierPayments, supplierPays);
  await insertChunks(db, s.deliveries, deliveryRows);
  await insertChunks(db, s.deliveryLines, deliveryLineRows);
  await insertChunks(db, s.payments, paymentRows);
  await insertChunks(db, s.invoices, invoiceRows);
  await insertChunks(db, s.financeCases, financeRows);
  await insertChunks(db, s.exchanges, exchangeRows);
  await insertChunks(db, s.serviceTickets, ticketRows);
  await insertChunks(db, s.stock, stockRows);
  await insertChunks(db, s.stockMoves, stockMoves);
  await insertChunks(db, s.materialStock, matStockRows);
  await insertChunks(db, s.materialMoves, matMoves);
  await insertChunks(db, s.transfers, transferRows);
  await insertChunks(db, s.transferLines, transferLineRows);
  await insertChunks(db, s.commissionPayouts, commissionRows);
  await insertChunks(db, s.auditLog, auditRows);
  counters.set("customer", customers.length);
  await insertChunks(db, s.counters, [...counters].map(([key, value]) => ({ key, value })));
  // Customer codes continue after the seeded ones.
  await db.execute(sql`select 1`);
  return { skipped: false, orders: orderCount };
}

function dateOf(d: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

async function insertChunks<T extends object>(db: DB, table: Parameters<DB["insert"]>[0], rows: T[], size = 400) {
  for (let i = 0; i < rows.length; i += size) await db.insert(table).values(rows.slice(i, i + size) as never);
}
