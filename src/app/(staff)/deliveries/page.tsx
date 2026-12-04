import { ScrollRegion } from "@/components/scroll-region";
import Link from "next/link";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { customers, deliveries, orders, users, vehicles } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { addDays, fmtDate, todayIST, WEEKDAYS, weekday } from "@/lib/time";
import { DataTable, PageHeader, Section, StatCard, StatusBadge } from "@/components/kit";
import { deliveriesOnTime } from "@/server/stats";

export const metadata = { title: "Deliveries" };

export default async function Deliveries({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  await requirePage("deliveries.view");
  const sp = await searchParams;
  const today = todayIST();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(sp.date ?? "") ? sp.date! : today;
  const db = await getDb();
  const [trips, vans, people, ready, ot, { delivery }] = await Promise.all([
    db.select().from(deliveries).where(and(eq(deliveries.scheduledDate, date), inArray(deliveries.status, ["scheduled", "dispatched", "delivered", "failed"]))).orderBy(asc(deliveries.slot)),
    db.select().from(vehicles).where(eq(vehicles.active, true)),
    db.select({ id: users.id, name: users.name }).from(users),
    db
      .select({ o: orders, name: customers.name })
      .from(orders)
      .innerJoin(customers, eq(customers.id, orders.customerId))
      .where(and(inArray(orders.status, ["ready", "partly_delivered"]), sql`NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.order_id = ${orders.id} AND d.status IN ('scheduled','dispatched'))`))
      .orderBy(asc(orders.promisedDate))
      .limit(40),
    deliveriesOnTime(db, { from: addDays(today, -29), to: today, branchId: null }),
    getSettings(db, ["delivery"]),
  ]);
  const who = (id: string | null) => people.find((p) => p.id === id)?.name.replace(/ \(.*\)/, "") ?? "—";
  const groups = [...vans.map((v) => ({ key: v.id, title: `${v.name} · ${v.regNo}`, trips: trips.filter((t) => t.vehicleId === v.id) })), { key: "none", title: "No vehicle (pickup / service visit / unassigned)", trips: trips.filter((t) => !t.vehicleId) }];
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 1));
  return (
    <>
      <PageHeader title="Delivery & installation" description={`Slots: ${delivery.slots.join(", ")} · max ${delivery.maxStopsPerVehicle} stops per vehicle per day. Crews use the phone screen “My work”.`} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Trips on this day" value={trips.length} />
        <StatCard label="Delivered on promised date (30 d)" value={`${ot.onPromisePct}%`} sub={`${ot.total} deliveries`} tone={ot.onPromisePct < 85 ? "warn" : "good"} />
        <StatCard label="Delivered on scheduled day (30 d)" value={`${ot.onSchedulePct}%`} />
        <StatCard label="Ready orders without a trip" value={ready.length} tone={ready.length ? "warn" : "default"} />
      </div>
      <ScrollRegion as="nav" label="Days" className="mb-4 flex gap-1 overflow-x-auto">
        {days.map((d) => (
          <Link key={d} href={`/deliveries?date=${d}`} className={`shrink-0 rounded-lg border px-3 py-1.5 text-sm ${d === date ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "bg-white"}`}>
            {d === today ? "Today" : `${WEEKDAYS[weekday(d)]} ${Number(d.slice(8))}`}
          </Link>
        ))}
        <form className="ml-2">
          <input type="date" name="date" defaultValue={date} className="h-9 rounded-lg border px-2 text-sm" aria-label="Pick a date" />
        </form>
      </ScrollRegion>
      <div className="grid gap-4 xl:grid-cols-3">
        {groups.map((g) => (
          <Section key={g.key} title={g.title} description={`${g.trips.length} stop(s) on ${fmtDate(date)}`}>
            {g.trips.length === 0 ? (
              <p className="text-sm text-muted-foreground">Free.</p>
            ) : (
              <ul className="space-y-2" data-testid="trip-list">
                {g.trips.map((t) => (
                  <li key={t.id}>
                    <Link href={`/deliveries/${t.id}`} className="block rounded-lg border p-2 text-sm hover:border-stone-300">
                      <span className="flex items-center justify-between">
                        <b>
                          {t.slot} · {t.number}
                        </b>
                        <StatusBadge status={t.status} />
                      </span>
                      <span className="block text-xs">
                        {t.kind.replace("_", " ")} · {t.contactName}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">{t.address}</span>
                      <span className="block text-xs text-muted-foreground">
                        Driver {who(t.driverId)}
                        {t.crew.length ? ` · fitter ${t.crew.map(who).join(", ")}` : ""}
                        {t.collectAmount > 0 && ` · collect ${formatINR(t.collectAmount)}`}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        ))}
      </div>
      <Section title="Ready to deliver (no trip yet)" className="mt-4">
        <DataTable head={["Order", "Customer", "Promised", "Balance", "Status"]} empty="Everything ready is scheduled.">
          {ready.map(({ o, name }) => (
            <tr key={o.id}>
              <td>
                <Link href={`/orders/${o.id}`} className="font-medium hover:underline">
                  {o.number}
                </Link>
              </td>
              <td>{name}</td>
              <td className={o.promisedDate && o.promisedDate < today ? "text-red-600" : ""}>{fmtDate(o.promisedDate)}</td>
              <td className="tabular text-right">{formatINR(o.total - o.paid)}</td>
              <td>
                <StatusBadge status={o.status} />
              </td>
            </tr>
          ))}
        </DataTable>
      </Section>
    </>
  );
}
