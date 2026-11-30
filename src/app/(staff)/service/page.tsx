import Link from "next/link";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { customers, orderLines, orders, serviceTickets, users, type TICKET_STATUSES } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { normalizePhone } from "@/lib/phone";
import { getSetting } from "@/lib/settings";
import { fmtDate, fmtDateTime } from "@/lib/time";
import { DataTable, PageHeader, Section, StatCard, StatusBadge, TabLinks } from "@/components/kit";
import { TicketForm } from "@/components/ticket-form";

export const metadata = { title: "Service & warranty" };

type St = (typeof TICKET_STATUSES)[number];
const TABS: Record<string, St[]> = { open: ["open", "scheduled", "in_progress"], resolved: ["resolved", "closed"], rejected: ["rejected"] };

export default async function Service({ searchParams }: { searchParams: Promise<{ tab?: string; phone?: string }> }) {
  await requirePage("service.view");
  const sp = await searchParams;
  const tab = sp.tab && sp.tab in TABS ? sp.tab : "open";
  const db = await getDb();
  const [rows, lists] = await Promise.all([
    db.select({ t: serviceTickets, name: customers.name, phone: customers.phone, who: users.name }).from(serviceTickets).innerJoin(customers, eq(customers.id, serviceTickets.customerId)).leftJoin(users, eq(users.id, serviceTickets.assignedTo)).where(inArray(serviceTickets.status, TABS[tab])).orderBy(desc(serviceTickets.createdAt)).limit(150),
    getSetting(db, "lists"),
  ]);
  const phone = normalizePhone(sp.phone);
  const [cust] = phone ? await db.select().from(customers).where(eq(customers.phone, phone)) : [];
  const items = cust
    ? await db.select({ id: orderLines.id, desc: orderLines.description, number: orders.number }).from(orderLines).innerJoin(orders, eq(orders.id, orderLines.orderId)).where(and(eq(orders.customerId, cust.id), ne(orders.status, "cancelled"), ne(orderLines.kind, "service")))
    : [];
  const open = rows.filter((r) => ["open", "scheduled", "in_progress"].includes(r.t.status));
  return (
    <>
      <PageHeader title="Service & warranty" description="Complaints after delivery. Warranty is checked automatically from the delivery date and the product's warranty months." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Open tickets" value={tab === "open" ? open.length : "—"} />
        <StatCard label="In warranty (open)" value={tab === "open" ? open.filter((r) => r.t.inWarranty).length : "—"} />
        <StatCard label="High priority" value={tab === "open" ? open.filter((r) => r.t.priority === "high").length : "—"} tone="warn" />
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <TabLinks active={tab} tabs={Object.keys(TABS).map((k) => ({ key: k, label: k[0].toUpperCase() + k.slice(1), href: `/service?tab=${k}` }))} />
          <Section>
            <DataTable head={["Ticket", "Customer", "Item", "Problem", "Warranty", "Assigned", "Visit", "Status"]}>
              {rows.map(({ t, name, phone: ph, who }) => (
                <tr key={t.id}>
                  <td>
                    <Link href={`/service/${t.id}`} className="font-medium hover:underline">
                      {t.number}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{fmtDateTime(t.createdAt)}</span>
                  </td>
                  <td>
                    {name}
                    <span className="block text-xs text-muted-foreground">{ph}</span>
                  </td>
                  <td className="max-w-[200px] text-xs">{t.item}</td>
                  <td className="text-xs">{t.issueType}</td>
                  <td>{t.inWarranty ? <StatusBadge status="active" label={`till ${fmtDate(t.warrantyUntil)}`} /> : <StatusBadge status="expired" label="out of warranty" />}</td>
                  <td className="text-xs">{who ?? "—"}</td>
                  <td>{fmtDate(t.visitDate)}</td>
                  <td>
                    <StatusBadge status={t.status} />
                  </td>
                </tr>
              ))}
            </DataTable>
          </Section>
        </div>
        <Section title="New complaint">
          <form className="mb-3 flex gap-2">
            <input name="phone" defaultValue={sp.phone ?? ""} placeholder="Customer mobile" className="h-9 flex-1 rounded-lg border px-3 text-sm" aria-label="Customer mobile" inputMode="tel" />
            <button className="h-9 rounded-lg border bg-white px-3 text-sm">Find</button>
          </form>
          {sp.phone && !cust && <p className="text-sm text-red-600">No customer with this number. Add them under Customers first.</p>}
          {cust && (
            <>
              <p className="mb-2 text-sm">
                <b>{cust.name}</b> · {cust.phone}
              </p>
              <TicketForm customerId={cust.id} items={items.map((i) => ({ id: i.id, label: `${i.number}: ${i.desc}` }))} issueTypes={lists.issueTypes} />
            </>
          )}
        </Section>
      </div>
    </>
  );
}
