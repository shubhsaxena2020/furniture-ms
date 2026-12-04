import Link from "next/link";
import { and, asc, desc, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { AlertTriangle, ClipboardList, Hammer, IndianRupee, Truck, Wallet } from "lucide-react";
import { getDb } from "@/db";
import { customers, deliveries, jobCards, leads, orders, quotes } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { scopeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { formatINR, formatINRCompact } from "@/lib/money";
import { addDays, fmtDate, fmtDateTime, nowMs, todayIST } from "@/lib/time";
import { StatusBadge } from "@/components/kit";
import { ActionBar, AttentionList, DCard, Fold, KpiCard, primaryBtn, QuickLinks, secondaryBtn, SectionTitle, TrendChart, type AttentionRow } from "@/components/dashboard-kit";
import { ctaStake, quickActionsFor } from "@/lib/quick-actions";
import { StakeCta } from "@/components/stake-cta";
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
  const [month, todayS, daily, followUps, openQuotes, dueOrders, todaysTrips, low, delayedJobs, openLeadRows, jobsDueRows] = await Promise.all([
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
    // Real counts for the primary CTA's hover stake (the lists above are capped).
    db.select({ n: sql<number>`count(*)::int` }).from(leads).where(and(inArray(leads.stage, ["new", "contacted", "visited", "quoted", "negotiation"]), mine, branchId ? eq(leads.branchId, branchId) : undefined)),
    db.select({ n: sql<number>`count(*)::int` }).from(jobCards).where(and(inArray(jobCards.status, ["open", "in_progress", "on_hold"]), lte(jobCards.promisedDate, addDays(today, 2)))),
  ]);
  const points = daily.map((d, i) => ({ x: new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(addDays(today, i - 29) + "T00:00:00Z")), y: d.value }));
  const actions = quickActionsFor(user.role);
  const primary = actions[0];
  const stake = primary
    ? ctaStake(
        primary.id,
        {
          openLeads: can(user.role, "leads.manage") ? Number(openLeadRows[0]?.n ?? 0) : undefined,
          leadsMineOnly: Boolean(mine),
          dueAmount: showMoney ? month.outstanding : undefined,
          dueOrders: showMoney ? month.outstandingCount : undefined,
          jobsDue: can(user.role, "workshop.view") ? Number(jobsDueRows[0]?.n ?? 0) : undefined,
        },
        formatINRCompact,
      )
    : null;
  const secondaryActions = actions.slice(1, 4);
  const overdueFollow = (l: (typeof followUps)[number]) => Boolean(l.next && l.next.getTime() < nowMs() - 3600_000);
  const attention: AttentionRow[] = [
    ...(showMoney ? dueOrders.slice(0, 4).map((o) => ({ key: `due-${o.id}`, label: `Balance due · ${o.number} · ${o.name}`, meta: formatINR(o.total - o.paid), bad: true, href: `/orders/${o.id}` })) : []),
    ...(can(user.role, "leads.manage") ? followUps.slice(0, 4).map((l) => ({ key: `lead-${l.id}`, label: `Follow up · ${l.name}`, meta: fmtDateTime(l.next), bad: overdueFollow(l), href: `/leads/${l.id}` })) : []),
    ...(can(user.role, "workshop.view") ? delayedJobs.slice(0, 4).map((j) => ({ key: `job-${j.id}`, label: `Job due · ${j.number} · ${j.title}`, meta: fmtDate(j.promised), bad: Boolean(j.promised && j.promised < today), href: `/workshop/${j.id}` })) : []),
    ...(low.length > 0 && can(user.role, "materials.view") ? [{ key: "low", label: `${low.length} material${low.length > 1 ? "s" : ""} below reorder level`, meta: "Materials", bad: true, href: "/materials" }] : []),
  ];
  const links = [
    { href: "/customers", label: "Customers", show: can(user.role, "customers.view") },
    { href: "/orders", label: "Sales orders", show: can(user.role, "orders.view") },
    { href: "/catalogue", label: "Catalogue", show: can(user.role, "catalogue.view") },
    { href: "/stock", label: "Stock", show: can(user.role, "stock.view") },
    { href: "/deliveries", label: "Deliveries", show: can(user.role, "deliveries.view") },
    { href: "/reports", label: "Reports", show: can(user.role, "reports.sales") },
  ].filter((l) => l.show);
  return (
    <div className="grid gap-4">
      <ActionBar
        title="Dashboard"
        subtitle={`${fmtDate(today)}${branchId ? "" : " · all branches"}`}
        secondary={secondaryActions.map((a) => (
          <Link key={a.id} href={a.href} className={secondaryBtn}>{a.label}</Link>
        ))}
        primary={primary && <StakeCta href={primary.href} label={primary.label} stake={stake} className={primaryBtn} />}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {showMoney ? (
          <>
            <KpiCard label="Sales today" value={formatINR(todayS.value)} context={`${todayS.orders} orders`} icon={IndianRupee} testId="kpi-today" />
            <KpiCard label="Sales, 30 days" value={formatINRCompact(month.value)} context={`${month.orders} orders · avg ${formatINRCompact(month.avg)}`} icon={ClipboardList} href="/reports" />
            <KpiCard label="Received, 30 days" value={formatINRCompact(month.received - month.refunds)} context="advances + balances" icon={Wallet} href="/payments" />
            <KpiCard label="Balance due" value={formatINRCompact(month.outstanding)} context={`${month.outstandingCount} orders`} tone={month.outstanding > 0 ? "bad" : "muted"} icon={AlertTriangle} href="/payments?tab=due" />
          </>
        ) : (
          <>
            <KpiCard label="Trips today" value={todaysTrips.length} icon={Truck} href="/deliveries" />
            <KpiCard label="Jobs due in 2 days" value={delayedJobs.length} icon={Hammer} href="/workshop" tone={delayedJobs.length ? "warn" : "muted"} />
            <KpiCard label="Materials low" value={low.length} icon={AlertTriangle} href="/materials" tone={low.length ? "warn" : "muted"} />
            <KpiCard label="Open quotations" value={Number(openQuotes[0]?.n ?? 0)} icon={ClipboardList} href="/quotes" />
          </>
        )}
      </div>
      <div className="grid gap-4 lg:grid-cols-5">
        {showMoney && (
          <DCard className="lg:col-span-3">
            <SectionTitle meta="Last 30 days">Sales</SectionTitle>
            <TrendChart points={points} label="Daily sales for the last 30 days" format={(v) => formatINRCompact(v)} />
          </DCard>
        )}
        <DCard className={showMoney ? "lg:col-span-2" : "lg:col-span-5"}>
          <SectionTitle meta={attention.length ? `${attention.length} open` : undefined}>Needs attention</SectionTitle>
          <AttentionList rows={attention} />
        </DCard>
      </div>
      <QuickLinks links={links} />
      <div className="grid gap-2">
        <Fold title="Today's trips" summary={todaysTrips.length ? `${todaysTrips.length} deliveries or visits` : "none today"}>
          {todaysTrips.length === 0 ? (
            <p className="py-4 text-[13px] text-stone-600">No deliveries or visits today.</p>
          ) : (
            <ul className="divide-y text-[13px]">
              {todaysTrips.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 py-2">
                  <Link href={`/deliveries/${d.id}`} className="min-w-0">
                    <span className="block font-medium">{d.slot} · {d.contact || d.number}</span>
                    <span className="block truncate text-stone-600">{d.address}</span>
                  </Link>
                  <StatusBadge status={d.status} />
                </li>
              ))}
            </ul>
          )}
        </Fold>
        {can(user.role, "leads.manage") && (
          <Fold open title="Follow-ups due" summary={followUps.length ? `${followUps.length} lead${followUps.length > 1 ? "s" : ""}` : "none due today"}>
            {followUps.length === 0 ? (
              <p className="py-4 text-[13px] text-stone-600">No follow-ups due today.</p>
            ) : (
              <ul className="divide-y text-[13px]" data-testid="followups">
                {followUps.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                    <Link href={`/leads/${l.id}`} className="min-w-0">
                      <span className="block truncate font-medium">{l.name}</span>
                      <span className="block truncate text-stone-600">{l.interest}</span>
                    </Link>
                    <span className="text-right">
                      <StatusBadge status={l.stage} />
                      <span className={`mt-0.5 block ${overdueFollow(l) ? "text-red-700" : "text-stone-600"}`}>{fmtDateTime(l.next)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Fold>
        )}
        {can(user.role, "workshop.view") && (
          <Fold title="Job cards due within 2 days" summary={delayedJobs.length ? `${delayedJobs.length} job${delayedJobs.length > 1 ? "s" : ""}` : "nothing due"}>
            {delayedJobs.length === 0 ? (
              <p className="py-4 text-[13px] text-stone-600">Nothing due.</p>
            ) : (
              <ul className="divide-y text-[13px]">
                {delayedJobs.map((j) => (
                  <li key={j.id} className="flex items-center justify-between gap-2 py-2">
                    <Link href={`/workshop/${j.id}`} className="min-w-0">
                      <span className="block font-medium">{j.number}</span>
                      <span className="block truncate text-stone-600">{j.title}</span>
                    </Link>
                    <span className={j.promised && j.promised < today ? "font-medium text-red-700" : "text-stone-600"}>{fmtDate(j.promised)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Fold>
        )}
        {low.length > 0 && can(user.role, "materials.view") && (
          <Fold title="Materials below reorder level" summary={`${low.length} item${low.length > 1 ? "s" : ""}`}>
            <ul className="divide-y text-[13px]">
              {low.slice(0, 6).map((m) => (
                <li key={m.id} className="flex justify-between gap-2 py-2">
                  <span className="truncate">{m.name}</span>
                  <span className="tabular-nums text-stone-600">{m.qty.toFixed(1)} / {m.reorder} {m.unit}</span>
                </li>
              ))}
            </ul>
          </Fold>
        )}
      </div>
    </div>
  );
}
