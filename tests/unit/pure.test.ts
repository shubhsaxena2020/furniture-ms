import { describe, expect, it } from "vitest";
import { allocate, computeLines, ewayRequired, ewayValidityDays, hsnSummary, isValidGstin, roundOff, splitTax } from "@/lib/gst";
import { formatDocNumber, counterKey, revisionLabel } from "@/lib/numbering";
import { bomFor, charmPrice, costOf, explodeBom, floorPrice, markupPct, priceFromCost, ruleFor, sizeFactor, winRateByBand } from "@/lib/costing";
import { classifyQuestion, markdownAdvisor, medianP80, predictDelay, scoreLead, seasonalForecast, suggestPrice } from "@/lib/ai/engines";
import { can, homeFor, PERMISSIONS } from "@/lib/permissions";
import { bodyHash, hashApiKey, newApiKey, parseApiKey, shareToken, signWebhook, verifyShareToken, verifyWebhook } from "@/lib/sign";
import { csvCell } from "@/lib/csv";
import { addMonths, financialYear } from "@/lib/time";
import { normalizePhone, waLink } from "@/lib/phone";
import { formatINRCompact, rupeesInWords } from "@/lib/money";
import { ctaStake, quickActionsFor } from "@/lib/quick-actions";
import { DEFAULT_SETTINGS, SETTINGS_SCHEMAS } from "@/lib/settings";
import { catalogue } from "@/db/demo-data";

describe("GST maths", () => {
  it("inclusive 18%: ₹34,999 MRP splits into taxable + CGST + SGST that add back exactly", () => {
    const { lines, totals } = computeLines([{ qty: 1, unitPrice: 3_499_900, rateBp: 1800 }], { mode: "inclusive", intra: true });
    expect(totals.total).toBe(3_499_900);
    expect(lines[0].taxable).toBe(Math.round((3_499_900 * 10000) / 11800));
    expect(lines[0].cgst + lines[0].sgst).toBe(lines[0].tax);
    expect(lines[0].taxable + lines[0].tax).toBe(3_499_900);
  });
  it("odd paisa of tax goes to SGST; inter-state uses IGST only", () => {
    expect(splitTax(101, true)).toEqual({ cgst: 50, sgst: 51, igst: 0 });
    expect(splitTax(101, false)).toEqual({ cgst: 0, sgst: 0, igst: 101 });
  });
  it("exclusive mode adds GST on top, per line rate (5% cane chair + 18% sofa)", () => {
    const r = computeLines([{ qty: 1, unitPrice: 1_000_000, rateBp: 1800 }, { qty: 2, unitPrice: 500_000, rateBp: 500 }], { mode: "exclusive", intra: true });
    expect(r.lines[0].tax).toBe(180_000);
    expect(r.lines[1].tax).toBe(50_000);
    expect(r.totals.total).toBe(2_230_000);
  });
  it("line discount reduces the taxable value before GST", () => {
    const r = computeLines([{ qty: 2, unitPrice: 100_000, discount: 20_000, rateBp: 1800 }], { mode: "exclusive", intra: true });
    expect(r.lines[0].taxable).toBe(180_000);
    expect(r.totals.discount).toBe(20_000);
  });
  it("document discount is allocated pro-rata and never loses a paisa", () => {
    expect(allocate(1000, [1, 1, 1]).reduce((a, b) => a + b, 0)).toBe(1000);
    const r = computeLines([{ qty: 1, unitPrice: 30_001, rateBp: 1800 }, { qty: 1, unitPrice: 70_003, rateBp: 500 }], { mode: "inclusive", intra: true, docDiscount: 10_000 });
    expect(r.totals.discount).toBe(10_000);
    expect(r.totals.total).toBe(30_001 + 70_003 - 10_000);
  });
  it("composition scheme charges no GST", () => {
    const r = computeLines([{ qty: 1, unitPrice: 100_000, rateBp: 1800 }], { mode: "exclusive", intra: true, composition: true });
    expect(r.totals.tax).toBe(0);
  });
  it("round-off to the rupee and HSN-wise summary", () => {
    expect(roundOff(3_499_949)).toBe(-49);
    expect(roundOff(3_499_950)).toBe(50);
    const { lines } = computeLines([{ qty: 1, unitPrice: 100_000, rateBp: 1800, hsn: "9403" }, { qty: 2, unitPrice: 50_000, rateBp: 1800, hsn: "9403" }, { qty: 1, unitPrice: 20_000, rateBp: 500, hsn: "9404" }], { mode: "exclusive", intra: true });
    const h = hsnSummary(lines);
    expect(h).toHaveLength(2);
    expect(h[0]).toMatchObject({ hsn: "9403", rateBp: 1800, qty: 3, taxable: 200_000 });
  });
  it("e-way bill: only above ₹50,000; validity 1 day per 200 km", () => {
    expect(ewayRequired(5_000_000, 5_000_000)).toBe(false);
    expect(ewayRequired(5_000_001, 5_000_000)).toBe(true);
    expect(ewayValidityDays(15)).toBe(1);
    expect(ewayValidityDays(201)).toBe(2);
  });
  it("GSTIN format", () => {
    expect(isValidGstin("09AAAAA0000A1Z5")).toBe(true);
    expect(isValidGstin("09AAAAA0000A1X5")).toBe(false);
  });
  it("demo catalogue rates follow GST 2.0: furniture 18%, bamboo/cane and cotton quilts 5%", () => {
    const cat = catalogue();
    expect(cat).toHaveLength(150);
    expect(cat.find((p) => p.name.startsWith("Cane Lounge"))?.rateBp).toBe(500);
    expect(cat.find((p) => p.name.startsWith("Cotton Jaipuri Quilt"))?.rateBp).toBe(500);
    expect(cat.find((p) => p.name.startsWith("Velvet Cushion"))?.rateBp).toBe(1800);
    for (const p of cat.filter((x) => ["sofas", "beds", "wardrobes", "dining", "office-chairs", "mattresses", "custom"].includes(x.cat))) expect(p.rateBp ?? 1800).toBe(1800);
  });
});

