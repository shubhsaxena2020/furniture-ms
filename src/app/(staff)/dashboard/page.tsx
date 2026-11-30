import Link from "next/link";
import { and, asc, desc, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { AlertTriangle, CalendarClock, ClipboardList, Hammer, IndianRupee, Truck, UserPlus, Wallet } from "lucide-react";
import { getDb } from "@/db";
import { customers, deliveries, jobCards, leads, orders, quotes } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { scopeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { formatINR, formatINRCompact } from "@/lib/money";
import { addDays, fmtDate, fmtDateTime, nowMs, todayIST } from "@/lib/time";
import { BarChart } from "@/components/charts";
import { DataTable, PageHeader, Section, StatCard, StatusBadge } from "@/components/kit";
import * as stats from "@/server/stats";

export const metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const user = await requirePage("dashboard.view");
  const db = await getDb();
  const branchId = await scopeBranch(user);
  const today = todayIST();
  const showMoney = can(user.role, "dashboard.sales");
  const mine = user.role === "sales" ? eq(leads.ownerId, user.id) : undefined;
  const bWhere = (col: typeof orders.branchId) => (branchId ? eq(col, branchId) : undefined);
  const [month, todayS, daily, followUps, openQuotes, dueOrders, todaysTrips, low, delayedJobs] = await Promise.all([
    stats.salesSummary(db, { from: addDays(today, -29), to: today, branchId }),
    stats.salesSummary(db, { from: today, to: today, branchId }),
    stats.dailySales(db, { from: addDays(today, -29), to: today, branchId }),
    db
      .select({ id: leads.id, name: leads.name, phone: leads.phone, stage: leads.stage, interest: leads.interest, next: leads.nextFollowUpAt })
      .from(leads)
      .where(and(inArray(leads.stage, ["new", "contacted", "visited", "quoted", "negotiation"]), isNotNull(leads.nextFollowUpAt), lte(leads.nextFollowUpAt, new Date(Date.parse(today + "T23:59:59+05:30"))), mine, branchId ? eq(leads.branchId, branchId) : undefined))
      .orderBy(asc(leads.nextFollowUpAt))
      .limit(8),
    db.select({ n: sql<number>`count(*)::int`, v: sql<number>`coalesce(sum(${quotes.total}),0)::bigint` }).from(quotes).where(and(inArray(quotes.status, ["draft", "sent", "accepted"]), branchId ? eq(quotes.branchId, branchId) : undefined)),
    db
      .select({ id: orders.id, number: orders.number, name: customers.name, total: orders.total, paid: orders.paid, status: orders.status, promised: orders.promisedDate })
      .from(orders)
      .innerJoin(customers, eq(customers.id, orders.customerId))
      .where(and(sql`${orders.total} > ${orders.paid}`, inArray(orders.status, ["confirmed", "in_production", "ready", "partly_delivered", "delivered"]), bWhere(orders.branchId)))
      .orderBy(desc(sql`${orders.total} - ${orders.paid}`))
      .limit(6),
    db.select({ id: deliveries.id, number: deliveries.number, kind: deliveries.kind, slot: deliveries.slot, status: deliveries.status, contact: deliveries.contactName, address: deliveries.address }).from(deliveries).where(eq(deliveries.scheduledDate, today)).orderBy(asc(deliveries.slot)),
    stats.lowMaterials(db),
    db.select({ id: jobCards.id, number: jobCards.number, title: jobCards.title, stage: jobCards.stage, promised: jobCards.promisedDate, status: jobCards.status }).from(jobCards).where(and(inArray(jobCards.status, ["open", "in_progress", "on_hold"]), lte(jobCards.promisedDate, addDays(today, 2)))).orderBy(asc(jobCards.promisedDate)).limit(6),
  ]);
  return (
    <>
      <PageHeader
        title={`Namaste, ${user.name.split(" ")[0]}`}
        description={`${fmtDate(today)}${branchId ? "" : " · all branches"}`}
        actions={
          <>
            {can(user.role, "quotes.manage") && (
              <Link href="/quotes/new" className="rounded-lg bg-[var(--brand)] px-3 py-2 text-sm font-medium text-white">
                New quotation
              </Link>
            )}
            {can(user.role, "orders.create") && (
              <Link href="/orders/new" className="rounded-lg border bg-white px-3 py-2 text-sm font-medium">
                New order
              </Link>
            )}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {showMoney ? (
          <>
            <StatCard label="Sales today" value={formatINR(todayS.value)} sub={`${todayS.orders} orders`} icon={IndianRupee} testId="kpi-today" />
            <StatCard label="Sales, last 30 days" value={formatINRCompact(month.value)} sub={`${month.orders} orders · avg ${formatINRCompact(month.avg)}`} icon={ClipboardList} href="/reports" />
            <StatCard label="Received, last 30 days" value={formatINRCompact(month.received - month.refunds)} sub="advances + balances" icon={Wallet} href="/payments" />
            <StatCard label="Balance due" value={formatINRCompact(month.outstanding)} sub={`${month.outstandingCount} orders`} icon={AlertTriangle} tone={month.outstanding > 0 ? "warn" : "default"} href="/payments?tab=due" />
          </>
        ) : (
          <>
            <StatCard label="Trips today" value={todaysTrips.length} icon={Truck} href="/deliveries" />
            <StatCard label="Jobs due in 2 days" value={delayedJobs.length} icon={Hammer} href="/workshop" tone={delayedJobs.length ? "warn" : "default"} />
            <StatCard label="Materials low" value={low.length} icon={AlertTriangle} href="/materials" tone={low.length ? "warn" : "default"} />
            <StatCard label="Open quotations" value={Number(openQuotes[0]?.n ?? 0)} icon={ClipboardList} href="/quotes" />
          </>
        )}
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        {showMoney && (
          <Section title="Sales, last 30 days" className="xl:col-span-2">
            <BarChart data={daily} format={(v) => formatINR(v)} ariaLabel="Daily sales for the last 30 days" />
          </Section>
        )}
        {can(user.role, "leads.manage") && (
          <Section title={<span className="flex items-center gap-1.5"><UserPlus className="size-4" /> Follow-ups due</span>} actions={<Link href="/leads" className="text-xs underline">All leads</Link>}>
            {followUps.length === 0 ? (
              <p className="text-sm text-muted-foreground">No follow-ups due today.</p>
            ) : (
              <ul className="divide-y text-sm" data-testid="followups">
                {followUps.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                    <Link href={`/leads/${l.id}`} className="min-w-0">
                      <span className="block truncate font-medium">{l.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{l.interest}</span>
                    </Link>
                    <span className="text-right text-xs">
                      <StatusBadge status={l.stage} />
                      <span className={`mt-0.5 block ${l.next && l.next.getTime() < nowMs() - 3600_000 ? "text-red-600" : "text-muted-foreground"}`}>{fmtDateTime(l.next)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}
        <Section title={<span className="flex items-center gap-1.5"><CalendarClock className="size-4" /> Today&apos;s trips</span>} actions={<Link href="/deliveries" className="text-xs underline">Board</Link>}>
          {todaysTrips.length === 0 ? (
            <p className="text-sm text-muted-foreground">No deliveries or visits today.</p>
          ) : (
            <ul className="divide-y text-sm">
              {todaysTrips.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 py-2">
                  <Link href={`/deliveries/${d.id}`} className="min-w-0">
                    <span className="block font-medium">
                      {d.slot} · {d.contact || d.number}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{d.address}</span>
                  </Link>
                  <StatusBadge status={d.status} />
                </li>
              ))}
            </ul>
          )}
        </Section>
        {showMoney && (
          <Section title="Largest balances due" actions={<Link href="/payments?tab=due" className="text-xs underline">All</Link>}>
            <DataTable head={["Order", "Customer", "Due"]}>
              {dueOrders.map((o) => (
                <tr key={o.id}>
                  <td>
                    <Link href={`/orders/${o.id}`} className="font-medium underline-offset-2 hover:underline">
                      {o.number}
                    </Link>
                  </td>
                  <td className="max-w-[140px] truncate">{o.name}</td>
                  <td className="tabular text-right">{formatINR(o.total - o.paid)}</td>
                </tr>
              ))}
            </DataTable>
          </Section>
        )}
        {can(user.role, "workshop.view") && (
          <Section title="Job cards due within 2 days" actions={<Link href="/workshop" className="text-xs underline">Workshop</Link>}>
            {delayedJobs.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing due.</p>
            ) : (
              <ul className="divide-y text-sm">
                {delayedJobs.map((j) => (
                  <li key={j.id} className="flex items-center justify-between gap-2 py-2">
                    <Link href={`/workshop/${j.id}`} className="min-w-0">
                      <span className="block font-medium">{j.number}</span>
                      <span className="block truncate text-xs text-muted-foreground">{j.title}</span>
                    </Link>
                    <span className={`text-xs ${j.promised && j.promised < today ? "font-semibold text-red-600" : "text-muted-foreground"}`}>{fmtDate(j.promised)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        )}
        {low.length > 0 && can(user.role, "materials.view") && (
          <Section title="Materials below reorder level" actions={<Link href="/materials" className="text-xs underline">Materials</Link>}>
            <ul className="divide-y text-sm">
              {low.slice(0, 6).map((m) => (
                <li key={m.id} className="flex justify-between gap-2 py-1.5">
                  <span className="truncate">{m.name}</span>
                  <span className="tabular text-amber-700">
                    {m.qty.toFixed(1)} / {m.reorder} {m.unit}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </>
  );
}
