import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import * as s from "@/db/schema";
import { createQuote, convertQuote, createOrder, cancelOrder } from "@/server/sales";
import { receivePayment, refundPayment, issueInvoice, cancelInvoice, setEway, createFinanceCase, setFinanceStatus, applyExchangeCredit } from "@/server/money";
import { moveStage, issueToJob, returnFromJob, logLabour, actualCost, createJobCard } from "@/server/workshop";
import { scheduleDelivery, dispatchDelivery, completeDelivery, dispatchBlockers, failDelivery } from "@/server/deliveries";
import { adjustStock, setDisplay, createTransfer, receiveTransfer, reserveStock } from "@/server/stock";
import { createPurchase, receivePurchase, createTicket, proposeExchange, approveExchange, createLead, addLeadActivity, upsertCustomer, supplierDue, paySupplier } from "@/server/backoffice";
import { saveImage } from "@/server/catalogue";
import { apiCreateOrder, apiLead, listProducts, stockForSkus } from "@/server/api";
import { askData, deadStockAdvice, priceAdvice, scoredLeads, workshopDelays } from "@/server/ai";
import { getSetting, saveSetting } from "@/lib/settings";
import { addDays, todayIST } from "@/lib/time";
import { fixture } from "./helpers";

type F = Awaited<ReturnType<typeof fixture>>;
let f: F;
const jpeg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(100, 2)]);

beforeAll(async () => {
  f = await fixture();
}, 120_000);

/** A stock variant with free units at some sellable location (from the seeded opening stock). */
async function freeVariant(minFree = 1, buyIn = true) {
  const rows = await f.db
    .select({ v: s.productVariants, st: s.stock, p: s.products })
    .from(s.stock)
    .innerJoin(s.productVariants, eq(s.productVariants.id, s.stock.variantId))
    .innerJoin(s.products, eq(s.products.id, s.productVariants.productId))
    .innerJoin(s.locations, eq(s.locations.id, s.stock.locationId))
    .where(and(eq(s.locations.sellable, true), eq(s.products.kind, buyIn ? "stock" : "both")));
  const r = rows.find((x) => x.st.onHand - x.st.reserved - x.st.display >= minFree);
  if (!r) throw new Error("no free stock in fixture");
  return r;
}

async function newCustomer(stateCode = "09") {
  const phone = `9001${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`;
  return (await upsertCustomer(f.db, { name: "Test Buyer", phone, stateCode, address: "1 Test Lane", pincode: "208002" })).id;
}

describe("quotations", () => {
  it("creates, revises (old one superseded, -R2 number) and converts into an order", async () => {
    const r = await freeVariant(1);
    const customerId = await newCustomer();
    const q1 = await createQuote(f.db, { branchId: f.mrd.id, customerId, priceMode: "inclusive", lines: [{ kind: "stock", variantId: r.v.id, qty: 1, unitPrice: r.v.price }] }, f.actor, { unlimited: true });
    expect(q1.number).toMatch(/^MRD-Q\/\d\d-\d\d\/\d{4}$/);
    expect(q1.total).toBe(r.v.price);
    const q2 = await createQuote(f.db, { branchId: f.mrd.id, customerId, priceMode: "inclusive", lines: [{ kind: "stock", variantId: r.v.id, qty: 1, unitPrice: r.v.price, discount: 10000 }] }, f.actor, { unlimited: true, reviseOf: q1.id });
    expect(q2.number).toBe(`${q1.number}-R2`);
    const [old] = await f.db.select().from(s.quotes).where(eq(s.quotes.id, q1.id));
    expect(old.status).toBe("superseded");
    await expect(createQuote(f.db, { branchId: f.mrd.id, customerId, priceMode: "inclusive", lines: [{ kind: "stock", variantId: r.v.id, qty: 1, unitPrice: r.v.price }] }, f.actor, { unlimited: true, reviseOf: q1.id })).rejects.toThrow(/newer revision/);
    const before = await f.stockOf(r.st.locationId, r.v.id);
    const o = await convertQuote(f.db, { quoteId: q2.id }, f.actor);
    expect(o.total).toBe(r.v.price - 10000);
    const [q2b] = await f.db.select().from(s.quotes).where(eq(s.quotes.id, q2.id));
    expect(q2b.status).toBe("converted");
    expect(q2b.orderId).toBe(o.id);
    const after = await f.stockOf((await f.db.select().from(s.orderLines).where(eq(s.orderLines.orderId, o.id)))[0].locationId!, r.v.id);
    expect(after.reserved).toBeGreaterThanOrEqual(1);
    void before;
    await expect(convertQuote(f.db, { quoteId: q2.id }, f.actor)).rejects.toThrow(/already an order/);
  });

  it("sales staff: discount above the limit and price below the floor need the owner", async () => {
    const r = await freeVariant(1);
    const customerId = await newCustomer();
    const big = Math.round(r.v.price * 0.2);
    await expect(createQuote(f.db, { branchId: f.mrd.id, customerId, priceMode: "inclusive", lines: [{ kind: "stock", variantId: r.v.id, qty: 1, unitPrice: r.v.price, discount: big }] }, f.actor, { unlimited: false })).rejects.toThrow(/over 10%/);
    await expect(createQuote(f.db, { branchId: f.mrd.id, customerId, priceMode: "inclusive", lines: [{ kind: "stock", variantId: r.v.id, qty: 1, unitPrice: Math.round(r.v.avgCost * 0.9) }] }, f.actor, { unlimited: false })).rejects.toThrow(/below the floor/);
    const ok = await createQuote(f.db, { branchId: f.mrd.id, customerId, priceMode: "inclusive", lines: [{ kind: "stock", variantId: r.v.id, qty: 1, unitPrice: r.v.price, discount: big }] }, f.actor, { unlimited: true });
    expect(ok.discount).toBe(big);
  });

  it("an expired quotation cannot be converted", async () => {
    const r = await freeVariant(1);
    const q = await createQuote(f.db, { branchId: f.mrd.id, customerId: await newCustomer(), priceMode: "inclusive", lines: [{ kind: "stock", variantId: r.v.id, qty: 1, unitPrice: r.v.price }] }, f.actor, { unlimited: true });
    await f.db.update(s.quotes).set({ validUntil: addDays(todayIST(), -1) }).where(eq(s.quotes.id, q.id));
    await expect(convertQuote(f.db, { quoteId: q.id }, f.actor)).rejects.toThrow(/expired/);
  });
});

