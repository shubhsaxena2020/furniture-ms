import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, desc, eq, or } from "drizzle-orm";
import { MessageCircle, Printer } from "lucide-react";
import { getDb } from "@/db";
import { customers, orders, quoteLines, quotes, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { inScope } from "@/lib/branch";
import { formatINR } from "@/lib/money";
import { fillTemplate, waLink } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { shareToken } from "@/lib/sign";
import { fmtDate, fmtDateTime, todayIST } from "@/lib/time";
import { baseUrl } from "@/lib/url";
import { ActionForm, Field, InlineAction, SubmitButton } from "@/components/form";
import { KV, PageHeader, Section, StatusBadge } from "@/components/kit";
import { DocLines, Totals } from "@/components/doc-lines";
import { convertQuoteAction, quoteStatusAction } from "@/actions/sales";

export const metadata = { title: "Quotation" };

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("quotes.manage");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [q] = await db.select().from(quotes).where(eq(quotes.id, id));
  if (!q || !inScope(user, q.branchId)) notFound();
  const [[c], lines, [sp], { brand, templates }, revisions] = await Promise.all([
    db.select().from(customers).where(eq(customers.id, q.customerId)),
    db.select().from(quoteLines).where(eq(quoteLines.quoteId, q.id)).orderBy(asc(quoteLines.sort)),
    q.salespersonId ? db.select({ name: users.name }).from(users).where(eq(users.id, q.salespersonId)) : Promise.resolve([]),
    getSettings(db, ["brand", "templates"]),
    db.select({ id: quotes.id, number: quotes.number, status: quotes.status, total: quotes.total, createdAt: quotes.createdAt }).from(quotes).where(or(eq(quotes.id, q.rootId ?? q.id), eq(quotes.rootId, q.rootId ?? q.id))).orderBy(desc(quotes.revision)),
  ]);
  const [order] = q.orderId ? await db.select({ id: orders.id, number: orders.number }).from(orders).where(eq(orders.id, q.orderId)) : [];
  const link = `${await baseUrl()}/s/q/${shareToken("q", q.id)}`;
  const wa = waLink(c.phone, fillTemplate(templates.quoteShare, { name: c.name.split(" ")[0], brand: brand.name, number: q.number, amount: formatINR(q.total), valid: fmtDate(q.validUntil), link }));
  const open = ["draft", "sent", "accepted"].includes(q.status) && q.validUntil >= todayIST();
  return (
    <>
      <PageHeader
        title={`Quotation ${q.number}`}
        back={{ href: "/quotes", label: "Quotations" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={q.status} /> {fmtDateTime(q.createdAt)} · valid until {fmtDate(q.validUntil)}
          </span>
        }
        actions={
          <>
            <Link href={`/print/quote/${q.id}`} target="_blank" className="flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2 text-sm font-medium" data-testid="print-quote">
              <Printer className="size-4" /> Print / PDF
            </Link>
            <a href={wa} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800" data-testid="wa-quote">
              <MessageCircle className="size-4" /> WhatsApp
            </a>
            {q.status !== "converted" && q.status !== "superseded" && (
              <Link href={`/quotes/new?revise=${q.id}`} className="rounded-lg border bg-white px-3 py-2 text-sm font-medium">
                Revise
              </Link>
            )}
          </>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Section title="Customer">
            <KV
              items={[
                ["Name", <Link key="c" href={`/customers/${c.id}`} className="underline">{c.name}</Link>],
                ["Mobile", c.phone],
                ["Address", [c.address, c.city, c.pincode].filter(Boolean).join(", ")],
                ["GSTIN", c.gstin || "—"],
                ["Salesperson", sp?.name ?? "—"],
                ["Prices", q.priceMode === "inclusive" ? "Include GST" : "GST extra"],
              ]}
            />
          </Section>
          <Section title="Items">
            <DocLines lines={lines.map((l) => ({ ...l, taxRateBp: l.taxRateBp }))} />
            <div className="mt-3">
              <Totals rows={[["Items value", q.subtotal], ["Discount", -q.discount], ["Taxable value", q.taxable], [c.stateCode === "09" ? "GST (CGST + SGST)" : "IGST", q.taxTotal], ["Total", q.total, true]]} />
            </div>
          </Section>
          {(q.terms || q.notes) && (
            <Section title="Terms and notes">
              {q.notes && <p className="mb-2 text-sm">{q.notes}</p>}
              <p className="text-sm whitespace-pre-line text-muted-foreground">{q.terms}</p>
            </Section>
          )}
        </div>
        <aside className="space-y-4">
          {order && (
            <Section title="Converted">
              <Link href={`/orders/${order.id}`} className="font-medium underline">
                Order {order.number}
              </Link>
            </Section>
          )}
          {open && (
            <Section title="Next step">
              <div className="flex flex-wrap gap-2">
                {q.status === "draft" && <InlineAction action={quoteStatusAction} fields={{ id: q.id, status: "sent" }} label="Mark sent" />}
                {q.status !== "accepted" && <InlineAction action={quoteStatusAction} fields={{ id: q.id, status: "accepted" }} label="Customer accepted" />}
                <InlineAction action={quoteStatusAction} fields={{ id: q.id, status: "rejected" }} label="Rejected" variant="ghost" confirm="Mark this quotation as rejected?" />
              </div>
              <ActionForm action={convertQuoteAction} className="mt-4 grid gap-2 border-t pt-3">
                <input type="hidden" name="id" value={q.id} />
                <Field label="Promised delivery date" name="promisedDate" type="date" min={todayIST()} />
                <SubmitButton pendingText="Creating order…" data-testid="convert-quote">
                  Convert to order
                </SubmitButton>
                <p className="text-xs text-muted-foreground">Reserves stock items and opens job cards for made-to-order items.</p>
              </ActionForm>
            </Section>
          )}
          <Section title="Revisions">
            <ul className="space-y-1 text-sm">
              {revisions.map((r) => (
                <li key={r.id} className="flex justify-between gap-2">
                  <Link href={`/quotes/${r.id}`} className={r.id === q.id ? "font-semibold" : "underline"}>
                    {r.number}
                  </Link>
                  <span className="flex items-center gap-2">
                    <span className="tabular">{formatINR(r.total)}</span>
                    <StatusBadge status={r.status} />
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        </aside>
      </div>
    </>
  );
}
