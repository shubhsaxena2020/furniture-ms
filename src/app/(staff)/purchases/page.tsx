import Link from "next/link";
import { asc, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { purchases, suppliers } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { fmtDate } from "@/lib/time";
import { ActionForm, Field, SelectField, SubmitButton } from "@/components/form";
import { DataTable, PageHeader, Section, StatusBadge, TabLinks } from "@/components/kit";
import { paySupplierAction, saveSupplierAction } from "@/actions/ops";

export const metadata = { title: "Purchases" };

export default async function Purchases({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requirePage("purchases.view");
  const tab = (await searchParams).tab ?? "orders";
  return (
    <>
      <PageHeader
        title="Purchases & suppliers"
        actions={
          can(user.role, "purchases.manage") && (
            <Link href="/purchases/new" className="rounded-lg bg-[var(--brand)] px-3 py-2 text-sm font-medium text-white" data-testid="new-po">
              New purchase order
            </Link>
          )
        }
      />
      <TabLinks active={tab} tabs={[{ key: "orders", label: "Purchase orders", href: "/purchases" }, { key: "suppliers", label: "Suppliers & dues", href: "/purchases?tab=suppliers" }]} />
      {tab === "orders" ? <Orders /> : <Suppliers canManage={can(user.role, "purchases.manage")} canPay={can(user.role, "suppliers.pay")} />}
    </>
  );
}

async function Orders() {
  const db = await getDb();
  const rows = await db.select({ p: purchases, supplier: suppliers.name }).from(purchases).innerJoin(suppliers, eq(suppliers.id, purchases.supplierId)).orderBy(desc(purchases.createdAt)).limit(150);
  return (
    <Section>
      <DataTable head={["PO", "Date", "Supplier", "Expected", "Supplier invoice", "Total", "Received value", "Status"]}>
        {rows.map(({ p, supplier }) => (
          <tr key={p.id}>
            <td>
              <Link href={`/purchases/${p.id}`} className="font-medium hover:underline">
                {p.number}
              </Link>
            </td>
            <td>{fmtDate(p.orderDate)}</td>
            <td>{supplier}</td>
            <td>{fmtDate(p.expectedDate)}</td>
            <td className="text-xs">{p.supplierInvoice || "—"}</td>
            <td className="tabular text-right">{formatINR(p.total)}</td>
            <td className="tabular text-right">{formatINR(p.receivedValue)}</td>
            <td>
              <StatusBadge status={p.status} />
            </td>
          </tr>
        ))}
      </DataTable>
    </Section>
  );
}

async function Suppliers({ canManage, canPay }: { canManage: boolean; canPay: boolean }) {
  const db = await getDb();
  const rows = await db
    .select({
      s: suppliers,
      bought: sql<number>`coalesce((SELECT sum(received_value) FROM purchases p WHERE p.supplier_id = ${suppliers.id} AND p.status <> 'cancelled'),0)::bigint`,
      paid: sql<number>`coalesce((SELECT sum(amount) FROM supplier_payments sp WHERE sp.supplier_id = ${suppliers.id}),0)::bigint`,
    })
    .from(suppliers)
    .orderBy(asc(suppliers.name));
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
      <Section>
        <DataTable head={["Supplier", "Type", "Terms", "Bought", "Paid", "Due", canPay ? "Pay" : ""]}>
          {rows.map(({ s, bought, paid }) => {
            const due = Number(bought) - Number(paid);
            return (
              <tr key={s.id}>
                <td>
                  {s.name}
                  <span className="block text-xs text-muted-foreground">
                    {s.phone} {s.gstin && `· ${s.gstin}`}
                  </span>
                </td>
                <td className="text-xs">{s.kind}</td>
                <td className="text-xs">{s.termsDays} days</td>
                <td className="tabular text-right">{formatINR(Number(bought))}</td>
                <td className="tabular text-right">{formatINR(Number(paid))}</td>
                <td className={`tabular text-right ${due > 0 ? "font-medium text-amber-700" : ""}`}>{formatINR(due)}</td>
                <td>
                  {canPay && due > 0 && (
                    <details>
                      <summary className="min-h-6 cursor-pointer text-xs underline">Pay</summary>
                      <ActionForm action={paySupplierAction} className="mt-2 grid min-w-[200px] gap-1.5">
                        <input type="hidden" name="supplierId" value={s.id} />
                        <Field label="Amount ₹" name="amount" defaultValue={String(due / 100)} />
                        <SelectField label="Mode" name="mode" options={["bank", "cheque", "upi", "cash"].map((m) => ({ value: m, label: m }))} />
                        <Field label="Reference" name="reference" />
                        <SubmitButton size="sm" className="w-fit">
                          Record
                        </SubmitButton>
                      </ActionForm>
                    </details>
                  )}
                </td>
              </tr>
            );
          })}
        </DataTable>
      </Section>
      {canManage && (
        <Section title="Add supplier">
          <ActionForm action={saveSupplierAction} className="grid gap-3" resetOnSuccess>
            <Field label="Name" name="name" required />
            <Field label="Mobile" name="phone" />
            <Field label="GSTIN" name="gstin" />
            <Field label="Address" name="address" />
            <SelectField label="Supplies" name="kind" options={[{ value: "material", label: "Raw materials" }, { value: "finished", label: "Finished furniture" }, { value: "both", label: "Both" }]} />
            <Field label="Payment terms (days)" name="termsDays" type="number" defaultValue="30" />
            <SubmitButton>Save supplier</SubmitButton>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}
