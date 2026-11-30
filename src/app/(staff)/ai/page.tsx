import Link from "next/link";
import { asc, eq, inArray } from "drizzle-orm";
import { MessageCircle } from "lucide-react";
import { getDb } from "@/db";
import { productVariants, products } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { scopeBranch } from "@/lib/branch";
import { can, type Permission } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { fillTemplate, firstName, waLink } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { fmtDate } from "@/lib/time";
import { SUGGESTED_QUESTIONS } from "@/lib/ai/engines";
import { BarChart } from "@/components/charts";
import { DataTable, EngineNote, PageHeader, Section, StatusBadge, TabLinks } from "@/components/kit";
import { AskBox, PriceTool } from "@/components/ai-widgets";
import { deadStockAdvice, llmConfigured, scoredLeads, seasonalDemand, workshopDelays } from "@/server/ai";

export const metadata = { title: "AI assistant" };

const TABS: { key: string; label: string; perm: Permission }[] = [
  { key: "price", label: "Quote & price", perm: "ai.price" },
  { key: "deadstock", label: "Dead stock", perm: "ai.deadstock" },
  { key: "season", label: "Demand by season", perm: "ai.season" },
  { key: "leads", label: "Lead scoring", perm: "ai.leads" },
  { key: "delays", label: "Workshop delays", perm: "ai.delays" },
  { key: "ask", label: "Ask your shop data", perm: "ai.ask" },
];