describe("numbering and dates", () => {
  it("invoice numbers are ≤ 16 characters and per financial year", () => {
    const n = formatDocNumber("invoice", "MRD", "2026-11-30", 123);
    expect(n).toBe("MRD/26-27/00123");
    expect(n.length).toBeLessThanOrEqual(16);
    expect(formatDocNumber("invoice", "LONGPREFIX", "2027-03-31", 99999).length).toBeLessThanOrEqual(16);
    expect(counterKey("invoice", "MRD", "2027-03-31")).toBe("invoice:MRD:26-27");
    expect(counterKey("invoice", "MRD", "2027-04-01")).toBe("invoice:MRD:27-28");
  });
  it("other documents and revisions", () => {
    expect(formatDocNumber("quote", "MRD", "2026-11-30", 7)).toBe("MRD-Q/26-27/0007");
    expect(revisionLabel("MRD-Q/26-27/0007", 1)).toBe("MRD-Q/26-27/0007");
    expect(revisionLabel("MRD-Q/26-27/0007", 2)).toBe("MRD-Q/26-27/0007-R2");
    expect(financialYear("2027-02-01")).toBe("2026-27");
  });
  it("addMonths clamps to month end (warranty dates)", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-11-30", 12)).toBe("2027-11-30");
    expect(addMonths("2026-11-30", 60)).toBe("2031-11-30");
  });
});

