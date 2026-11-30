import Link from "next/link";
import { desc, ilike, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { customers, LEAD_SOURCES } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { ActionForm, Field, SelectField, SubmitButton } from "@/components/form";
import { DataTable, PageHeader, Section, SOURCE_LABEL } from "@/components/kit";
import { saveCustomerAction } from "@/actions/sales";

export const metadata = { title: "Customers" };

export default async function Customers({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requirePage("customers.view");
  const sp = await searchParams;
  const db = await getDb();
  const term = (sp.q ?? "").trim().slice(0, 40);
  const rows = await db
    .select({
      c: customers,
      orders: sql<number>`(SELECT count(*)::int FROM orders o WHERE o.customer_id = ${customers.id} AND o.status <> 'cancelled')`,
      spent: sql<number>`(SELECT coalesce(sum(total),0)::bigint FROM orders o WHERE o.customer_id = ${customers.id} AND o.status <> 'cancelled')`,
      due: sql<number>`(SELECT coalesce(sum(total - paid),0)::bigint FROM orders o WHERE o.customer_id = ${customers.id} AND o.status <> 'cancelled')`,
    })
    .from(customers)
    .where(term ? or(ilike(customers.name, `%${term}%`), ilike(customers.phone, `%${term.replace(/\D/g, "") || term}%`), ilike(customers.code, `%${term}%`), ilike(customers.city, `%${term}%`)) : undefined)
    .orderBy(desc(customers.createdAt))
    .limit(150);
  return (
    <>
      <PageHeader title="Customers" description="Purchase history, balances, warranties and service in one place." />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Section>
          <form className="mb-3">
            <input name="q" defaultValue={term} placeholder="Name, mobile, code or city" className="h-9 w-full max-w-sm rounded-lg border px-3 text-sm" aria-label="Search customers" />
          </form>
          <DataTable head={["Customer", "Mobile", "City", "Orders", "Spent", "Due"]}>
            {rows.map(({ c, orders, spent, due }) => (
              <tr key={c.id}>
                <td>
                  <Link href={`/customers/${c.id}`} className="font-medium hover:underline">
                    {c.name}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {c.code} · {SOURCE_LABEL[c.source]}
                    {c.gstin && " · B2B"}
                  </span>
                </td>
                <td>{c.phone}</td>
                <td>{c.city}</td>
                <td className="tabular text-right">{Number(orders)}</td>
                <td className="tabular text-right">{formatINR(Number(spent))}</td>
                <td className={`tabular text-right ${Number(due) > 0 ? "text-amber-700" : "text-muted-foreground"}`}>{formatINR(Number(due))}</td>
              </tr>
            ))}
          </DataTable>
        </Section>
        {can(user.role, "customers.edit") && (
          <Section title="Add customer">
            <ActionForm action={saveCustomerAction} className="grid gap-3" resetOnSuccess>
              <Field label="Name" name="name" required />
              <Field label="Mobile" name="phone" inputMode="tel" required />
              <Field label="Email" name="email" type="email" />
              <Field label="Address" name="address" />
              <Field label="City" name="city" defaultValue="Kanpur" />
              <Field label="PIN code" name="pincode" inputMode="numeric" />
              <Field label="GSTIN (business buyers)" name="gstin" />
              <SelectField label="Came from" name="source" options={LEAD_SOURCES.map((s) => ({ value: s, label: SOURCE_LABEL[s] }))} />
              <Field label="Wedding / move-in date" name="occasionDate" type="date" />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="marketingOk" /> OK to send offers on WhatsApp
              </label>
              <SubmitButton>Save customer</SubmitButton>
            </ActionForm>
          </Section>
        )}
      </div>
    </>
  );
}
