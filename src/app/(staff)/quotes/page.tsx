import Link from "next/link";
import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { customers, quotes, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { scopeBranch } from "@/lib/branch";
import { formatINR } from "@/lib/money";
import { fmtDate, todayIST } from "@/lib/time";
import { DataTable, PageHeader, Section, StatusBadge, TabLinks } from "@/components/kit";
import { expireQuotes } from "@/server/sales";

export const metadata = { title: "Quotations" };

const TABS = { open: ["draft", "sent", "accepted"], converted: ["converted"], lost: ["rejected", "expired"], all: ["draft", "sent", "accepted", "converted", "rejected", "expired", "superseded"] } as const;

export default async function Quotes({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string }> }) {
  const user = await requirePage("quotes.manage");
  const sp = await searchParams;
  const tab = (sp.tab && sp.tab in TABS ? sp.tab : "open") as keyof typeof TABS;
  const db = await getDb();
  await expireQuotes(db);
  const branchId = await scopeBranch(user);
  const term = (sp.q ?? "").trim().slice(0, 40);
  const rows = await db
    .select({ q: quotes, customer: customers.name, phone: customers.phone, sp: users.name })
    .from(quotes)
    .innerJoin(customers, eq(customers.id, quotes.customerId))
    .leftJoin(users, eq(users.id, quotes.salespersonId))
    .where(and(inArray(quotes.status, [...TABS[tab]]), branchId ? eq(quotes.branchId, branchId) : undefined, user.role === "sales" ? eq(quotes.salespersonId, user.id) : undefined, term ? or(ilike(quotes.number, `%${term}%`), ilike(customers.name, `%${term}%`), ilike(customers.phone, `%${term}%`)) : undefined))
    .orderBy(desc(quotes.createdAt))
    .limit(200);
  const [counts] = await db
    .select({ open: sql<number>`count(*) FILTER (WHERE ${quotes.status} IN ('draft','sent','accepted'))::int`, value: sql<number>`coalesce(sum(${quotes.total}) FILTER (WHERE ${quotes.status} IN ('draft','sent','accepted')),0)::bigint` })
    .from(quotes)
    .where(branchId ? eq(quotes.branchId, branchId) : undefined);
  const today = todayIST();
  return (
    <>
      <PageHeader
        title="Quotations"
        description={`${counts.open} open worth ${formatINR(Number(counts.value))}${user.role === "sales" ? " (yours only)" : ""}`}
        actions={
          <Link href="/quotes/new" className="rounded-lg bg-[var(--brand)] px-3 py-2 text-sm font-medium text-white" data-testid="new-quote">
            New quotation
          </Link>
        }
      />
      <TabLinks active={tab} tabs={Object.keys(TABS).map((k) => ({ key: k, label: k[0].toUpperCase() + k.slice(1), href: `/quotes?tab=${k}` }))} />
      <Section>
        <form className="mb-3 flex gap-2">
          <input type="hidden" name="tab" value={tab} />
          <input name="q" defaultValue={term} placeholder="Search number, customer or mobile" className="h-9 w-full max-w-sm rounded-lg border px-3 text-sm" aria-label="Search quotations" />
        </form>
        <DataTable head={["Number", "Date", "Customer", "Salesperson", "Valid until", "Total", "Status"]} empty="No quotations here.">
          {rows.map(({ q, customer, phone, sp: spName }) => (
            <tr key={q.id}>
              <td>
                <Link href={`/quotes/${q.id}`} className="font-medium hover:underline">
                  {q.number}
                </Link>
              </td>
              <td className="whitespace-nowrap">{fmtDate(q.createdAt.toISOString().slice(0, 10))}</td>
              <td>
                {customer}
                <span className="block text-xs text-muted-foreground">{phone}</span>
              </td>
              <td className="text-xs">{spName}</td>
              <td className={q.validUntil < today && ["draft", "sent"].includes(q.status) ? "text-red-600" : ""}>{fmtDate(q.validUntil)}</td>
              <td className="tabular text-right">{formatINR(q.total)}</td>
              <td>
                <StatusBadge status={q.status} />
              </td>
            </tr>
          ))}
        </DataTable>
      </Section>
    </>
  );
}