describe("costing", () => {
  const lines = [
    { materialId: "ply", variantId: null, qty: 2, wastageBp: 1000 },
    { materialId: "hinge", variantId: "v2", qty: 4, wastageBp: 0 },
  ];
  it("BOM applies variant-specific lines only to that variant", () => {
    expect(bomFor(lines, "v1")).toHaveLength(1);
    expect(bomFor(lines, "v2")).toHaveLength(2);
  });
  it("explodes quantity × wastage × size factor", () => {
    const m = explodeBom(lines, 3, 1.5);
    expect(m.get("ply")).toBeCloseTo(2 * 3 * 1.5 * 1.1, 3);
    expect(m.get("hinge")).toBe(18);
  });
  it("size factor is the face-area ratio, clamped", () => {
    expect(sizeFactor({ l: 84, w: 72 }, { l: 84, w: 66 })).toBeCloseTo(72 / 66, 2);
    expect(sizeFactor({ l: 1000, w: 1000 }, { l: 10, w: 10 })).toBe(3);
    expect(sizeFactor(null, { l: 1, w: 1 })).toBe(1);
  });
  it("cost = material + labour + overhead; price and floor include GST", () => {
    const c = costOf({ materials: [{ qty: 2, unitCost: 100_000 }], labourHours: 10, labourRate: 12_500, overheadPct: 10 });
    expect(c).toEqual({ material: 200_000, labour: 125_000, overhead: 32_500, total: 357_500 });
    expect(priceFromCost(100_000, 50, 1800)).toBe(177_000);
    expect(floorPrice(100_000, 15, 1800)).toBe(135_700);
    expect(markupPct(177_000, 100_000, 1800)).toBe(50);
    expect(ruleFor([{ category: "*", targetPct: 40, floorPct: 15 }, { category: "beds", targetPct: 45, floorPct: 18 }], "beds").targetPct).toBe(45);
    expect(ruleFor([{ category: "*", targetPct: 40, floorPct: 15 }], "sofas").targetPct).toBe(40);
  });
  it("charm pricing: ₹4,251 → ₹4,300, ₹48,120 → ₹48,499", () => {
    expect(charmPrice(425_100)).toBe(430_000);
    expect(charmPrice(4_812_000)).toBe(4_849_900);
  });
  it("win-rate bands are Laplace-smoothed", () => {
    const b = winRateByBand([{ discountPct: 2, won: true }, { discountPct: 3, won: false }]);
    expect(b[0]).toMatchObject({ n: 2, winRate: 50 });
    expect(b[3]).toMatchObject({ n: 0, winRate: 50 });
  });
});

