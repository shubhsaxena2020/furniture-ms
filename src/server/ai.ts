import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { rowsOf, type Executor } from "@/db";
import { aiInteractions, categories, jobCards, jobMaterials, jobStageLog, leadActivities, leads, materialStock, products, productVariants, users } from "@/db/schema";
import { classifyQuestion, markdownAdvisor, medianP80, predictDelay, scoreLead, seasonalForecast, suggestPrice, type Intent } from "@/lib/ai/engines";
import { ruleFor } from "@/lib/costing";
import { formatINR } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { addDays, daysBetween, istDate, monthOf, todayIST } from "@/lib/time";
import * as stats from "./stats";
import { planFor } from "./workshop";
import type { LineSpecs } from "@/db/schema";

export const llmConfigured = () => Boolean(process.env.AI_BASE_URL && process.env.AI_API_KEY && process.env.AI_MODEL);

/** Optional OpenAI-compatible call (only when AI_* env vars are set). Receives aggregated figures only. */
export async function llm(db: Executor, feature: string, system: string, user: string, userId: string | null): Promise<string | null> {
  if (!llmConfigured()) return null;
  const t = Date.now();
  try {
    const res = await fetch(`${process.env.AI_BASE_URL!.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.AI_API_KEY}` },
      body: JSON.stringify({ model: process.env.AI_MODEL, temperature: 0.3, max_tokens: 400, stream: false, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const out = j.choices?.[0]?.message?.content?.trim() ?? "";
    await db.insert(aiInteractions).values({ feature, engine: "llm", output: out.slice(0, 2000), latencyMs: Date.now() - t, userId });
    return out || null;
  } catch (e) {
    console.error("ai.llm failed", feature, (e as Error).name);
    return null;
  }
}

/* 1 ─ price suggestion */
export async function priceAdvice(db: Executor, input: { productId: string; variantId?: string | null; specs?: LineSpecs }) {
  const { pricing } = await getSettings(db, ["pricing"]);
  const plan = await planFor(db, { productId: input.productId, variantId: input.variantId, qty: 1, specs: input.specs });
  const [cat] = await db.select({ slug: categories.slug }).from(categories).where(eq(categories.id, plan.product.categoryId));
  let listPrice: number | undefined;
  if (input.variantId) {
    const [v] = await db.select({ price: productVariants.price }).from(productVariants).where(eq(productVariants.id, input.variantId));
    listPrice = v?.price;
  }
  const history = await stats.quoteHistory(db);
  const cost = plan.cost.total > 0 ? plan.cost : await bomlessCost(db, input.variantId);
  const s = suggestPrice({ cost, rateBp: plan.product.taxRateBp, rule: ruleFor(pricing.marginRules, cat?.slug ?? ""), history, listPrice });
  return { ...s, product: plan.product.name, factor: plan.factor, hours: plan.hours, materials: plan.materials.map((m) => ({ name: m.name, unit: m.unit, qty: plan.need.get(m.id) ?? 0, cost: Math.round((plan.need.get(m.id) ?? 0) * m.avgCost) })) };
}

async function bomlessCost(db: Executor, variantId?: string | null) {
  if (!variantId) return { material: 0, labour: 0, overhead: 0, total: 0 };
  const [v] = await db.select({ avgCost: productVariants.avgCost }).from(productVariants).where(eq(productVariants.id, variantId));
  return { material: v?.avgCost ?? 0, labour: 0, overhead: 0, total: v?.avgCost ?? 0 };
}

/* 2 ─ dead stock */
export async function deadStockAdvice(db: Executor) {
  const { pricing } = await getSettings(db, ["pricing"]);
  const rows = await stats.stockAgeing(db);
  const bySlug = new Map<string, number[]>();
  for (const r of rows) bySlug.set(r.slug, [...(bySlug.get(r.slug) ?? []), r.sold90]);
  const med = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s.length ? s[Math.floor(s.length / 2)] : 0;
  };
  return markdownAdvisor(
    rows
      .filter((r) => r.onHand - r.reserved > 0)
      .map((r) => ({ key: `${r.locationId}|${r.variantId}`, name: r.name, location: r.location, qty: r.onHand - r.reserved, display: r.display, ageDays: r.ageDays, daysSinceSale: r.daysSinceSale, sold90: r.sold90, categoryMedianSold90: med(bySlug.get(r.slug) ?? []), price: r.price, cost: r.avgCost, rateBp: r.rateBp, floorPct: ruleFor(pricing.marginRules, r.slug).floorPct })),
    pricing.markdownLadder,
    { displayExtraPct: pricing.displayExtraPct, deadStockDays: pricing.deadStockDays },
  );
}

/* 3 ─ demand by season */
export async function seasonalDemand(db: Executor) {
  const { seasons } = await getSettings(db, ["seasons"]);
  const rows = await stats.monthlyCategoryUnits(db, 18);
  const thisMonth = monthOf(todayIST());
  const next = monthOf(addDays(thisMonth + "-01", 32));
  const cats = [...new Set(rows.map((r) => r.slug))];
  const stock = rowsOf<{ slug: string; free: number }>(
    await db.execute(sql`SELECT c.slug, sum(s.on_hand - s.reserved)::int AS free FROM stock s JOIN product_variants v ON v.id = s.variant_id JOIN products p ON p.id = v.product_id JOIN categories c ON c.id = p.category_id GROUP BY 1`),
  );
  return {
    festivals: seasons.festivals,
    categories: cats.map((slug) => {
      // Only complete months feed the model; the running month is shown for reference.
      const hist = rows.filter((r) => r.slug === slug && r.month < thisMonth).map((r) => ({ month: r.month, units: r.units, value: r.value }));
      const f = seasonalForecast(hist, seasons.monthIndex, next, 3);
      const free = Number(stock.find((s) => s.slug === slug)?.free ?? 0);
      const need = f.forecast.reduce((a, x) => a + x.units, 0);
      return { slug, name: rows.find((r) => r.slug === slug)!.name, history: hist, ...f, free, gap: Math.max(0, Math.round(need - free)) };
    }),
  };
}

/* 4 ─ lead scoring + follow-up drafts */
export async function scoredLeads(db: Executor, branchId: string | null) {
  const open = await db.select().from(leads).where(and(inArray(leads.stage, ["new", "contacted", "visited", "quoted", "negotiation"]), branchId ? eq(leads.branchId, branchId) : undefined));
  if (!open.length) return [];
  const acts = await db.select({ leadId: leadActivities.leadId, kind: leadActivities.kind }).from(leadActivities).where(inArray(leadActivities.leadId, open.map((l) => l.id)));
  const rates = await stats.sourceWinRates(db);
  const avg = rowsOf<{ id: string; avg: number }>(await db.execute(sql`SELECT p.category_id AS id, avg(v.price)::bigint AS avg FROM product_variants v JOIN products p ON p.id = v.product_id GROUP BY 1`));
  const owners = await db.select({ id: users.id, name: users.name }).from(users);
  const today = todayIST();
  const now = Date.now();
  return open
    .map((l) => {
      const a = acts.filter((x) => x.leadId === l.id);
      const s = scoreLead(
        {
          source: l.source,
          stage: l.stage,
          budget: l.budget,
          categoryAvgPrice: Number(avg.find((x) => x.id === l.categoryId)?.avg ?? 0),
          neededInDays: l.neededBy ? daysBetween(today, l.neededBy) : null,
          daysSinceCreated: daysBetween(istDate(l.createdAt), today),
          daysSinceContact: l.lastContactAt ? daysBetween(istDate(l.lastContactAt), today) : null,
          visits: a.filter((x) => x.kind === "visit").length + (l.source === "walk_in" ? 1 : 0),
          quotes: a.filter((x) => x.kind === "quote").length,
          calls: a.filter((x) => x.kind === "call" || x.kind === "whatsapp").length,
          overdueFollowUp: Boolean(l.nextFollowUpAt && l.nextFollowUpAt.getTime() < now),
        },
        rates,
      );
      return { lead: l, owner: owners.find((o) => o.id === l.ownerId)?.name ?? "", ...s };
    })
    .sort((a, b) => b.score - a.score);
}

/* 5 ─ workshop delays */
export async function workshopDelays(db: Executor) {
  const { workshop } = await getSettings(db, ["workshop"]);
  const open = await db.select().from(jobCards).where(inArray(jobCards.status, ["open", "in_progress", "on_hold"]));
  const durations = await stats.stageDurations(db);
  const stages = workshop.stages.map((s) => {
    const h = durations.get(s.id) ?? [];
    const m = h.length >= 5 ? medianP80(h) : { median: s.days, p80: s.days * 1.5 };
    return { id: s.id, name: s.name, ...m };
  });
  const cur = open.length ? await db.select().from(jobStageLog).where(and(inArray(jobStageLog.jobCardId, open.map((j) => j.id)), isNull(jobStageLog.leftAt))) : [];
  const mats = open.length
    ? rowsOf<{ job_card_id: string; name: string; short: number }>(
        await db.execute(sql`SELECT jm.job_card_id, m.name, (jm.required - jm.issued - coalesce((SELECT sum(qty) FROM material_stock ms WHERE ms.material_id = jm.material_id),0))::float AS short
          FROM job_materials jm JOIN materials m ON m.id = jm.material_id WHERE jm.job_card_id IN (${sql.join(open.map((j) => sql`${j.id}`), sql`, `)}) AND jm.required > jm.issued`),
      )
    : [];
  const carpenters = await db.select({ id: users.id }).from(users).where(and(eq(users.role, "carpenter"), eq(users.active, true)));
  const today = todayIST();
  const ids = workshop.stages.map((s) => s.id);
  const sorted = [...open].sort((a, b) => (a.promisedDate ?? "9999").localeCompare(b.promisedDate ?? "9999"));
  return sorted
    .map((j, i) => {
      const log = cur.find((c) => c.jobCardId === j.id);
      const p = predictDelay({
        stageIndex: Math.max(0, ids.indexOf(j.stage)),
        stages,
        daysInCurrentStage: log ? Math.max(0, (Date.now() - log.enteredAt.getTime()) / 86400_000) : 0,
        promisedDate: j.promisedDate,
        today,
        queueAhead: sorted.slice(0, i).filter((x) => x.stage === j.stage).length,
        carpentersAvailable: Math.max(1, carpenters.length),
        shortages: mats.filter((m) => m.job_card_id === j.id && Number(m.short) > 0).map((m) => m.name),
        onHold: j.status === "on_hold",
      });
      return { job: j, stageName: workshop.stages.find((s) => s.id === j.stage)?.name ?? j.stage, ...p };
    })
    .sort((a, b) => (b.risk === "high" ? 2 : b.risk === "medium" ? 1 : 0) - (a.risk === "high" ? 2 : a.risk === "medium" ? 1 : 0));
}

/* 6 ─ ask your shop data */
export async function askData(db: Executor, question: string, branchId: string | null, userId: string | null): Promise<{ intent: Intent; period: string; answer: string; rows?: [string, string][]; engine: "rules" | "llm" }> {
  const { intent, period } = classifyQuestion(question);
  const to = period.label === "yesterday" ? addDays(todayIST(), -1) : todayIST();
  const from = period.label === "yesterday" ? to : addDays(to, -(period.days - 1));
  const r = { from, to, branchId };
  let answer = "";
  let rows: [string, string][] | undefined;
  switch (intent) {
    case "sales": {
      const s = await stats.salesSummary(db, r);
      answer = `Sales ${period.label}: ${s.orders} orders worth ${formatINR(s.value)} (taxable ${formatINR(s.taxable)}), average order ${formatINR(s.avg)}. Money received: ${formatINR(s.received - s.refunds)}.`;
      break;
    }
    case "margin": {
      const ws = (await getSettings(db, ["workshop"])).workshop;
      const m = await stats.marginByCategory(db, r, ws.overheadPct);
      const best = [...m].filter((x) => x.revenue > 0).sort((a, b) => b.marginPct - a.marginPct);
      answer = best.length ? `Best margin ${period.label}: ${best[0].category} at ${best[0].marginPct}% (${formatINR(best[0].margin)} on ${formatINR(best[0].revenue)}).` : "No sales in this period.";
      rows = best.map((x) => [x.category, `${x.marginPct}% · ${formatINR(x.margin)}`]);
      break;
    }
    case "top_products": {
      const t = await stats.topProducts(db, r, 8);
      answer = t.length ? `Top seller ${period.label}: ${t[0].name} (${t[0].units} units).` : "No sales in this period.";
      rows = t.map((x) => [x.name, `${x.units} units · ${formatINR(x.revenue)}`]);
      break;
    }
    case "outstanding": {
      const s = await stats.salesSummary(db, r);
      answer = `${s.outstandingCount} orders have a balance due, ${formatINR(s.outstanding)} in total (including amounts expected from finance partners).`;
      break;
    }
    case "finance": {
      const x = rowsOf<{ n: number; amt: number }>(await db.execute(sql`SELECT count(*)::int AS n, coalesce(sum(financed),0)::bigint AS amt FROM finance_cases WHERE status IN ('applied','approved')`))[0];
      answer = `${Number(x.n)} finance (EMI) cases are awaiting disbursal, ${formatINR(Number(x.amt))} receivable from partners.`;
      break;
    }
    case "overdue_jobs": {
      const d = await workshopDelays(db);
      const late = d.filter((x) => x.risk === "high");
      answer = `${d.length} job cards are open; ${late.length} are likely to miss the promised date.`;
      rows = late.slice(0, 8).map((x) => [x.job.number, `${x.stageName} · predicted ${x.finish} vs promised ${x.job.promisedDate ?? "-"}`]);
      break;
    }
    case "deliveries": {
      const x = rowsOf<{ status: string; n: number }>(await db.execute(sql`SELECT status, count(*)::int AS n FROM deliveries WHERE scheduled_date = ${todayIST()} GROUP BY 1`));
      const tot = x.reduce((a, y) => a + Number(y.n), 0);
      answer = `${tot} trips today: ${x.map((y) => `${y.n} ${y.status}`).join(", ") || "none"}.`;
      const ot = await stats.deliveriesOnTime(db, { from: addDays(todayIST(), -29), to: todayIST(), branchId });
      answer += ` Last 30 days: ${ot.onPromisePct}% delivered by the promised date.`;
      break;
    }
    case "dead_stock": {
      const a = (await deadStockAdvice(db)).filter((x) => x.status !== "healthy");
      answer = `${a.filter((x) => x.status === "dead").length} dead and ${a.filter((x) => x.status === "slow").length} slow-moving stock lines, ${formatINR(a.reduce((s, x) => s + x.tiedUp, 0))} at cost.`;
      rows = a.slice(0, 8).map((x) => [x.name, `${x.ageDays} days · suggest ${x.pct}% off`]);
      break;
    }
    case "leads_source": {
      const l = await stats.leadsBySource(db, r);
      answer = l.length ? `Most leads ${period.label} came from ${l[0].source.replace("_", " ")} (${l[0].leads}).` : "No leads in this period.";
      rows = l.map((x) => [x.source.replace("_", " "), `${x.leads} leads · ${x.conversion}% won`]);
      break;
    }
    case "conversion": {
      const c = await stats.quoteConversion(db, r);
      answer = `Quotation conversion ${period.label}: ${c.rate}% (${c.converted} won, ${c.lost} lost, ${c.open} open).`;
      break;
    }
    case "best_salesperson": {
      const s = (await stats.bySalesperson(db, r)).filter((x) => x.orders > 0);
      answer = s.length ? `${s[0].name} booked the most ${period.label}: ${s[0].orders} orders worth ${formatINR(s[0].value)}.` : "No orders in this period.";
      rows = s.map((x) => [x.name, `${x.orders} orders · ${formatINR(x.value)}`]);
      break;
    }
    case "low_materials": {
      const m = await stats.lowMaterials(db);
      answer = m.length ? `${m.length} materials are below their reorder level.` : "All materials are above their reorder levels.";
      rows = m.map((x) => [x.name, `${x.qty.toFixed(1)} ${x.unit} (reorder at ${x.reorder})`]);
      break;
    }
    case "service": {
      const x = rowsOf<{ n: number; w: number }>(await db.execute(sql`SELECT count(*)::int AS n, count(*) FILTER (WHERE in_warranty)::int AS w FROM service_tickets WHERE status IN ('open','scheduled','in_progress')`))[0];
      answer = `${Number(x.n)} service complaints are open (${Number(x.w)} in warranty).`;
      break;
    }
    default:
      answer = "I can answer questions about sales, margins, top products, balances due, EMI receivables, workshop delays, deliveries, dead stock, leads, conversion, salespeople, materials and service. Try one of the suggestions.";
  }
  let engine: "rules" | "llm" = "rules";
  if (intent !== "unknown" && llmConfigured()) {
    const better = await llm(db, "ask", "You are a concise assistant for an Indian furniture shop owner. Rephrase the given facts as a 1-3 sentence answer. Never invent numbers.", `Question: ${question}\nFacts: ${answer}\n${rows ? rows.map((x) => x.join(": ")).join("\n") : ""}`, userId);
    if (better) {
      answer = better;
      engine = "llm";
    }
  }
  if (engine === "rules") await db.insert(aiInteractions).values({ feature: "ask", engine, inputRef: intent, output: answer.slice(0, 500), userId });
  return { intent, period: period.label, answer, rows, engine };
}

export async function materialsShort(db: Executor, jobCardId: string) {
  return db
    .select({ materialId: jobMaterials.materialId, required: jobMaterials.required, issued: jobMaterials.issued, inStore: sql<number>`coalesce((SELECT sum(qty) FROM ${materialStock} WHERE ${materialStock.materialId} = ${jobMaterials.materialId}),0)` })
    .from(jobMaterials)
    .where(eq(jobMaterials.jobCardId, jobCardId));
}

export async function productOptions(db: Executor) {
  return db
    .select({ id: products.id, name: products.name, code: products.code, kind: products.kind })
    .from(products)
    .where(eq(products.active, true))
    .orderBy(products.code);
}
