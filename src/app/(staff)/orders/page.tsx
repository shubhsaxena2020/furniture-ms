import Link from "next/link";
import { and, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { getDb } from "@/db";
import { customers, orders, users, type OrderStatus } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { scopeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { fmtDate, todayIST } from "@/lib/time";
import { DataTable, PageHeader, Section, SOURCE_LABEL, StatusBadge, TabLinks } from "@/components/kit";

export const metadata = { title: "Sales orders" };

const TABS: Record<string, OrderStatus[]> = {
  active: ["confirmed", "in_production", "ready", "partly_delivered"],
  production: ["in_production"],
  ready: ["ready"],
  delivered: ["delivered", "closed"],
  cancelled: ["cancelled"],
};

export default async function Orders({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  const user = await requirePage("orders.view");
  const sp = await searchParams;
  const tab = sp.tab && sp.tab in TABS ? sp.tab : "active";
  const db = await getDb();
  const branchId = await scopeBranch(user);
  const term = (sp.q ?? "").trim().slice(0, 40);
  const rows = await db
    .select({ o: orders, customer: customers.name, phone: customers.phone, sp: users.name })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .leftJoin(users, eq(users.id, orders.salespersonId))
    .where(and(inArray(orders.status, TABS[tab]), branchId ? eq(orders.branchId, branchId) : undefined, term ? or(ilike(orders.number, `%${term}%`), ilike(customers.name, `%${term}%`), ilike(customers.phone, `%${term}%`)) : undefined))
    .orderBy(desc(orders.createdAt))
    .limit(200);
  const today = todayIST();
  return (
    <>
      <PageHeader
        title="Sales orders"
        actions={
          can(user.role, "orders.create") && (
            <Link href="/orders/new" className="rounded-lg bg-[var(--brand)] px-3 py-2 text-sm font-medium text-white" data-testid="new-order">
              New order
            </Link>
          )
        }
      />
      <TabLinks active={tab} tabs={Object.keys(TABS).map((k) => ({ key: k, label: k[0].toUpperCase() + k.slice(1), href: `/orders?tab=${k}` }))} />
      <Section>
        <form className="mb-3">
          <input type="hidden" name="tab" value={tab} />
          <input name="q" defaultValue={term} placeholder="Search number, customer or mobile" className="h-9 w-full max-w-sm rounded-lg border px-3 text-sm" aria-label="Search orders" />
        </form>
        <DataTable head={["Order", "Date", "Customer", "Source", "Promised", "Total", "Balance", "Status"]} empty="No orders here.">
          {rows.map(({ o, customer, phone }) => (
            <tr key={o.id}>
              <td>
                <Link href={`/orders/${o.id}`} className="font-medium hover:underline">
                  {o.number}
                </Link>
              </td>
              <td className="whitespace-nowrap">{fmtDate(o.orderDate)}</td>
              <td>
                {customer}
                <span className="block text-xs text-muted-foreground">{phone}</span>
              </td>
              <td className="text-xs">{SOURCE_LABEL[o.source]}</td>
              <td className={o.promisedDate && o.promisedDate < today && !["delivered", "closed", "cancelled"].includes(o.status) ? "font-medium text-red-600" : ""}>{fmtDate(o.promisedDate)}</td>
              <td className="tabular text-right">{formatINR(o.total)}</td>
              <td className={`tabular text-right ${o.total - o.paid > 0 && o.status !== "cancelled" ? "text-amber-700" : "text-muted-foreground"}`}>{o.status === "cancelled" ? "—" : formatINR(o.total - o.paid)}</td>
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
