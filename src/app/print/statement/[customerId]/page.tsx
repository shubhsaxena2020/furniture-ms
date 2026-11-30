import { notFound } from "next/navigation";
import { and, asc, eq, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { customers, orders, payments } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { getSetting } from "@/lib/settings";
import { fmtDate, istDate, todayIST } from "@/lib/time";
import { AutoPrint } from "@/components/auto-print";
import { MODE_LABEL } from "@/components/kit";

export const metadata = { title: "Customer statement" };

/** Account statement: every order (debit) and payment/refund (credit) with a running balance. */
export default async function Statement({ params }: { params: Promise<{ customerId: string }> }) {
  await requirePage("customers.view");
  const { customerId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(customerId)) notFound();
  const db = await getDb();
  const [c] = await db.select().from(customers).where(eq(customers.id, customerId));
  if (!c) notFound();
  const [os, ps, brand] = await Promise.all([
    db.select().from(orders).where(and(eq(orders.customerId, c.id), ne(orders.status, "cancelled"))).orderBy(asc(orders.createdAt)),
    db.select({ p: payments, order: orders.number, status: orders.status }).from(payments).innerJoin(orders, eq(orders.id, payments.orderId)).where(eq(payments.customerId, c.id)).orderBy(asc(payments.at)),
    getSetting(db, "brand"),
  ]);
  type Row = { at: Date; date: string; text: string; debit: number; credit: number };
  const rows: Row[] = [
    ...os.map((o) => ({ at: o.createdAt, date: o.orderDate, text: `Order ${o.number}`, debit: o.total, credit: 0 })),
    // Payments on cancelled orders are netted with their refunds, so both are shown.
    ...ps.map(({ p, order }) => ({ at: p.at, date: istDate(p.at), text: `${p.kind === "refund" ? "Refund" : "Receipt"} ${p.number} · ${MODE_LABEL[p.mode]} · ${order}`, debit: p.kind === "refund" ? p.amount : 0, credit: p.kind === "refund" ? 0 : p.amount })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  const lines = rows.reduce<(Row & { bal: number })[]>((acc, r) => [...acc, { ...r, bal: (acc[acc.length - 1]?.bal ?? 0) + r.debit - r.credit }], []);
  const bal = lines[lines.length - 1]?.bal ?? 0;
  return (
    <div className="min-h-screen bg-white py-6">
      <AutoPrint />
      <article className="doc mx-auto max-w-[800px] p-8 text-[13px]">
        <header className="flex justify-between border-b-2 border-stone-900 pb-2">
          <div>
            <p className="text-lg font-bold">{brand.name}</p>
            <p className="text-xs">{brand.legalName}</p>
          </div>
          <div className="text-right">
            <p className="font-semibold uppercase">Statement of account</p>
            <p className="text-xs">as of {fmtDate(todayIST())}</p>
          </div>
        </header>
        <p className="mt-3">
          <b>{c.name}</b> ({c.code}) · {c.phone} · {[c.address, c.city].filter(Boolean).join(", ")}
        </p>
        <table className="mt-4 w-full text-[12px]" data-testid="statement">
          <thead>
            <tr className="border-y text-left">
              <th className="py-1">Date</th>
              <th className="py-1">Particulars</th>
              <th className="py-1 text-right">Debit</th>
              <th className="py-1 text-right">Credit</th>
              <th className="py-1 text-right">Balance</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className="border-b border-stone-200">
                <td className="py-1">{fmtDate(l.date)}</td>
                <td className="py-1">{l.text}</td>
                <td className="py-1 text-right">{l.debit ? formatINR(l.debit) : ""}</td>
                <td className="py-1 text-right">{l.credit ? formatINR(l.credit) : ""}</td>
                <td className="py-1 text-right">{formatINR(l.bal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-right text-base font-bold">Balance due: {formatINR(Math.max(0, bal))}</p>
        {bal < 0 && <p className="text-right text-sm">Advance held: {formatINR(-bal)}</p>}
      </article>
    </div>
  );
}
