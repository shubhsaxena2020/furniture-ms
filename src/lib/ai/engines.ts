/**
 * Built-in "AI" engines: deterministic and statistical, no paid model needed. Every function is
 * pure (unit-tested); server/ai.ts feeds them live data.
 */
import { charmPrice, floorPrice, priceFromCost, winRateByBand, type QuoteHistoryPoint } from "../costing";

/* ───────────── 1. Quote & price suggestion ───────────── */

export type PriceSuggestion = {
  cost: { material: number; labour: number; overhead: number; total: number };
  target: number;
  floor: number;
  suggested: number;
  bands: ReturnType<typeof winRateByBand>;
  bestBand: string;
  reasons: string[];
};

export function suggestPrice(input: {
  cost: { material: number; labour: number; overhead: number; total: number };
  rateBp: number;
  rule: { targetPct: number; floorPct: number };
  history: QuoteHistoryPoint[];
  listPrice?: number;
}): PriceSuggestion {
  const target = priceFromCost(input.cost.total, input.rule.targetPct, input.rateBp);
  const floor = floorPrice(input.cost.total, input.rule.floorPct, input.rateBp);
  const bands = winRateByBand(input.history);
  const reliable = bands.filter((b) => b.n >= 5);
  // Expected margin per quote = win chance × margin left after the band's mid discount.
  const scored = (reliable.length ? reliable : bands).map((b) => {
    const mid = b.lo === 15 ? 17.5 : (b.lo + b.hi) / 2;
    const price = target * (1 - mid / 100);
    return { b, mid, ev: (b.winRate / 100) * Math.max(0, price - floor) };
  });
  scored.sort((a, z) => z.ev - a.ev);
  const best = scored[0];
  // Quote a little above target so the expected negotiation lands near it.
  const headroom = Math.min(0.12, (best?.mid ?? 5) / 100);
  const suggested = Math.max(floor, charmPrice(target * (1 + headroom / 2)));
  const reasons = [
    `Cost ₹${rupees(input.cost.total)} = material ₹${rupees(input.cost.material)} + labour ₹${rupees(input.cost.labour)} + overhead ₹${rupees(input.cost.overhead)}.`,
    `Target mark-up ${input.rule.targetPct}% and floor ${input.rule.floorPct}% (Settings → Pricing), GST ${input.rateBp / 100}% included.`,
    best ? `Your quotes with ${best.b.label} discount were won ${best.b.winRate}% of the time (${best.b.n} quotes), the best expected margin.` : "Not enough quote history yet; using margin rules only.",
  ];
  if (input.listPrice && input.listPrice < floor) reasons.push(`Current list price ₹${rupees(input.listPrice)} is BELOW the floor: raise it.`);
  return { cost: input.cost, target, floor, suggested, bands, bestBand: best?.b.label ?? "0-5%", reasons };
}

const rupees = (p: number) => Math.round(p / 100).toLocaleString("en-IN");

/* ───────────── 2. Dead-stock / slow-mover discount advisor ───────────── */

export type StockAgeRow = { key: string; name: string; location: string; qty: number; display: number; ageDays: number; daysSinceSale: number | null; sold90: number; categoryMedianSold90: number; price: number; cost: number; rateBp: number; floorPct: number };
export type MarkdownAdvice = StockAgeRow & { status: "healthy" | "slow" | "dead"; pct: number; newPrice: number; tiedUp: number; reason: string };

