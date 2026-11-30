import { getDb } from "@/db";
import { requirePage } from "@/lib/auth";
import { scopeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { formatINR, formatINRCompact } from "@/lib/money";
import { getSetting } from "@/lib/settings";
import { addDays, todayIST } from "@/lib/time";
import { BarChart } from "@/components/charts";
import { DataTable, PageHeader, Section, SOURCE_LABEL, StatCard } from "@/components/kit";
import * as stats from "@/server/stats";

export const metadata = { title: "Reports" };

function Csv({ report, from, to }: { report: string; from: string; to: string }) {
  return (
    <a href={`/api/reports/csv?report=${report}&from=${from}&to=${to}`} className="text-xs underline" data-testid={`csv-${report}`}>
      CSV
    </a>
  );
}

export default async function Reports({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const user = await requirePage("reports.sales");
  const sp = await searchParams;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "") ? sp.to! : todayIST();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "") ? sp.from! : addDays(to, -29);
  const db = await getDb();
  const branchId = await scopeBranch(user);
  const r = { from, to, branchId };
  const ws = await getSetting(db, "workshop");
  const full = can(user.role, "reports.view");
  const [summary, daily, margin, top, people, ageing, throughput, ot, leads, conv, gst] = await Promise.all([
    stats.salesSummary(db, r),
    stats.dailySales(db, r),
    full ? stats.marginByCategory(db, r, ws.overheadPct) : Promise.resolve([]),
    stats.topProducts(db, r, 12),
    stats.bySalesperson(db, r),
    full || can(user.role, "reports.stock") ? stats.stockAgeing(db) : Promise.resolve([]),
    stats.workshopThroughput(db, 12),
    stats.deliveriesOnTime(db, r),
    stats.leadsBySource(db, r),
    stats.quoteConversion(db, r),
    full ? stats.gstSummary(db, r) : Promise.resolve([]),
  ]);
  const buckets = stats.ageBuckets(ageing);
  const dead = ageing.filter((x) => (x.daysSinceSale ?? x.ageDays) >= 120 && x.sold90 === 0).sort((a, b) => b.value - a.value);
  const totalMargin = margin.reduce((s, m) => s + m.margin, 0);
  const totalRev = margin.reduce((s, m) => s + m.revenue, 0);
  const presets = [
    ["Last 7 days", addDays(todayIST(), -6), todayIST()],
    ["Last 30 days", addDays(todayIST(), -29), todayIST()],
    ["Last 90 days", addDays(todayIST(), -89), todayIST()],
    ["This month", todayIST().slice(0, 8) + "01", todayIST()],
  ];
  return (
    <>
      <PageHeader title="Reports" description={`${from} to ${to}${branchId ? "" : " · all branches"}. Every table exports to CSV.`} />
      <form className="mb-4 flex flex-wrap items-end gap-2 text-sm">
        <label className="grid gap-1">
          From <input type="date" name="from" defaultValue={from} className="h-9 rounded-lg border bg-white px-2" />
        </label>
        <label className="grid gap-1">
          To <input type="date" name="to" defaultValue={to} className="h-9 rounded-lg border bg-white px-2" />
        </label>
        <button className="h-9 rounded-lg border bg-white px-3">Show</button>
        {presets.map(([l, f, t]) => (
          <a key={l} href={`/reports?from=${f}&to=${t}`} className="h-9 rounded-lg border bg-white px-3 leading-9">
            {l}
          </a>
        ))}
      </form>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Orders" value={summary.orders} />
        <StatCard label="Sales (incl. GST)" value={formatINRCompact(summary.value)} />
        <StatCard label="Received" value={formatINRCompact(summary.received - summary.refunds)} />
        {full && <StatCard label="Gross margin" value={totalRev ? `${Math.round((totalMargin / totalRev) * 1000) / 10}%` : "—"} sub={formatINRCompact(totalMargin)} />}
        <StatCard label="Quote conversion" value={`${conv.rate}%`} sub={`${conv.converted} won / ${conv.lost} lost`} />
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Section title="Daily sales" actions={<Csv report="orders" from={from} to={to} />} className="xl:col-span-2">
          <BarChart data={daily} format={(v) => formatINR(v)} ariaLabel="Daily sales" />
        </Section>
        {full && (
          <Section title="Margin by category" description="Revenue = taxable value. Cost = average cost for stock items, actual job-card cost (materials + labour + overhead) for custom pieces." actions={<Csv report="margin" from={from} to={to} />}>
            <DataTable head={["Category", "Units", "Revenue", "Cost", "Margin", "%"]}>
              {margin.map((m) => (
                <tr key={m.slug}>
                  <td>{m.category}</td>
                  <td className="tabular text-right">{m.units}</td>
                  <td className="tabular text-right">{formatINR(m.revenue)}</td>
                  <td className="tabular text-right">{formatINR(m.cost)}</td>
                  <td className="tabular text-right">{formatINR(m.margin)}</td>
                  <td className={`tabular text-right ${m.marginPct < 20 ? "text-amber-700" : ""}`}>{m.marginPct}%</td>
                </tr>
              ))}
            </DataTable>
          </Section>
        )}
        <Section title="Top products" actions={<Csv report="top_products" from={from} to={to} />}>
          <DataTable head={["Product", "Units", "Revenue"]}>
            {top.map((t) => (
              <tr key={t.code}>
                <td>
                  {t.name}
                  <span className="block text-xs text-muted-foreground">{t.code}</span>
                </td>
                <td className="tabular text-right">{t.units}</td>
                <td className="tabular text-right">{formatINR(t.revenue)}</td>
              </tr>
            ))}
          </DataTable>
        </Section>
        <Section title="Salespeople" actions={<Csv report="salespeople" from={from} to={to} />}>
          <DataTable head={["Name", "Orders", "Booked", "Delivered (taxable)", "Commission"]}>
            {people
              .filter((p) => p.orders > 0 || p.deliveredTaxable > 0)
              .map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td className="tabular text-right">{p.orders}</td>
                  <td className="tabular text-right">{formatINR(p.value)}</td>
                  <td className="tabular text-right">{formatINR(p.deliveredTaxable)}</td>
                  <td className="tabular text-right">{formatINR(p.commission)}</td>
                </tr>
              ))}
          </DataTable>
        </Section>
        <Section title="Leads by source" actions={<Csv report="leads" from={from} to={to} />}>
          <DataTable head={["Source", "Leads", "Won", "Lost", "Open", "Conversion"]}>
            {leads.map((l) => (
              <tr key={l.source}>
                <td>{SOURCE_LABEL[l.source]}</td>
                <td className="tabular text-right">{l.leads}</td>
                <td className="tabular text-right">{l.won}</td>
                <td className="tabular text-right">{l.lost}</td>
                <td className="tabular text-right">{l.open}</td>
                <td className="tabular text-right">{l.conversion}%</td>
              </tr>
            ))}
          </DataTable>
        </Section>
        {ageing.length > 0 && (
          <Section title="Stock ageing (today)" actions={<Csv report="stock_ageing" from={from} to={to} />}>
            <DataTable head={["Age", "Units", "Value at cost"]}>
              {buckets.map((b) => (
                <tr key={b.label}>
                  <td>{b.label}</td>
                  <td className="tabular text-right">{b.units}</td>
                  <td className="tabular text-right">{formatINR(b.value)}</td>
                </tr>
              ))}
            </DataTable>
            <h3 className="mt-4 mb-1 text-sm font-semibold">Dead stock (no sale for 120+ days)</h3>
            <DataTable head={["Item", "Location", "Units", "Age", "Value"]} empty="No dead stock.">
              {dead.slice(0, 10).map((d) => (
                <tr key={`${d.locationId}-${d.variantId}`}>
                  <td className="text-xs">{d.name}</td>
                  <td className="text-xs">{d.location}</td>
                  <td className="tabular text-right">{d.onHand}</td>
                  <td className="tabular text-right">{d.ageDays} d</td>
                  <td className="tabular text-right">{formatINR(d.value)}</td>
                </tr>
              ))}
            </DataTable>
          </Section>
        )}
        <Section title="Workshop throughput (last 12 weeks)" actions={<Csv report="workshop" from={from} to={to} />}>
          <BarChart data={throughput.map((w) => ({ label: w.week.slice(5), value: w.done }))} ariaLabel="Job cards completed per week" format={(v) => `${v} done`} />
          <p className="mt-2 text-sm">
            Completed {throughput.reduce((s, w) => s + w.done, 0)} job cards; on time {throughput.reduce((s, w) => s + w.done, 0) ? Math.round((throughput.reduce((s, w) => s + w.onTime, 0) / throughput.reduce((s, w) => s + w.done, 0)) * 100) : 0}%; average {throughput.length ? Math.round((throughput.reduce((s, w) => s + w.avgDays * w.done, 0) / Math.max(1, throughput.reduce((s, w) => s + w.done, 0))) * 10) / 10 : 0} days from order to ready.
          </p>
        </Section>
        <Section title="Deliveries on time" actions={<Csv report="deliveries" from={from} to={to} />}>
          <div className="grid grid-cols-2 gap-3">
            <StatCard label="Delivered" value={ot.total} />
            <StatCard label="By promised date" value={`${ot.onPromisePct}%`} tone={ot.onPromisePct < 85 ? "warn" : "good"} />
            <StatCard label="On scheduled day" value={`${ot.onSchedulePct}%`} />
            <StatCard label="Failed attempts" value={ot.failed} />
          </div>
        </Section>
        {full && (
          <Section title="GST summary by HSN (issued invoices)" description="Use with the sales register CSV for GSTR-1. Confirm figures with your CA." actions={<Csv report="gst_hsn" from={from} to={to} />} className="xl:col-span-2">
            <DataTable head={["HSN", "Rate", "Qty", "Taxable", "CGST", "SGST", "IGST"]}>
              {gst.map((g) => (
                <tr key={`${g.hsn}-${g.rateBp}`}>
                  <td>{g.hsn}</td>
                  <td>{g.rateBp / 100}%</td>
                  <td className="tabular text-right">{g.qty}</td>
                  <td className="tabular text-right">{formatINR(g.taxable)}</td>
                  <td className="tabular text-right">{formatINR(g.cgst)}</td>
                  <td className="tabular text-right">{formatINR(g.sgst)}</td>
                  <td className="tabular text-right">{formatINR(g.igst)}</td>
                </tr>
              ))}
            </DataTable>
          </Section>
        )}
      </div>
    </>
  );
}