describe("AI engines (deterministic)", () => {
  it("price suggestion never goes below the floor and explains itself", () => {
    const s = suggestPrice({ cost: { material: 2_000_000, labour: 300_000, overhead: 200_000, total: 2_500_000 }, rateBp: 1800, rule: { targetPct: 40, floorPct: 15 }, history: Array.from({ length: 20 }, (_, i) => ({ discountPct: i % 2 ? 7 : 2, won: i % 3 === 0 })), listPrice: 2_000_000 });
    expect(s.suggested).toBeGreaterThanOrEqual(s.floor);
    expect(s.floor).toBe(floorPrice(2_500_000, 15, 1800));
    expect(s.reasons.join(" ")).toMatch(/BELOW the floor/);
  });
  it("markdown advisor: dead stock gets the ladder discount, capped at the floor; healthy stock none", () => {
    const base = { key: "k", name: "Sofa", location: "Godown", qty: 2, display: 0, rateBp: 1800, floorPct: 20, price: 3_000_000, cost: 1_500_000, categoryMedianSold90: 3 };
    const r = markdownAdvisor(
      [
        { ...base, key: "dead", ageDays: 400, daysSinceSale: null, sold90: 0 },
        { ...base, key: "ok", ageDays: 20, daysSinceSale: 5, sold90: 4 },
        { ...base, key: "cheap", ageDays: 400, daysSinceSale: null, sold90: 0, price: 1_900_000 },
      ],
      [{ days: 90, pct: 5 }, { days: 365, pct: 25 }],
      { displayExtraPct: 5, deadStockDays: 120 },
    );
    const dead = r.find((x) => x.key === "dead")!;
    expect(dead.status).toBe("dead");
    expect(dead.pct).toBe(25);
    expect(r.find((x) => x.key === "ok")!.pct).toBe(0);
    // Already priced below the floor: never suggest a further discount.
    const cheap = r.find((x) => x.key === "cheap")!;
    expect(cheap.pct).toBe(0);
    expect(cheap.newPrice).toBe(1_900_000);
    expect(cheap.reason).toMatch(/below the floor/);
  });
  it("seasonal forecast leans on priors without history and on history when it exists", () => {
    const priors = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1.25, 1.5, 1];
    const none = seasonalForecast([], priors, "2026-11", 2);
    expect(none.forecast[0].index).toBe(1.5);
    const hist = Array.from({ length: 6 }, (_, i) => ({ month: `2026-0${i + 4}`, units: 10, value: 1_000_000 }));
    const f = seasonalForecast(hist, priors, "2026-10", 3);
    expect(f.forecast).toHaveLength(3);
    expect(f.forecast[1].units).toBeGreaterThan(f.forecast[2].units);
    expect(f.trend).toBe(1);
  });
  it("lead score rewards strong sources, engagement and urgency; idle leads decay", () => {
    const base = { source: "walk_in", stage: "visited", budget: 5_000_000, categoryAvgPrice: 4_000_000, neededInDays: 20, daysSinceCreated: 2, daysSinceContact: 1, visits: 1, quotes: 1, calls: 1, overdueFollowUp: false };
    const hot = scoreLead(base, { walk_in: 0.45, instagram: 0.1 });
    const cold = scoreLead({ ...base, source: "instagram", stage: "new", visits: 0, quotes: 0, calls: 0, daysSinceContact: 40, neededInDays: null, budget: 0 }, { walk_in: 0.45, instagram: 0.1 });
    expect(hot.score).toBeGreaterThan(cold.score);
    expect(hot.band).toBe("hot");
    expect(cold.band).toBe("cold");
    expect(scoreLead({ ...base, overdueFollowUp: true }, {}).next).toMatch(/overdue/);
  });
  it("delay prediction flags a job stuck in polish against a near promise date", () => {
    const stages = [
      { id: "cutting", name: "Cutting", median: 1, p80: 1.5 },
      { id: "polish", name: "Polish", median: 3, p80: 4 },
      { id: "ready", name: "Ready", median: 0, p80: 0 },
    ];
    const late = predictDelay({ stageIndex: 1, stages, daysInCurrentStage: 9, promisedDate: "2026-12-02", today: "2026-12-01", queueAhead: 0, carpentersAvailable: 3, shortages: [], onHold: false });
    expect(late.risk).not.toBe("low");
    expect(late.reason).toMatch(/stuck in Polish/);
    const ok = predictDelay({ stageIndex: 0, stages, daysInCurrentStage: 0, promisedDate: "2026-12-30", today: "2026-12-01", queueAhead: 0, carpentersAvailable: 3, shortages: [], onHold: false });
    expect(ok.risk).toBe("low");
    expect(medianP80([1, 2, 3, 4, 5])).toEqual({ median: 3, p80: 4.2 });
  });
  it("ask-data intents and periods (English + Hinglish)", () => {
    expect(classifyQuestion("What were sales this week?")).toMatchObject({ intent: "sales", period: { days: 7 } });
    expect(classifyQuestion("kitna udhaar baaki hai").intent).toBe("outstanding");
    expect(classifyQuestion("Which category has the best margin this quarter").intent).toBe("margin");
    expect(classifyQuestion("show dead stock").intent).toBe("dead_stock");
    expect(classifyQuestion("EMI disbursal pending?").intent).toBe("finance");
    expect(classifyQuestion("hello").intent).toBe("unknown");
  });
});

describe("permissions", () => {
  it("each role lands on its home and only the owner manages settings, API keys and audit", () => {
    expect(homeFor("delivery")).toBe("/m");
    expect(homeFor("carpenter")).toBe("/m");
    expect(homeFor("workshop")).toBe("/workshop");
    expect(homeFor("inventory")).toBe("/stock");
    for (const p of ["settings.manage", "api.manage", "audit.view", "orders.cancel", "exchange.approve", "quotes.discount_unlimited"] as const) expect(PERMISSIONS[p]).toEqual(["owner"]);
  });
  it("crews cannot see money or quotes; sales cannot refund or cancel invoices", () => {
    for (const r of ["delivery", "carpenter"] as const) {
      expect(can(r, "dashboard.view")).toBe(false);
      expect(can(r, "quotes.manage")).toBe(false);
      expect(can(r, "payments.receive")).toBe(false);
      expect(can(r, "crew.app")).toBe(true);
    }
    expect(can("sales", "payments.refund")).toBe(false);
    expect(can("sales", "invoices.cancel")).toBe(false);
    expect(can("accounts", "invoices.cancel")).toBe(true);
    expect(can("inventory", "stock.manage")).toBe(true);
    expect(can("workshop", "stock.manage")).toBe(false);
  });
});