export function markdownAdvisor(rows: StockAgeRow[], ladder: { days: number; pct: number }[], opts: { displayExtraPct: number; deadStockDays: number }): MarkdownAdvice[] {
  const steps = [...ladder].sort((a, b) => a.days - b.days);
  return rows
    .map((r) => {
      const idle = r.daysSinceSale ?? r.ageDays;
      const slowRelative = r.categoryMedianSold90 > 0 ? r.sold90 / r.categoryMedianSold90 < 0.35 : r.sold90 === 0;
      const status: MarkdownAdvice["status"] = idle >= opts.deadStockDays && r.sold90 === 0 ? "dead" : slowRelative && r.ageDays >= (steps[0]?.days ?? 90) ? "slow" : "healthy";
      let pct = 0;
      for (const s of steps) if (r.ageDays >= s.days) pct = s.pct;
      if (status === "healthy") pct = 0;
      if (status !== "healthy" && r.display > 0) pct += opts.displayExtraPct;
      const floor = r.cost > 0 ? floorPrice(r.cost, r.floorPct, r.rateBp) : 0;
      let newPrice = Math.round((r.price * (100 - pct)) / 100 / 100) * 100;
      let reason = status === "healthy" ? "Selling normally." : `${r.ageDays} days in stock, ${r.sold90} sold in 90 days (category median ${r.categoryMedianSold90}).`;
      if (pct > 0 && newPrice < floor) {
        newPrice = Math.ceil(floor / 100) * 100;
        pct = Math.max(0, Math.round((1 - newPrice / r.price) * 100));
        reason += pct > 0 ? " Discount capped at the floor price." : " The price is already at or below the floor: do not discount; bundle it or move it to the showroom floor.";
      }
      if (r.display > 0 && status !== "healthy") reason += ` Includes ${r.display} display piece(s): sell "as is".`;
      return { ...r, status, pct, newPrice: pct > 0 ? newPrice : r.price, tiedUp: r.cost * r.qty, reason };
    })
    .sort((a, b) => (b.status === "dead" ? 2 : b.status === "slow" ? 1 : 0) - (a.status === "dead" ? 2 : a.status === "slow" ? 1 : 0) || b.tiedUp - a.tiedUp);
}

/* ───────────── 3. Demand by season ───────────── */

export type MonthPoint = { month: string; units: number; value: number };

/**
 * Seasonal forecast per category. Seasonal index per calendar month = observed share (when that
 * month has history) blended with the festival-calendar prior from Settings, weighted by how many
 * observations exist. Level = last 90 days de-seasonalised; trend from the last 3 vs previous 3
 * months, capped to ±25%.
 */