export default async function AiPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requirePage("ai.view");
  const allowed = TABS.filter((t) => can(user.role, t.perm));
  const req = (await searchParams).tab;
  const tab = allowed.find((t) => t.key === req)?.key ?? allowed[0]?.key;
  const db = await getDb();
  return (
    <>
      <PageHeader title="AI assistant" description={llmConfigured() ? "Built-in engines with an optional AI model for wording (configured)." : "Every feature runs on built-in statistical engines: no paid AI model, no card, works offline from your own data."} />
      <TabLinks active={tab ?? ""} tabs={allowed.map((t) => ({ key: t.key, label: t.label, href: `/ai?tab=${t.key}` }))} />
      {tab === "price" && (await Price())}
      {tab === "deadstock" && (await DeadStock())}
      {tab === "season" && (await Season())}
      {tab === "leads" && (await Leads({ branchId: await scopeBranch(user), userName: user.name }))}
      {tab === "delays" && (await Delays())}
      {tab === "ask" && (
        <Section title="Ask your shop data" description="Questions are matched to live figures (sales, margins, dues, deliveries, workshop, stock, leads). Names and phone numbers are never sent anywhere.">
          <AskBox suggestions={SUGGESTED_QUESTIONS} />
        </Section>
      )}
    </>
  );

  async function Price() {
    const rows = await db
      .select({ id: products.id, name: products.name, code: products.code, vid: productVariants.id, vname: productVariants.name, dims: productVariants.dims })
      .from(products)
      .innerJoin(productVariants, eq(productVariants.productId, products.id))
      .where(inArray(products.kind, ["made_to_order", "both"]))
      .orderBy(asc(products.code), asc(productVariants.sku));
    const map = new Map<string, { id: string; label: string; variants: { id: string; name: string; dims: { l: number; w: number; h: number } | null }[] }>();
    for (const r of rows) {
      const e = map.get(r.id) ?? { id: r.id, label: `${r.code} ${r.name}`, variants: [] };
      e.variants.push({ id: r.vid, name: r.vname, dims: r.dims ? { l: r.dims.l, w: r.dims.w, h: r.dims.h } : null });
      map.set(r.id, e);
    }
    return (
      <Section title="Price a custom piece" description="Pick the closest product and enter the customer's size. The engine scales the bill of materials by area, adds labour and overhead, applies your margin rules and checks your quote history.">
        <PriceTool products={[...map.values()]} />
      </Section>
    );
  }

  async function DeadStock() {
    const rows = (await deadStockAdvice(db)).filter((r) => r.status !== "healthy");
    const tied = rows.reduce((s, r) => s + r.tiedUp, 0);
    return (
      <Section title={`Slow movers and dead stock: ${formatINR(tied)} tied up at cost`} description="Markdown ladder and floor margins come from Settings → Pricing. Discounts never go below the floor price.">
        <DataTable head={["Item", "Location", "Units", "Age", "Last sale", "Sold 90 d", "Status", "Suggest", "New price", "Why"]} empty="No slow movers. 🎉">
          {rows.map((r) => (
            <tr key={r.key} data-testid="deadstock-row">
              <td className="text-xs">{r.name}</td>
              <td className="text-xs">{r.location}</td>
              <td className="tabular text-right">{r.qty}</td>
              <td className="tabular text-right">{r.ageDays} d</td>
              <td className="tabular text-right">{r.daysSinceSale == null ? "never" : `${r.daysSinceSale} d`}</td>
              <td className="tabular text-right">{r.sold90}</td>
              <td>
                <StatusBadge status={r.status} />
              </td>
              <td className="tabular text-right font-medium">{r.pct}% off</td>
              <td className="tabular text-right">
                {formatINR(r.newPrice)}
                <span className="block text-xs text-muted-foreground line-through">{formatINR(r.price)}</span>
              </td>
              <td className="max-w-[260px] text-xs">{r.reason}</td>
            </tr>
          ))}
        </DataTable>
        <div className="mt-3">
          <EngineNote engine="rules" />
        </div>
      </Section>
    );
  }

  async function Season() {
    const s = await seasonalDemand(db);
    return (
      <div className="grid gap-4 xl:grid-cols-2">
        <Section title="Festival & wedding calendar (Settings → Seasons)" className="xl:col-span-2">
          <ul className="grid gap-1 text-sm sm:grid-cols-2">
            {s.festivals.map((f) => (
              <li key={f.name}>
                <b>{f.name}</b> ({new Date(2026, f.month - 1, 1).toLocaleString("en-IN", { month: "long" })}): {f.note}
              </li>
            ))}
          </ul>
        </Section>
        {s.categories.map((c) => (
          <Section key={c.slug} title={c.name} description={`Level ${c.level} units/month · trend ×${c.trend} · free stock ${c.free}`}>
            <BarChart data={c.forecast.map((f) => ({ label: f.month, value: f.units }))} format={(v) => `${v} units`} ariaLabel={`Forecast for ${c.name}`} height={110} />
            <DataTable head={["Month", "Season index", "Forecast units", "Forecast value"]}>
              {c.forecast.map((f) => (
                <tr key={f.month}>
                  <td>{f.month}</td>
                  <td className="tabular text-right">×{f.index}</td>
                  <td className="tabular text-right">{f.units}</td>
                  <td className="tabular text-right">{formatINR(f.value)}</td>
                </tr>
              ))}
            </DataTable>
            {c.gap > 0 && <p className="mt-2 text-sm text-amber-800">Plan {c.gap} more units (production or purchase) before the season.</p>}
          </Section>
        ))}
        <div className="xl:col-span-2">
          <EngineNote engine="rules">Seasonal index per month = your own sales history blended with the festival/wedding priors in Settings (more history → more weight on your data), × 90-day trend (capped ±25%).</EngineNote>
        </div>
      </div>
    );
  }

  async function Leads({ branchId, userName }: { branchId: string | null; userName: string }) {
    const [rows, { templates, brand }] = await Promise.all([scoredLeads(db, branchId), getSettings(db, ["templates", "brand"])]);
    return (
      <Section title="Open leads ranked by score" description="Score = your source conversion rates, stage, budget vs typical price, urgency, engagement and time since last contact.">
        <DataTable head={["Lead", "Score", "Why", "Next best action", "Follow-up", ""]}>
          {rows.slice(0, 60).map((r) => (
            <tr key={r.lead.id} data-testid="scored-lead">
              <td>
                <Link href={`/leads/${r.lead.id}`} className="font-medium hover:underline">
                  {r.lead.name}
                </Link>
                <span className="block text-xs text-muted-foreground">{r.lead.interest}</span>
              </td>
              <td>
                <StatusBadge status={r.band} label={`${r.score} ${r.band}`} />
              </td>
              <td className="max-w-[260px] text-xs">{r.reasons.slice(0, 3).join(" · ")}</td>
              <td className="max-w-[220px] text-xs">{r.next}</td>
              <td className="text-xs">{fmtDate(r.lead.nextFollowUpAt?.toISOString().slice(0, 10))}</td>
              <td>
                <a href={waLink(r.lead.phone, fillTemplate(templates.followUp, { name: firstName(r.lead.name), brand: brand.name, staff: firstName(userName), interest: r.lead.interest.split(",")[0] || "furniture" }))} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-emerald-300 px-2 py-1 text-xs text-emerald-800">
                  <MessageCircle className="size-3.5" /> Draft
                </a>
              </td>
            </tr>
          ))}
        </DataTable>
        <div className="mt-3">
          <EngineNote engine="rules" />
        </div>
      </Section>
    );
  }

  async function Delays() {
    const rows = await workshopDelays(db);
    return (
      <Section title="Job cards likely to miss the promised date" description="Remaining stages × your historical stage times (median and 80th percentile), the queue in each stage, material shortages and holds.">
        <DataTable head={["Job card", "Stage", "Promised", "Expected", "Pessimistic", "Risk", "Main reason"]}>
          {rows.map((r) => (
            <tr key={r.job.id} data-testid="delay-row">
              <td>
                <Link href={`/workshop/${r.job.id}`} className="font-medium hover:underline">
                  {r.job.number}
                </Link>
                <span className="block max-w-[220px] truncate text-xs text-muted-foreground">{r.job.title}</span>
              </td>
              <td className="text-xs">{r.stageName}</td>
              <td>{fmtDate(r.job.promisedDate)}</td>
              <td>{fmtDate(r.finish)}</td>
              <td>{fmtDate(r.finishP80)}</td>
              <td>
                <StatusBadge status={r.risk === "low" ? "healthy" : r.risk} label={r.risk} />
              </td>
              <td className="max-w-[260px] text-xs">{r.reason}</td>
            </tr>
          ))}
        </DataTable>
        <div className="mt-3">
          <EngineNote engine="rules" />
        </div>
      </Section>
    );
  }
}
