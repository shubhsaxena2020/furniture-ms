import Link from "next/link";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { MessageCircle } from "lucide-react";
import { getDb } from "@/db";
import { customers, invoices } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { scopeBranch } from "@/lib/branch";
import { formatINR } from "@/lib/money";
import { fillTemplate, waLink } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { shareToken } from "@/lib/sign";
import { addDays, fmtDate, todayIST } from "@/lib/time";
import { baseUrl } from "@/lib/url";
import { DataTable, PageHeader, Section, StatusBadge } from "@/components/kit";

export const metadata = { title: "GST invoices" };

export default async function Invoices({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const user = await requirePage("invoices.issue");
  const sp = await searchParams;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "") ? sp.to! : todayIST();
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "") ? sp.from! : addDays(to, -29);
  const db = await getDb();
  const branchId = await scopeBranch(user);
  const [rows, { templates, brand }, base] = await Promise.all([
    db
      .select({ i: invoices, phone: customers.phone })
      .from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .where(and(gte(invoices.invoiceDate, from), lte(invoices.invoiceDate, to), branchId ? eq(invoices.branchId, branchId) : undefined))
      .orderBy(desc(invoices.invoiceDate), desc(invoices.number)),
    getSettings(db, ["templates", "brand"]),
    baseUrl(),
  ]);
  const issued = rows.filter((r) => r.i.status === "issued");
  const t = (k: "taxable" | "cgst" | "sgst" | "igst" | "total") => issued.reduce((s, r) => s + r.i[k], 0);
  return (
    <>
      <PageHeader
        title="GST invoices"
        description={`${issued.length} issued · taxable ${formatINR(t("taxable"))} · CGST ${formatINR(t("cgst"))} · SGST ${formatINR(t("sgst"))} · IGST ${formatINR(t("igst"))}`}
        actions={
          <a href={`/api/reports/csv?report=sales_register&from=${from}&to=${to}`} className="rounded-lg border bg-white px-3 py-2 text-sm font-medium" data-testid="register-csv">
            Sales register CSV (for GSTR-1)
          </a>
        }
      />
      <Section>
        <form className="mb-3 flex flex-wrap items-end gap-2 text-sm">
          <label className="grid gap-1">
            From <input type="date" name="from" defaultValue={from} className="h-9 rounded-lg border px-2" />
          </label>
          <label className="grid gap-1">
            To <input type="date" name="to" defaultValue={to} className="h-9 rounded-lg border px-2" />
          </label>
          <button className="h-9 rounded-lg border bg-white px-3">Show</button>
        </form>
        <DataTable head={["Invoice", "Date", "Buyer", "Taxable", "GST", "Total", "E-way bill", "Status", ""]}>
          {rows.map(({ i, phone }) => (
            <tr key={i.id}>
              <td>
                <Link href={`/print/invoice/${i.id}`} target="_blank" className="font-medium hover:underline">
                  {i.number}
                </Link>
              </td>
              <td className="whitespace-nowrap">{fmtDate(i.invoiceDate)}</td>
              <td>
                {i.buyerName}
                {i.buyerGstin && <span className="block text-xs text-muted-foreground">{i.buyerGstin}</span>}
              </td>
              <td className="tabular text-right">{formatINR(i.taxable)}</td>
              <td className="tabular text-right">{formatINR(i.cgst + i.sgst + i.igst)}</td>
              <td className="tabular text-right">{formatINR(i.total)}</td>
              <td className="text-xs">{i.ewayRequired ? i.ewayNo || <span className="font-medium text-red-600">needed</span> : "—"}</td>
              <td>
                <StatusBadge status={i.status} />
              </td>
              <td>
                {i.status === "issued" && (
                  <a
                    href={waLink(phone, fillTemplate(templates.invoiceShare, { name: i.buyerName.split(" ")[0], brand: brand.name, number: i.number, amount: formatINR(i.total), link: `${base}/s/i/${shareToken("i", i.id)}` }))}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Share ${i.number} on WhatsApp`}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-300 px-2 py-1 text-xs text-emerald-800"
                  >
                    <MessageCircle className="size-3.5" /> Share
                  </a>
                )}
              </td>
            </tr>
          ))}
        </DataTable>
      </Section>
    </>
  );
}