export function seasonalForecast(history: MonthPoint[], priors: number[], fromMonth: string, horizon = 3) {
  const byMonth = new Map<number, number[]>();
  for (const h of history) {
    const m = Number(h.month.slice(5, 7)) - 1;
    byMonth.set(m, [...(byMonth.get(m) ?? []), h.units]);
  }
  const overall = history.length ? history.reduce((s, h) => s + h.units, 0) / history.length : 0;
  const index = priors.map((p, m) => {
    const obs = byMonth.get(m) ?? [];
    if (!obs.length || overall <= 0) return p;
    const observed = obs.reduce((s, x) => s + x, 0) / obs.length / overall;
    const w = Math.min(0.7, obs.length * 0.35);
    return Math.round((w * observed + (1 - w) * p) * 100) / 100;
  });
  const sorted = [...history].sort((a, b) => a.month.localeCompare(b.month));
  const last3 = sorted.slice(-3);
  const deseason = last3.map((h) => h.units / Math.max(0.1, index[Number(h.month.slice(5, 7)) - 1]));
  const level = deseason.length ? deseason.reduce((s, x) => s + x, 0) / deseason.length : overall;
  const prev3 = sorted.slice(-6, -3);
  const a = last3.reduce((s, h) => s + h.units, 0), b = prev3.reduce((s, h) => s + h.units, 0);
  const trend = prev3.length === 3 && b > 0 ? Math.min(1.25, Math.max(0.75, a / b)) : 1;
  const avgValue = history.length ? history.reduce((s, h) => s + h.value, 0) / Math.max(1, history.reduce((s, h) => s + h.units, 0)) : 0;
  const out: { month: string; units: number; value: number; index: number }[] = [];
  let [y, m] = fromMonth.split("-").map(Number);
  for (let i = 0; i < horizon; i++) {
    const idx = index[m - 1];
    const units = Math.max(0, Math.round(level * idx * Math.sqrt(trend) * 10) / 10);
    out.push({ month: `${y}-${String(m).padStart(2, "0")}`, units, value: Math.round(units * avgValue), index: idx });
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return { index, level: Math.round(level * 10) / 10, trend: Math.round(trend * 100) / 100, forecast: out };
}

/* ───────────── 4. Lead scoring ───────────── */

export type LeadFeatures = {
  source: string;
  stage: string;
  budget: number;
  categoryAvgPrice: number;
  neededInDays: number | null;
  daysSinceCreated: number;
  daysSinceContact: number | null;
  visits: number;
  quotes: number;
  calls: number;
  overdueFollowUp: boolean;
};

export function scoreLead(f: LeadFeatures, sourceWinRate: Record<string, number>): { score: number; band: "hot" | "warm" | "cold"; reasons: string[]; next: string } {
  if (f.stage === "won") return { score: 100, band: "hot", reasons: ["Won"], next: "Deliver and ask for a review/referral." };
  if (f.stage === "lost") return { score: 0, band: "cold", reasons: ["Lost"], next: "Add to the next festival campaign." };
  let s = 20;
  const reasons: string[] = [];
  const sw = sourceWinRate[f.source];
  if (sw != null) {
    const pts = Math.round((sw - 0.2) * 60);
    s += pts;
    reasons.push(`${f.source.replace("_", " ")} leads convert ${Math.round(sw * 100)}% here (${pts >= 0 ? "+" : ""}${pts})`);
  }
  const stagePts: Record<string, number> = { new: 0, contacted: 5, visited: 15, quoted: 20, negotiation: 28 };
  s += stagePts[f.stage] ?? 0;
  if ((stagePts[f.stage] ?? 0) > 0) reasons.push(`Stage ${f.stage} (+${stagePts[f.stage]})`);
  if (f.budget > 0 && f.categoryAvgPrice > 0) {
    const r = f.budget / f.categoryAvgPrice;
    const pts = r >= 1 ? 10 : r >= 0.6 ? 4 : -6;
    s += pts;
    reasons.push(`Budget ${r >= 1 ? "covers" : r >= 0.6 ? "near" : "below"} typical price (${pts >= 0 ? "+" : ""}${pts})`);
  }
  if (f.neededInDays != null) {
    const pts = f.neededInDays <= 30 ? 12 : f.neededInDays <= 90 ? 6 : 0;
    if (pts) {
      s += pts;
      reasons.push(`Needed within ${f.neededInDays} days (+${pts})`);
    }
  }
  const eng = Math.min(15, f.visits * 6 + f.quotes * 4 + f.calls * 2);
  if (eng) {
    s += eng;
    reasons.push(`Engagement: ${f.visits} visit(s), ${f.quotes} quote(s), ${f.calls} call(s) (+${eng})`);
  }
  const idle = f.daysSinceContact ?? f.daysSinceCreated;
  if (idle > 7) {
    const pts = -Math.min(25, Math.round((idle - 7) * 0.8));
    s += pts;
    reasons.push(`No contact for ${idle} days (${pts})`);
  }
  const score = Math.max(1, Math.min(99, Math.round(s)));
  const band = score >= 65 ? "hot" : score >= 40 ? "warm" : "cold";
  const next =
    f.overdueFollowUp ? "Follow-up is overdue: call today." :
    f.stage === "new" ? "Call within 2 hours and invite to the showroom." :
    f.stage === "contacted" ? "Send photos of 3 matching designs on WhatsApp and book a visit." :
    f.stage === "visited" ? "Send a quotation today while interest is high." :
    f.stage === "quoted" ? "Follow up on the quotation; offer a site measurement or fabric samples." :
    "Close: offer free delivery/installation or an EMI option instead of a bigger discount.";
  return { score, band, reasons, next };
}

/* ───────────── 5. Workshop delay prediction ───────────── */

export type StageStat = { id: string; name: string; median: number; p80: number };

export function predictDelay(input: {
  stageIndex: number;
  stages: StageStat[];
  daysInCurrentStage: number;
  promisedDate: string | null;
  today: string;
  queueAhead: number;
  carpentersAvailable: number;
  shortages: string[];
  onHold: boolean;
}) {
  const rest = input.stages.slice(input.stageIndex);
  const cur = rest[0];
  const curLeft = cur ? Math.max(0.5, cur.median - input.daysInCurrentStage) : 0;
  const curLeftP80 = cur ? Math.max(0.5, cur.p80 - input.daysInCurrentStage) : 0;
  const later = rest.slice(1);
  const queueDays = input.carpentersAvailable > 0 ? input.queueAhead / input.carpentersAvailable / 2 : input.queueAhead;
  const shortageDays = input.shortages.length ? 3 : 0;
  const holdDays = input.onHold ? 2 : 0;
  const expected = curLeft + later.reduce((s, x) => s + x.median, 0) + queueDays + shortageDays + holdDays;
  const pessimistic = curLeftP80 + later.reduce((s, x) => s + x.p80, 0) + queueDays + shortageDays + holdDays;
  const finish = addDaysStr(input.today, Math.ceil(expected));
  const finishP80 = addDaysStr(input.today, Math.ceil(pessimistic));
  let risk: "low" | "medium" | "high" = "low";
  let reason = "On track.";
  if (input.promisedDate) {
    if (finish > input.promisedDate) risk = "high";
    else if (finishP80 > input.promisedDate) risk = "medium";
  }
  const causes: string[] = [];
  if (cur && input.daysInCurrentStage > cur.p80) causes.push(`stuck in ${cur.name} for ${input.daysInCurrentStage} days (usual ${cur.median})`);
  if (input.shortages.length) causes.push(`material short: ${input.shortages.slice(0, 3).join(", ")}`);
  if (input.onHold) causes.push("on hold");
  if (queueDays >= 2) causes.push(`${input.queueAhead} job(s) ahead in the queue`);
  if (causes.length) reason = causes.join("; ");
  if (risk === "low" && causes.length && input.promisedDate) risk = "medium";
  return { expectedDays: Math.round(expected * 10) / 10, finish, finishP80, risk, reason };
}

function addDaysStr(d: string, n: number) {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd + n)).toISOString().slice(0, 10);
}