describe("orders, stock and job cards", () => {
  it("stock lines reserve; custom lines open a job card with the BOM exploded; out-of-stock is refused", async () => {
    const r = await freeVariant(1);
    const bed = await f.product("CU-001");
    const [bedV] = await f.db.select().from(s.productVariants).where(eq(s.productVariants.productId, bed.id));
    const before = await f.stockOf(r.st.locationId, r.v.id);
    const o = await createOrder(
      f.db,
      { branchId: f.mrd.id, customerId: await newCustomer(), priceMode: "inclusive", lines: [{ kind: "stock", variantId: r.v.id, qty: 1, unitPrice: r.v.price, locationId: r.st.locationId }, { kind: "custom", variantId: bedV.id, productId: bed.id, qty: 1, unitPrice: 5_200_000, specs: { l: 84, w: 78, h: 42, wood: "Teak (Sagwan)" } }] },
      f.actor,
      { unlimited: true },
    );
    expect((await f.stockOf(r.st.locationId, r.v.id)).reserved).toBe(before.reserved + 1);
    const [o2] = await f.db.select().from(s.orders).where(eq(s.orders.id, o.id));
    expect(o2.status).toBe("in_production");
    const [jc] = await f.db.select().from(s.jobCards).where(eq(s.jobCards.orderId, o.id));
    expect(jc.number).toMatch(/^PNK-JC\//);
    expect(jc.branchId).toBe(f.pnk.id);
    const mats = await f.db.select().from(s.jobMaterials).where(eq(s.jobMaterials.jobCardId, jc.id));
    expect(mats.length).toBeGreaterThan(3);
    expect(jc.estHours).toBeGreaterThan(0);
    await expect(createOrder(f.db, { branchId: f.mrd.id, customerId: await newCustomer(), priceMode: "inclusive", lines: [{ kind: "stock", variantId: r.v.id, qty: 999, unitPrice: r.v.price, locationId: r.st.locationId }] }, f.actor, { unlimited: true })).rejects.toThrow(/left|out of stock/i);
  });

  it("display pieces are protected unless sold as display; cancel puts them back on display", async () => {
    const [d] = await f.db.select().from(s.stock).where(and(eq(s.stock.locationId, (await f.loc("MRD-SR")).id)));
    const disp = (await f.db.select().from(s.stock).where(eq(s.stock.locationId, (await f.loc("MRD-SR")).id))).find((x) => x.display > 0)!;
    void d;
    const [v] = await f.db.select().from(s.productVariants).where(eq(s.productVariants.id, disp.variantId));
    const free = disp.onHand - disp.reserved - disp.display;
    if (free === 0) await expect(reserveStock(f.db, { locationId: disp.locationId, variantId: disp.variantId, qty: 1 })).rejects.toThrow(/stock/i);
    const o = await createOrder(f.db, { branchId: f.mrd.id, customerId: await newCustomer(), priceMode: "inclusive", lines: [{ kind: "stock", variantId: v.id, qty: 1, unitPrice: v.price, locationId: disp.locationId, fromDisplay: true }] }, f.actor, { unlimited: true });
    expect((await f.stockOf(disp.locationId, v.id)).display).toBe(disp.display - 1);
    await cancelOrder(f.db, { orderId: o.id, reason: "Customer changed mind" }, f.actor);
    const after = await f.stockOf(disp.locationId, v.id);
    expect(after.display).toBe(disp.display);
    expect(after.reserved).toBe(disp.reserved);
  });

  it("workshop: no skipping stages without a supervisor, material issue is limited by stock, completion makes the order ready", async () => {
    const shoe = await f.product("CU-007");
    const [sv] = await f.db.select().from(s.productVariants).where(eq(s.productVariants.productId, shoe.id));
    const o = await createOrder(f.db, { branchId: f.mrd.id, customerId: await newCustomer(), priceMode: "inclusive", lines: [{ kind: "custom", variantId: sv.id, productId: shoe.id, qty: 1, unitPrice: 1_200_000, specs: {} }] }, f.actor, { unlimited: true });
    const [jc] = await f.db.select().from(s.jobCards).where(eq(s.jobCards.orderId, o.id));
    const ws = await getSetting(f.db, "workshop");
    await expect(moveStage(f.db, { jobCardId: jc.id, stage: ws.stages[3].id, allowSkip: false }, f.actor)).rejects.toThrow(/skipped/);
    await moveStage(f.db, { jobCardId: jc.id, stage: ws.stages[1].id, allowSkip: false }, f.actor);
    const store = await f.loc("PNK-WS");
    const ply = await f.material("PLY-BWP18");
    const have = await f.matQty(store.id, ply.id);
    await expect(issueToJob(f.db, { jobCardId: jc.id, materialId: ply.id, locationId: store.id, qty: have + 1000 }, f.actor)).rejects.toThrow(/Not enough/);
    await issueToJob(f.db, { jobCardId: jc.id, materialId: ply.id, locationId: store.id, qty: 2 }, f.actor);
    expect(await f.matQty(store.id, ply.id)).toBeCloseTo(have - 2, 3);
    await expect(returnFromJob(f.db, { jobCardId: jc.id, materialId: ply.id, locationId: store.id, qty: 5 }, f.actor)).rejects.toThrow(/more than was issued/);
    await returnFromJob(f.db, { jobCardId: jc.id, materialId: ply.id, locationId: store.id, qty: 0.5 }, f.actor);
    const carp = await f.user("carpenter@darukala.demo");
    await logLabour(f.db, { jobCardId: jc.id, userId: carp.id, hours: 6 });
    await expect(logLabour(f.db, { jobCardId: jc.id, userId: carp.id, hours: 20 })).rejects.toThrow(/between 0 and 16/);
    const cost = await actualCost(f.db, jc.id);
    expect(cost.labour).toBe(6 * carp.labourRate);
    expect(cost.material).toBe(Math.round(1.5 * ply.avgCost));
    await moveStage(f.db, { jobCardId: jc.id, stage: ws.stages[ws.stages.length - 1].id, allowSkip: true }, f.actor);
    const [done] = await f.db.select().from(s.jobCards).where(eq(s.jobCards.id, jc.id));
    expect(done.status).toBe("done");
    const [o2] = await f.db.select().from(s.orders).where(eq(s.orders.id, o.id));
    expect(o2.status).toBe("ready");
    await expect(moveStage(f.db, { jobCardId: jc.id, stage: ws.stages[0].id, allowSkip: true }, f.actor)).rejects.toThrow(/done/);
  });

  it("production for stock adds finished pieces at actual cost when the job card completes", async () => {
    const sofa = await f.product("SF-001");
    const [v] = await f.db.select().from(s.productVariants).where(eq(s.productVariants.productId, sofa.id));
    const gd = await f.loc("PNK-GD");
    const before = await f.stockOf(gd.id, v.id);
    const jc = await f.db.transaction((tx) => createJobCard(tx, { branchId: f.pnk.id, productId: sofa.id, variantId: v.id, title: "Stock run", specs: {}, qty: 2, forStock: true, stockLocationId: gd.id }, f.actor));
    const ws = await getSetting(f.db, "workshop");
    await moveStage(f.db, { jobCardId: jc.id, stage: ws.stages[ws.stages.length - 1].id, allowSkip: true }, f.actor);
    expect((await f.stockOf(gd.id, v.id)).onHand).toBe(before.onHand + 2);
  });

  it("transfers move free stock only; adjustments protect reserved and display units", async () => {
    const r = await freeVariant(2);
    const to = r.st.locationId === (await f.loc("PNK-GD")).id ? await f.loc("MRD-BS") : await f.loc("PNK-GD");
    const before = await f.stockOf(r.st.locationId, r.v.id);
    const tr = await createTransfer(f.db, { fromLocationId: r.st.locationId, toLocationId: to.id, note: "", lines: [{ variantId: r.v.id, qty: 1 }] }, f.actor);
    expect(tr.number).toMatch(/-TR\//);
    expect((await f.stockOf(r.st.locationId, r.v.id)).onHand).toBe(before.onHand - 1);
    const destBefore = await f.stockOf(to.id, r.v.id);
    await receiveTransfer(f.db, { transferId: tr.id }, f.actor);
    expect((await f.stockOf(to.id, r.v.id)).onHand).toBe(destBefore.onHand + 1);
    await expect(receiveTransfer(f.db, { transferId: tr.id }, f.actor)).rejects.toThrow(/already received/);
    const now = await f.stockOf(r.st.locationId, r.v.id);
    await expect(adjustStock(f.db, { locationId: r.st.locationId, variantId: r.v.id, delta: -(now.onHand + 1), reason: "count" }, f.actor)).rejects.toThrow(/protected|free stock/);
    await expect(setDisplay(f.db, { locationId: r.st.locationId, variantId: r.v.id, display: now.onHand + 5 })).rejects.toThrow(/cannot exceed/);
  });

  it("purchases: partial receipt, weighted-average cost and supplier dues", async () => {
    const m = await f.material("FM-40HR");
    const [sup] = await f.db.select().from(s.suppliers).limit(1);
    const store = await f.loc("PNK-WS");
    const before = await f.matQty(store.id, m.id);
    const p = await createPurchase(f.db, { branchId: f.pnk.id, supplierId: sup.id, locationId: store.id, lines: [{ materialId: m.id, qty: 10, unitCost: m.avgCost * 2, taxRateBp: 1800 }] }, f.actor);
    const [line] = await f.db.select().from(s.purchaseLines).where(eq(s.purchaseLines.purchaseId, p.id));
    await expect(receivePurchase(f.db, { purchaseId: p.id, supplierInvoice: "", lines: [{ lineId: line.id, qty: 4 }] }, f.actor)).rejects.toThrow(/invoice/);
    await receivePurchase(f.db, { purchaseId: p.id, supplierInvoice: "INV-1", lines: [{ lineId: line.id, qty: 4 }] }, f.actor);
    expect(await f.matQty(store.id, m.id)).toBeCloseTo(before + 4, 3);
    const [m2] = await f.db.select().from(s.materials).where(eq(s.materials.id, m.id));
    expect(m2.avgCost).toBe(Math.round((m.avgCost * before + m.avgCost * 2 * 4) / (before + 4)));
    await expect(receivePurchase(f.db, { purchaseId: p.id, supplierInvoice: "INV-1", lines: [{ lineId: line.id, qty: 7 }] }, f.actor)).rejects.toThrow(/more than ordered/);
    const [p2] = await f.db.select().from(s.purchases).where(eq(s.purchases.id, p.id));
    expect(p2.status).toBe("partly_received");
    const due = await supplierDue(f.db, sup.id);
    expect(due).toBeGreaterThan(0);
    await expect(paySupplier(f.db, { supplierId: sup.id, amount: due + 1, mode: "bank" }, f.actor)).rejects.toThrow(/More than/);
    await paySupplier(f.db, { supplierId: sup.id, amount: due, mode: "bank" }, f.actor);
    expect(await supplierDue(f.db, sup.id)).toBe(0);
  });
});

describe("money: payments, EMI, exchange and invoices", () => {
  async function stockOrder(stateCode = "09") {
    const r = await freeVariant(1);
    const customerId = await newCustomer(stateCode);
    return createOrder(f.db, { branchId: f.mrd.id, customerId, priceMode: "inclusive", lines: [{ kind: "stock", variantId: r.v.id, qty: 1, unitPrice: r.v.price, locationId: r.st.locationId }] }, f.actor, { unlimited: true });
  }

  it("advance + balance, never above the total, idempotent by key; refunds limited to what was paid", async () => {
    const o = await stockOrder();
    const a = await receivePayment(f.db, { orderId: o.id, amount: 100_000, mode: "upi", reference: "UTR1", idemKey: `t-${o.id}-1` }, f.actor);
    expect(a.payment.kind).toBe("advance");
    expect(a.payment.number).toMatch(/^MRD-RC\//);
    const again = await receivePayment(f.db, { orderId: o.id, amount: 100_000, mode: "upi", reference: "UTR1", idemKey: `t-${o.id}-1` }, f.actor);
    expect(again.duplicate).toBe(true);
    await expect(receivePayment(f.db, { orderId: o.id, amount: o.total, mode: "cash", idemKey: `t-${o.id}-2` }, f.actor)).rejects.toThrow(/more than the balance/);
    await receivePayment(f.db, { orderId: o.id, amount: o.total - 100_000, mode: "cash", idemKey: `t-${o.id}-3` }, f.actor);
    const [o2] = await f.db.select().from(s.orders).where(eq(s.orders.id, o.id));
    expect(o2.paid).toBe(o.total);
    await expect(receivePayment(f.db, { orderId: o.id, amount: 1, mode: "cash", idemKey: `t-${o.id}-4` }, f.actor)).rejects.toThrow(/fully paid/);
    await expect(refundPayment(f.db, { orderId: o.id, amount: o.total + 1, mode: "upi", note: "test", idemKey: `t-${o.id}-r1` }, f.actor)).rejects.toThrow(/more than the amount paid/);
    await refundPayment(f.db, { orderId: o.id, amount: 50_000, mode: "upi", note: "goodwill", idemKey: `t-${o.id}-r2` }, f.actor);
    const [o3] = await f.db.select().from(s.orders).where(eq(s.orders.id, o.id));
    expect(o3.paid).toBe(o.total - 50_000);
  });

  it("EMI: the financed amount is credited on disbursal and the subvention is recorded", async () => {
    const o = await stockOrder();
    const fin = await getSetting(f.db, "finance");
    const fc = await createFinanceCase(f.db, { orderId: o.id, partner: fin.partners[0].name, financed: o.total, downPayment: 0, tenureMonths: 9 }, f.actor);
    await expect(createFinanceCase(f.db, { orderId: o.id, partner: fin.partners[0].name, financed: 1000, downPayment: 0, tenureMonths: 9 }, f.actor)).rejects.toThrow(/open finance case/);
    await setFinanceStatus(f.db, { caseId: fc.id, status: "disbursed" }, f.actor);
    const [o2] = await f.db.select().from(s.orders).where(eq(s.orders.id, o.id));
    expect(o2.paid).toBe(o.total);
    const [fc2] = await f.db.select().from(s.financeCases).where(eq(s.financeCases.id, fc.id));
    expect(fc2.disbursedAmount).toBe(Math.round(o.total * (1 - fin.partners[0].subventionBp / 10000)));
    await expect(setFinanceStatus(f.db, { caseId: fc.id, status: "disbursed" }, f.actor)).rejects.toThrow(/already disbursed/);
  });

  it("exchange: only approved values give credit, once", async () => {
    const o = await stockOrder();
    const ex = await proposeExchange(f.db, { branchId: f.mrd.id, customerId: o.customerId, orderId: o.id, item: "Old sofa", category: "sofa", condition: "fair", ageYears: 8, offered: 300_000 }, f.actor);
    await expect(applyExchangeCredit(f.db, { exchangeId: ex.id }, f.actor)).rejects.toThrow(/approved/);
    await approveExchange(f.db, { exchangeId: ex.id, approvedValue: 250_000 }, f.actor);
    const r1 = await applyExchangeCredit(f.db, { exchangeId: ex.id }, f.actor);
    const r2 = await applyExchangeCredit(f.db, { exchangeId: ex.id }, f.actor);
    expect(r1.payment.mode).toBe("exchange");
    expect(r2.duplicate).toBe(true);
    const [o2] = await f.db.select().from(s.orders).where(eq(s.orders.id, o.id));
    expect(o2.paid).toBe(250_000);
  });

  it("tax invoice: CGST+SGST in UP, IGST out of state, one per order, e-way flag above ₹50,000, cancel then re-issue", async () => {
    const o = await stockOrder("09");
    const inv = await issueInvoice(f.db, { orderId: o.id }, f.actor);
    expect(inv.number).toMatch(/^MRD\/\d\d-\d\d\/\d{5}$/);
    expect(inv.cgst + inv.sgst).toBe(o.taxTotal);
    expect(inv.igst).toBe(0);
    expect(inv.total % 100).toBe(0);
    expect(inv.ewayRequired).toBe(inv.total > 5_000_000);
    await expect(issueInvoice(f.db, { orderId: o.id }, f.actor)).rejects.toThrow(/already issued/);
    await expect(setEway(f.db, { invoiceId: inv.id, ewayNo: "123", vehicleNo: "UP78XX0001", distanceKm: 10 })).rejects.toThrow(/12 digits/);
    await setEway(f.db, { invoiceId: inv.id, ewayNo: "123456789012", vehicleNo: "UP 78 XX 0001", distanceKm: 250 });
    const [e] = await f.db.select().from(s.invoices).where(eq(s.invoices.id, inv.id));
    expect(e.vehicleNo).toBe("UP78XX0001");
    expect(e.ewayValidUntil).toBe(addDays(e.ewayDate!, 2));
    await cancelInvoice(f.db, { invoiceId: inv.id, reason: "Wrong GSTIN" });
    const inv2 = await issueInvoice(f.db, { orderId: o.id, buyerGstin: "09AAAAB1234C1Z5" }, f.actor);
    expect(inv2.number).not.toBe(inv.number);
    expect(inv2.buyerGstin).toBe("09AAAAB1234C1Z5");
    const delhi = await stockOrder("07");
    const inv3 = await issueInvoice(f.db, { orderId: delhi.id }, f.actor);
    expect(inv3.intra).toBe(false);
    expect(inv3.igst).toBe(delhi.taxTotal);
    expect(inv3.cgst).toBe(0);
  });
});

describe("delivery and proof of delivery", () => {
  it("cannot dispatch without an invoice (and e-way bill when over ₹50,000); POD needs photo + signature; stock leaves on delivery", async () => {
    const r = await freeVariant(1);
    const o = await createOrder(f.db, { branchId: f.mrd.id, customerId: await newCustomer(), priceMode: "inclusive", lines: [{ kind: "stock", variantId: r.v.id, qty: 1, unitPrice: 6_000_000, locationId: r.st.locationId }] }, f.actor, { unlimited: true });
    const [line] = await f.db.select().from(s.orderLines).where(eq(s.orderLines.orderId, o.id));
    const ds = await getSetting(f.db, "delivery");
    await expect(scheduleDelivery(f.db, { orderId: o.id, kind: "delivery", scheduledDate: todayIST(), slot: "25:00-26:00", lines: [{ orderLineId: line.id, qty: 1 }] }, f.actor)).rejects.toThrow(/slot/);
    await expect(scheduleDelivery(f.db, { orderId: o.id, kind: "delivery", scheduledDate: todayIST(), slot: ds.slots[0], lines: [{ orderLineId: line.id, qty: 2 }] }, f.actor)).rejects.toThrow(/left to schedule/);
    const d = await scheduleDelivery(f.db, { orderId: o.id, kind: "installation", scheduledDate: todayIST(), slot: ds.slots[0], collectAmount: o.total, lines: [{ orderLineId: line.id, qty: 1 }] }, f.actor);
    expect(d.number).toMatch(/-DL\//);
    // Regression: the crew needs a contact; it defaults to the order's customer.
    expect(d.contactName).toBe("Test Buyer");
    expect(d.contactPhone).toMatch(/^9\d{9}$/);
    expect((await dispatchBlockers(f.db, d.id)).join(" ")).toMatch(/invoice/);
    const inv = await issueInvoice(f.db, { orderId: o.id }, f.actor);
    expect(inv.ewayRequired).toBe(true);
    await expect(dispatchDelivery(f.db, { deliveryId: d.id }, f.actor)).rejects.toThrow(/e-way bill/);
    await dispatchDelivery(f.db, { deliveryId: d.id, ewayNo: "987654321012" }, f.actor);
    const photo = await saveImage(f.db, { bytes: jpeg(), kind: "pod_photo", refType: "delivery", refId: d.id, userId: f.owner.id });
    const sig = await saveImage(f.db, { bytes: png(), kind: "signature", refType: "delivery", refId: d.id, userId: f.owner.id });
    await expect(completeDelivery(f.db, { deliveryId: d.id, receivedBy: "Mr Test", photoId: "", signatureId: sig, idemKey: `pod-${d.id}` }, f.actor)).rejects.toThrow(/photo/);
    const before = await f.stockOf(r.st.locationId, r.v.id);
    await completeDelivery(f.db, { deliveryId: d.id, receivedBy: "Mr Test", photoId: photo, signatureId: sig, collected: o.total, collectedMode: "upi", idemKey: `pod-${d.id}` }, f.actor);
    const after = await f.stockOf(r.st.locationId, r.v.id);
    expect(after.onHand).toBe(before.onHand - 1);
    expect(after.reserved).toBe(before.reserved - 1);
    const [o2] = await f.db.select().from(s.orders).where(eq(s.orders.id, o.id));
    expect(o2.status).toBe("delivered");
    expect(o2.paid).toBe(o.total);
    // Delivering twice changes nothing.
    await completeDelivery(f.db, { deliveryId: d.id, receivedBy: "Mr Test", photoId: photo, signatureId: sig, collected: o.total, collectedMode: "upi", idemKey: `pod-${d.id}` }, f.actor);
    expect((await f.stockOf(r.st.locationId, r.v.id)).onHand).toBe(after.onHand);
    await expect(saveImage(f.db, { bytes: Buffer.from("<svg></svg>"), kind: "pod_photo", refType: "x", refId: "x", userId: null })).rejects.toThrow(/JPEG, PNG or WebP/);
  });

  it("an invoiced order cannot be cancelled until the invoice is cancelled", async () => {
    const r = await freeVariant(1);
    const o = await createOrder(f.db, { branchId: f.mrd.id, customerId: await newCustomer(), priceMode: "inclusive", lines: [{ kind: "stock", variantId: r.v.id, qty: 1, unitPrice: r.v.price, locationId: r.st.locationId }] }, f.actor, { unlimited: true });
    const inv = await issueInvoice(f.db, { orderId: o.id }, f.actor);
    await expect(cancelOrder(f.db, { orderId: o.id, reason: "Customer changed mind" }, f.actor)).rejects.toThrow(/Cancel the invoice first/);
    await cancelInvoice(f.db, { invoiceId: inv.id, reason: "Order cancelled" });
    await cancelOrder(f.db, { orderId: o.id, reason: "Customer changed mind" }, f.actor);
    expect((await f.db.select().from(s.orders).where(eq(s.orders.id, o.id)))[0].status).toBe("cancelled");
  });

  it("pickup and service-visit trips carry the customer's contact and address", async () => {
    const customerId = await newCustomer();
    const ex = await proposeExchange(f.db, { branchId: f.mrd.id, customerId, item: "Old diwan", category: "bed", condition: "fair", ageYears: 9, offered: 150_000 }, f.actor);
    await approveExchange(f.db, { exchangeId: ex.id, approvedValue: 150_000 }, f.actor);
    const ds = await getSetting(f.db, "delivery");
    const d = await scheduleDelivery(f.db, { exchangeId: ex.id, branchId: f.pnk.id, kind: "pickup", scheduledDate: todayIST(), slot: ds.slots[2] }, f.actor);
    expect(d.contactName).toBe("Test Buyer");
    expect(d.address).toContain("1 Test Lane");
    expect(d.pincode).toBe("208002");
  });

  it("custom pieces cannot leave before their job card is done; a failed trip keeps the reservation", async () => {
    const shoe = await f.product("CU-009");
    const [sv] = await f.db.select().from(s.productVariants).where(eq(s.productVariants.productId, shoe.id));
    const o = await createOrder(f.db, { branchId: f.mrd.id, customerId: await newCustomer(), priceMode: "inclusive", lines: [{ kind: "custom", variantId: sv.id, productId: shoe.id, qty: 1, unitPrice: 1_400_000 }] }, f.actor, { unlimited: true });
    const [line] = await f.db.select().from(s.orderLines).where(eq(s.orderLines.orderId, o.id));
    const ds = await getSetting(f.db, "delivery");
    const d = await scheduleDelivery(f.db, { orderId: o.id, kind: "installation", scheduledDate: todayIST(), slot: ds.slots[1], lines: [{ orderLineId: line.id, qty: 1 }] }, f.actor);
    await issueInvoice(f.db, { orderId: o.id }, f.actor);
    expect((await dispatchBlockers(f.db, d.id)).join(" ")).toMatch(/still in the workshop/);
    await failDelivery(f.db, { deliveryId: d.id, reason: "Not ready" });
    const [d2] = await f.db.select().from(s.deliveries).where(eq(s.deliveries.id, d.id));
    expect(d2.status).toBe("failed");
  });
});

describe("after-sales, CRM and AI on live data", () => {
  it("service tickets check warranty from the delivery date", async () => {
    const [line] = await f.db.select({ id: s.orderLines.id, orderId: s.orderLines.orderId }).from(s.orderLines).innerJoin(s.orders, eq(s.orders.id, s.orderLines.orderId)).where(eq(s.orders.status, "delivered")).limit(1);
    const [o] = await f.db.select().from(s.orders).where(eq(s.orders.id, line.orderId));
    const t = await createTicket(f.db, { branchId: f.mrd.id, customerId: o.customerId, orderLineId: line.id, issueType: "Wobbly / loose joint", description: "Shakes when sitting." }, f.actor);
    expect(t.inWarranty).toBe(true);
    expect(t.number).toMatch(/-SR\//);
    await expect(createTicket(f.db, { branchId: f.mrd.id, customerId: f.cust.id === o.customerId ? await newCustomer() : f.cust.id, orderLineId: line.id, issueType: "x", description: "Some problem here" }, f.actor)).rejects.toThrow(/another customer/);
  });

  it("leads: one open lead per mobile; activities move the stage; lost needs a reason", async () => {
    const phone = `9002${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`;
    const l = await createLead(f.db, { branchId: f.mrd.id, name: "Lead Test", phone, source: "instagram", interest: "Beds" }, f.actor);
    await expect(createLead(f.db, { branchId: f.mrd.id, name: "Lead Test", phone, source: "phone" }, f.actor)).rejects.toThrow(/open lead/);
    await addLeadActivity(f.db, { leadId: l.id, kind: "call", note: "Called" }, f.actor);
    expect((await f.db.select().from(s.leads).where(eq(s.leads.id, l.id)))[0].stage).toBe("contacted");
    await expect(addLeadActivity(f.db, { leadId: l.id, kind: "note", note: "x", stage: "lost" }, f.actor)).rejects.toThrow(/why/);
    const scored = await scoredLeads(f.db, null);
    expect(scored.find((x) => x.lead.id === l.id)?.score).toBeGreaterThan(0);
  });

  it("API: a repeat website enquiry from a number with an open lead is added to that lead", async () => {
    const phone = `9004${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`;
    const first = await apiLead(f.db, { name: "Web Lead", phone, source: "website", interest: "Custom size quote: bed 70 in" });
    expect(first.existing).toBe(false);
    const again = await apiLead(f.db, { name: "Web Lead", phone: `+91 ${phone}`, source: "instagram", interest: "Abandoned cart: 1 × sofa", budget: 3_299_900 });
    expect(again).toMatchObject({ id: first.id, existing: true });
    const notes = await f.db.select().from(s.leadActivities).where(eq(s.leadActivities.leadId, first.id));
    expect(notes.some((n) => /Again via instagram: Abandoned cart: 1 × sofa \(budget ₹32,999\)/.test(n.note))).toBe(true);
    expect((await f.db.select().from(s.leads).where(eq(s.leads.phone, phone))).length).toBe(1);
  });

  it("API: website order reserves stock, is idempotent by external_ref, and reports out of stock", async () => {
    const r = await freeVariant(1);
    await f.db.update(s.products).set({ published: true }).where(eq(s.products.id, r.p.id));
    const before = await f.stockOf(r.st.locationId, r.v.id);
    const body = { external_ref: `WEB-${Date.now()}`, customer: { name: "Web Buyer", phone: `9003${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}` }, lines: [{ sku: r.v.sku, qty: 1 }], payment: { mode: "upi" as const, amount: 100_000, reference: "UTR-API-1" } };
    const res = await apiCreateOrder(f.db, body);
    expect(res.status).toBe(201);
    const view = res.body as { id: string; totals: { paid: number }; status: string };
    expect(view.totals.paid).toBe(100_000);
    const dup = await apiCreateOrder(f.db, body);
    expect(dup.status).toBe(200);
    expect((dup.body as { id: string }).id).toBe(view.id);
    const after = await stockForSkus(f.db, [r.v.sku]);
    expect(after[0]).toMatchObject({ found: true });
    expect((await f.stockOf(r.st.locationId, r.v.id)).reserved).toBe(before.reserved + 1);
    await expect(apiCreateOrder(f.db, { ...body, external_ref: `WEB-X-${Date.now()}`, lines: [{ sku: r.v.sku, qty: 20 }] })).rejects.toMatchObject({ status: 409, code: "out_of_stock" });
    const list = await listProducts(f.db, "https://x", { limit: 5 });
    expect(list.data.length).toBe(5);
    expect(list.data[0].variants[0].price).toBeGreaterThan(0);
    expect(list.next_cursor).toBeTruthy();
  });

  it("AI engines run on live data without any model configured", async () => {
    const bed = await f.product("CU-001");
    const pa = await priceAdvice(f.db, { productId: bed.id, specs: { l: 84, w: 78 } });
    expect(pa.suggested).toBeGreaterThanOrEqual(pa.floor);
    expect(pa.cost.total).toBeGreaterThan(0);
    const ds = await deadStockAdvice(f.db);
    expect(Array.isArray(ds)).toBe(true);
    const wd = await workshopDelays(f.db);
    expect(wd.every((x) => ["low", "medium", "high"].includes(x.risk))).toBe(true);
    const a = await askData(f.db, "What were sales this week?", null, null);
    expect(a.engine).toBe("rules");
    expect(a.answer).toMatch(/orders worth/);
  });

  it("settings are validated on save", async () => {
    const d = await getSetting(f.db, "delivery");
    await expect(saveSetting(f.db, "delivery", { ...d, slots: ["9am-12"] })).rejects.toThrow();
    await saveSetting(f.db, "delivery", { ...d, maxStopsPerVehicle: 5 });
    expect((await getSetting(f.db, "delivery")).maxStopsPerVehicle).toBe(5);
  });
});