describe("signing, API keys, CSV", () => {
  it("share links verify and reject tampering", () => {
    const id = "6f1c2b8e-1d2a-4b3c-9d8e-0a1b2c3d4e5f";
    const t = shareToken("q", id);
    expect(verifyShareToken("q", t)).toBe(id);
    expect(verifyShareToken("i", t)).toBeNull();
    expect(verifyShareToken("q", t.slice(0, -1) + (t.endsWith("A") ? "B" : "A"))).toBeNull();
  });
  it("API keys: shown once, stored as hash, parsed from the bearer header", () => {
    const k = newApiKey();
    expect(k.key).toMatch(/^fms_[a-z0-9]{8}_/);
    expect(hashApiKey(k.key)).toBe(k.hash);
    expect(parseApiKey(`Bearer ${k.key}`)).toEqual({ key: k.key, prefix: k.prefix });
    expect(parseApiKey("Bearer nope")).toBeNull();
    expect(parseApiKey(null)).toBeNull();
    expect(bodyHash("a")).not.toBe(bodyHash("b"));
  });
  it("webhook signatures", () => {
    const sig = signWebhook('{"a":1}', "s3cret");
    expect(verifyWebhook('{"a":1}', sig, "s3cret")).toBe(true);
    expect(verifyWebhook('{"a":2}', sig, "s3cret")).toBe(false);
  });
  it("CSV cells cannot start formulas", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
  });
  it("phones, WhatsApp links and amount in words", () => {
    expect(normalizePhone("+91 90001 10000")).toBe("9000110000");
    expect(normalizePhone("12345")).toBeNull();
    expect(waLink("9000110000", "hi there")).toBe("https://wa.me/919000110000?text=hi%20there");
    expect(rupeesInWords(3_499_900)).toBe("Thirty Four Thousand Nine Hundred Ninety Nine Rupees Only");
  });
  it("default settings pass their own validation", () => {
    for (const [k, schema] of Object.entries(SETTINGS_SCHEMAS)) expect(() => schema.parse(DEFAULT_SETTINGS[k as keyof typeof DEFAULT_SETTINGS]), k).not.toThrow();
  });
});

describe("dashboard CTA stake", () => {
  it("primary CTA per role", () => {
    expect(quickActionsFor("owner")[0].id).toBe("new-quote");
    expect(quickActionsFor("sales")[0].id).toBe("new-quote");
    expect(quickActionsFor("accounts")[0].id).toBe("receive-payment");
    expect(quickActionsFor("workshop")[0].id).toBe("workshop");
  });
  it("shows the real figure for quotes, dues and jobs", () => {
    expect(ctaStake("new-quote", { openLeads: 3 }, formatINRCompact)).toBe("3 enquiries open");
    expect(ctaStake("new-quote", { openLeads: 1 }, formatINRCompact)).toBe("1 enquiry open");
    expect(ctaStake("new-quote", { openLeads: 3, leadsMineOnly: true }, formatINRCompact)).toBe("3 of your enquiries open");
    expect(ctaStake("receive-payment", { dueAmount: 240_000_00, dueOrders: 7 }, formatINRCompact)).toBe("₹2.4L due on 7 orders");
    expect(ctaStake("workshop", { jobsDue: 2 }, formatINRCompact)).toBe("2 jobs due within 2 days");
  });
  it("returns null when there is no real number", () => {
    expect(ctaStake("new-quote", {}, formatINRCompact)).toBeNull();
    expect(ctaStake("new-quote", { openLeads: 0 }, formatINRCompact)).toBeNull();
    expect(ctaStake("receive-payment", { dueAmount: 0 }, formatINRCompact)).toBeNull();
    expect(ctaStake("deliveries", { openLeads: 5 }, formatINRCompact)).toBeNull();
  });
});