/** Median and 80th percentile of a list of durations (days). */
export function medianP80(xs: number[]): { median: number; p80: number } {
  if (!xs.length) return { median: 0, p80: 0 };
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => {
    const i = (s.length - 1) * p;
    const lo = Math.floor(i), hi = Math.ceil(i);
    return s[lo] + (s[hi] - s[lo]) * (i - lo);
  };
  return { median: Math.round(q(0.5) * 10) / 10, p80: Math.round(q(0.8) * 10) / 10 };
}

/* ───────────── 6. Ask your shop data: intent matcher ───────────── */

export type Intent =
  | "sales" | "margin" | "top_products" | "outstanding" | "finance" | "overdue_jobs" | "deliveries" | "dead_stock" | "leads_source" | "conversion" | "best_salesperson" | "low_materials" | "service" | "unknown";
export type Period = { label: string; days: number };

const INTENTS: [Intent, RegExp][] = [
  ["outstanding", /(outstanding|balance|due|pending payment|baaki|udhaar|receivable)/i],
  ["finance", /(emi|finance|bajaj|loan|disburs)/i],
  ["overdue_jobs", /(overdue|late|delay|workshop|job card|production|stuck)/i],
  ["deliveries", /(deliver|dispatch|install|fitter|vehicle|tempo)/i],
  ["dead_stock", /(dead|slow|ageing|aging|old stock|not selling|markdown)/i],
  ["leads_source", /(lead|enquir|inquir|instagram|walk.?in|source)/i],
  ["conversion", /(conversion|convert|win rate|quote.*(won|accept))/i],
  ["best_salesperson", /(salesperson|sales ?man|staff.*(sold|best)|best seller staff|commission)/i],
  ["low_materials", /(material|ply|timber|wood stock|reorder|short)/i],
  ["service", /(service|complaint|warranty|ticket|repair)/i],
  ["margin", /(margin|profit|munafa|markup)/i],
  ["top_products", /(top|best|most sold|popular|bestseller)/i],
  ["sales", /(sale|sales|revenue|turnover|bikri|kitna bika|sold)/i],
];

export function classifyQuestion(q: string): { intent: Intent; period: Period } {
  const intent = INTENTS.find(([, re]) => re.test(q))?.[0] ?? "unknown";
  const period: Period =
    /today|aaj/i.test(q) ? { label: "today", days: 1 } :
    /yesterday|kal/i.test(q) ? { label: "yesterday", days: 1 } :
    /this week|7 days|week/i.test(q) ? { label: "last 7 days", days: 7 } :
    /quarter|3 months|90 days/i.test(q) ? { label: "last 90 days", days: 90 } :
    /year|12 months/i.test(q) ? { label: "last 365 days", days: 365 } :
    { label: "last 30 days", days: 30 };
  return { intent, period };
}

export const SUGGESTED_QUESTIONS = [
  "What were sales this month?",
  "Which category has the best margin?",
  "Top selling products last 90 days",
  "How much balance is outstanding?",
  "Which job cards are overdue?",
  "Deliveries today",
  "Show dead stock",
  "Where do our leads come from?",
  "Quote conversion rate",
  "Best salesperson this month",
  "Which materials are running low?",
  "Open service complaints",
];
