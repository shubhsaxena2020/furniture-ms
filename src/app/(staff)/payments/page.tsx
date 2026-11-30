import Link from "next/link";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { customers, financeCases, orders, payments } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { scopeBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { fmtDate, fmtDateTime } from "@/lib/time";
import { InlineAction } from "@/components/form";
import { DataTable, MODE_LABEL, PageHeader, Section, StatCard, StatusBadge, TabLinks } from "@/components/kit";
import { financeStatusAction } from "@/actions/money";

export const metadata = { title: "Payments" };

export default async function Payments({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requirePage("payments.receive");
  const tab = (await searchParams).tab ?? "receipts";
  const db = await getDb();
  const branchId = await scopeBranch(user);
  const bp = branchId ? eq(payments.branchId, branchId) : undefined;
  const bo = branchId ? eq(orders.branchId, branchId) : undefined;
  const [[sum], finOpen] = await Promise.all([
    db
      .select({
        today: sql<number>`coalesce(sum(${payments.amount}) FILTER (WHERE ${payments.kind} <> 'refund' AND (${payments.at} AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date),0)::bigint`,
        month: sql<number>`coalesce(sum(${payments.amount}) FILTER (WHERE ${payments.kind} <> 'refund' AND date_trunc('month', ${payments.at} AT TIME ZONE 'Asia/Kolkata') = date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')),0)::bigint`,
      })
      .from(payments)
      .where(bp),
    db.select({ n: sql<number>`count(*)::int`, v: sql<number>`coalesce(sum(${financeCases.financed}),0)::bigint` }).from(financeCases).where(inArray(financeCases.status, ["applied", "approved"])),
  ]);
  const [due] = await db.select({ n: sql<number>`count(*)::int`, v: sql<number>`coalesce(sum(${orders.total} - ${orders.paid}),0)::bigint` }).from(orders).where(and(sql`${orders.total} > ${orders.paid}`, sql`${orders.status} <> 'cancelled'`, bo));
  return (
    <>
      <PageHeader title="Payments & EMI" description="Advances, balances, refunds, finance-partner receivables and customer dues." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Received today" value={formatINR(Number(sum.today))} />
        <StatCard label="Received this month" value={formatINR(Number(sum.month))} />
        <StatCard label="Customer balances due" value={formatINR(Number(due.v))} sub={`${due.n} orders`} tone="warn" href="/payments?tab=due" />
        <StatCard label="EMI to be disbursed" value={formatINR(Number(finOpen[0]?.v ?? 0))} sub={`${finOpen[0]?.n ?? 0} cases`} href="/payments?tab=finance" />
      </div>
      <TabLinks
        active={tab}
        tabs={[
          { key: "receipts", label: "Receipts", href: "/payments" },
          { key: "due", label: "Balances due", href: "/payments?tab=due" },
          { key: "finance", label: "Finance (EMI)", href: "/payments?tab=finance" },
        ]}
      />
      {tab === "receipts" && <Receipts branchId={branchId} />}
      {tab === "due" && <Dues branchId={branchId} />}
      {tab === "finance" && <Finance canReconcile={can(user.role, "finance.reconcile")} />}
    </>
  );
}

async function Receipts({ branchId }: { branchId: string | null }) {
  const db = await getDb();
  const rows = await db
    .select({ p: payments, order: orders.number, customer: customers.name })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .innerJoin(customers, eq(customers.id, payments.customerId))
    .where(branchId ? eq(payments.branchId, branchId) : undefined)
    .orderBy(desc(payments.at))
    .limit(150);
  return (
    <Section>
      <DataTable head={["Receipt", "When", "Order", "Customer", "Type", "Mode", "Amount"]}>
        {rows.map(({ p, order, customer }) => (
          <tr key={p.id}>
            <td>
              <Link href={`/print/receipt/${p.id}`} target="_blank" className="font-medium hover:underline">
                {p.number}
              </Link>
            </td>
            <td className="text-xs whitespace-nowrap">{fmtDateTime(p.at)}</td>
            <td>
              <Link href={`/orders/${p.orderId}`} className="hover:underline">
                {order}
              </Link>
            </td>
            <td>{customer}</td>
            <td className="capitalize">{p.kind}</td>
            <td>
              {MODE_LABEL[p.mode]}
              {p.reference && <span className="block text-xs text-muted-foreground">{p.reference}</span>}
            </td>
            <td className={`tabular text-right ${p.kind === "refund" ? "text-red-700" : ""}`}>
              {p.kind === "refund" ? "−" : ""}
              {formatINR(p.amount)}
            </td>
          </tr>
        ))}
      </DataTable>
    </Section>
  );
}

async function Dues({ branchId }: { branchId: string | null }) {
  const db = await getDb();
  const rows = await db
    .select({ o: orders, customer: customers.name, phone: customers.phone })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(and(sql`${orders.total} > ${orders.paid}`, sql`${orders.status} <> 'cancelled'`, branchId ? eq(orders.branchId, branchId) : undefined))
    .orderBy(desc(sql`${orders.total} - ${orders.paid}`));
  return (
    <Section description="Orders delivered with a balance are credit sales; follow up with the WhatsApp reminder on the order.">
      <DataTable head={["Order", "Customer", "Order date", "Status", "Total", "Paid", "Due"]}>
        {rows.map(({ o, customer, phone }) => (
          <tr key={o.id}>
            <td>
              <Link href={`/orders/${o.id}`} className="font-medium hover:underline">
                {o.number}
              </Link>
            </td>
            <td>
              {customer}
              <span className="block text-xs text-muted-foreground">{phone}</span>
            </td>
            <td>{fmtDate(o.orderDate)}</td>
            <td>
              <StatusBadge status={o.status} />
            </td>
            <td className="tabular text-right">{formatINR(o.total)}</td>
            <td className="tabular text-right">{formatINR(o.paid)}</td>
            <td className="tabular text-right font-medium text-amber-700">{formatINR(o.total - o.paid)}</td>
          </tr>
        ))}
      </DataTable>
    </Section>
  );
}

async function Finance({ canReconcile }: { canReconcile: boolean }) {
  const db = await getDb();
  const rows = await db.select({ f: financeCases, order: orders.number, customer: customers.name }).from(financeCases).innerJoin(orders, eq(orders.id, financeCases.orderId)).innerJoin(customers, eq(customers.id, orders.customerId)).orderBy(desc(financeCases.createdAt)).limit(150);
  return (
    <Section description="The customer's order is credited with the financed amount at disbursal; the partner's subvention is the shop's cost (shown in margin reports).">
      <DataTable head={["Order", "Customer", "Partner", "Financed", "Subvention", "Expected", "Net received", "Status", ""]}>
        {rows.map(({ f, order, customer }) => (
          <tr key={f.id}>
            <td>
              <Link href={`/orders/${f.orderId}`} className="font-medium hover:underline">
                {order}
              </Link>
            </td>
            <td>{customer}</td>
            <td className="text-xs">
              {f.partner}
              <span className="block text-muted-foreground">{f.loanRef}</span>
            </td>
            <td className="tabular text-right">{formatINR(f.financed)}</td>
            <td className="tabular text-right">{formatINR(Math.round((f.financed * f.subventionBp) / 10000))}</td>
            <td>{fmtDate(f.expectedOn)}</td>
            <td className="tabular text-right">{f.disbursedAmount ? formatINR(f.disbursedAmount) : "—"}</td>
            <td>
              <StatusBadge status={f.status} />
            </td>
            <td>{canReconcile && ["applied", "approved"].includes(f.status) && <InlineAction action={financeStatusAction} fields={{ id: f.id, status: "disbursed" }} label="Disbursed" confirm="Record the disbursal?" />}</td>
          </tr>
        ))}
      </DataTable>
    </Section>
  );
}
