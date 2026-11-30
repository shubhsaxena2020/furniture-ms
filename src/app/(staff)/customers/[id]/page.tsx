import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { MessageCircle } from "lucide-react";
import { getDb } from "@/db";
import { customers, exchanges, leads, orders, quotes, serviceTickets } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { waLink } from "@/lib/phone";
import { fmtDate } from "@/lib/time";
import { ActionForm, Field, SubmitButton } from "@/components/form";
import { DataTable, KV, PageHeader, Section, SOURCE_LABEL, StatCard, StatusBadge } from "@/components/kit";
import { saveCustomerAction } from "@/actions/sales";

export const metadata = { title: "Customer" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("customers.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [c] = await db.select().from(customers).where(eq(customers.id, id));
  if (!c) notFound();
  const [os, qs, ts, ls, xs] = await Promise.all([
    db.select().from(orders).where(eq(orders.customerId, c.id)).orderBy(desc(orders.createdAt)),
    db.select().from(quotes).where(eq(quotes.customerId, c.id)).orderBy(desc(quotes.createdAt)).limit(20),
    db.select().from(serviceTickets).where(eq(serviceTickets.customerId, c.id)).orderBy(desc(serviceTickets.createdAt)),
    db.select().from(leads).where(eq(leads.customerId, c.id)).orderBy(desc(leads.createdAt)),
    db.select().from(exchanges).where(eq(exchanges.customerId, c.id)),
  ]);
  const live = os.filter((o) => o.status !== "cancelled");
  const spent = live.reduce((s, o) => s + o.total, 0);
  const due = live.reduce((s, o) => s + o.total - o.paid, 0);
  return (
    <>
      <PageHeader
        title={c.name}
        back={{ href: "/customers", label: "Customers" }}
        description={`${c.code} · ${SOURCE_LABEL[c.source]} · customer since ${fmtDate(c.createdAt.toISOString().slice(0, 10))}`}
        actions={
          <>
            <a href={waLink(c.phone, `Namaste ${c.name.split(" ")[0]} ji,`)} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
              <MessageCircle className="size-4" /> WhatsApp
            </a>
            <Link href={`/print/statement/${c.id}`} target="_blank" className="rounded-lg border bg-white px-3 py-2 text-sm font-medium" data-testid="statement-link">
              Statement
            </Link>
            {can(user.role, "quotes.manage") && (
              <Link href={`/quotes/new?customer=${c.id}`} className="rounded-lg border bg-white px-3 py-2 text-sm font-medium">
                New quotation
              </Link>
            )}
            {can(user.role, "orders.create") && (
              <Link href={`/orders/new?customer=${c.id}`} className="rounded-lg bg-[var(--brand)] px-3 py-2 text-sm font-medium text-white">
                New order
              </Link>
            )}
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Orders" value={live.length} />
        <StatCard label="Lifetime value" value={formatINR(spent)} />
        <StatCard label="Balance due" value={formatINR(due)} tone={due > 0 ? "warn" : "default"} />
        <StatCard label="Service tickets" value={ts.length} />
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Section title="Orders">
            <DataTable head={["Order", "Date", "Total", "Balance", "Status"]} empty="No orders yet.">
              {os.map((o) => (
                <tr key={o.id}>
                  <td>
                    <Link href={`/orders/${o.id}`} className="font-medium hover:underline">
                      {o.number}
                    </Link>
                  </td>
                  <td>{fmtDate(o.orderDate)}</td>
                  <td className="tabular text-right">{formatINR(o.total)}</td>
                  <td className="tabular text-right">{o.status === "cancelled" ? "—" : formatINR(o.total - o.paid)}</td>
                  <td>
                    <StatusBadge status={o.status} />
                  </td>
                </tr>
              ))}
            </DataTable>
          </Section>
          <Section title="Quotations">
            <DataTable head={["Quotation", "Date", "Total", "Status"]} empty="No quotations.">
              {qs.map((q) => (
                <tr key={q.id}>
                  <td>
                    <Link href={`/quotes/${q.id}`} className="hover:underline">
                      {q.number}
                    </Link>
                  </td>
                  <td>{fmtDate(q.createdAt.toISOString().slice(0, 10))}</td>
                  <td className="tabular text-right">{formatINR(q.total)}</td>
                  <td>
                    <StatusBadge status={q.status} />
                  </td>
                </tr>
              ))}
            </DataTable>
          </Section>
          {(ts.length > 0 || xs.length > 0 || ls.length > 0) && (
            <Section title="Service, exchange and enquiries">
              <ul className="space-y-1 text-sm">
                {ts.map((t) => (
                  <li key={t.id} className="flex justify-between gap-2">
                    <Link href={`/service/${t.id}`} className="underline">
                      {t.number}: {t.issueType}
                    </Link>
                    <StatusBadge status={t.status} />
                  </li>
                ))}
                {xs.map((x) => (
                  <li key={x.id} className="flex justify-between gap-2">
                    <span>
                      {x.number}: exchange of {x.item}
                    </span>
                    <StatusBadge status={x.status} />
                  </li>
                ))}
                {ls.map((l) => (
                  <li key={l.id} className="flex justify-between gap-2">
                    {can(user.role, "leads.manage") ? (
                      <Link href={`/leads/${l.id}`} className="underline">
                        Lead: {l.interest || SOURCE_LABEL[l.source]}
                      </Link>
                    ) : (
                      <span>Lead: {l.interest}</span>
                    )}
                    <StatusBadge status={l.stage} />
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
        <Section title="Contact details">
          {can(user.role, "customers.edit") ? (
            <ActionForm action={saveCustomerAction} className="grid gap-3">
              <input type="hidden" name="id" value={c.id} />
              <Field label="Name" name="name" defaultValue={c.name} required />
              <Field label="Mobile" name="phone" defaultValue={c.phone} required />
              <Field label="Email" name="email" defaultValue={c.email} />
              <Field label="Address" name="address" defaultValue={c.address} />
              <Field label="City" name="city" defaultValue={c.city} />
              <Field label="PIN code" name="pincode" defaultValue={c.pincode} />
              <Field label="GSTIN" name="gstin" defaultValue={c.gstin} />
              <Field label="Wedding / move-in date" name="occasionDate" type="date" defaultValue={c.occasionDate ?? ""} />
              <Field label="Notes" name="notes" defaultValue={c.notes} />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="marketingOk" defaultChecked={c.marketingOk} /> OK to send offers on WhatsApp
              </label>
              <SubmitButton>Save</SubmitButton>
            </ActionForm>
          ) : (
            <KV items={[["Mobile", c.phone], ["Address", c.address], ["City", c.city]]} />
          )}
        </Section>
      </div>
    </>
  );
}
