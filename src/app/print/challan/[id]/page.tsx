import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { branches, customers, deliveries, deliveryLines, invoices, orderLines, orders, vehicles } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { fmtDate } from "@/lib/time";
import { AutoPrint } from "@/components/auto-print";

export const metadata = { title: "Delivery challan" };

export default async function PrintChallan({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("deliveries.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [d] = await db.select().from(deliveries).where(eq(deliveries.id, id));
  if (!d) notFound();
  const [[b], { brand }, lines, [v], [o]] = await Promise.all([
    db.select().from(branches).where(eq(branches.id, d.branchId)),
    getSettings(db, ["brand"]),
    db.select({ desc: orderLines.description, qty: deliveryLines.qty, hsn: orderLines.hsn }).from(deliveryLines).innerJoin(orderLines, eq(orderLines.id, deliveryLines.orderLineId)).where(eq(deliveryLines.deliveryId, d.id)),
    d.vehicleId ? db.select().from(vehicles).where(eq(vehicles.id, d.vehicleId)) : Promise.resolve([]),
    d.orderId ? db.select({ number: orders.number, name: customers.name, phone: customers.phone, total: orders.total, paid: orders.paid }).from(orders).innerJoin(customers, eq(customers.id, orders.customerId)).where(eq(orders.id, d.orderId)) : Promise.resolve([]),
  ]);
  const [inv] = d.orderId ? await db.select({ number: invoices.number, ewayNo: invoices.ewayNo }).from(invoices).where(eq(invoices.orderId, d.orderId)) : [];
  return (
    <div className="min-h-screen bg-white py-6">
      <AutoPrint />
      <article className="doc mx-auto max-w-[800px] p-8 text-[13px]">
        <header className="flex justify-between border-b-2 border-stone-900 pb-2">
          <div>
            <p className="text-lg font-bold">{brand.name}</p>
            <p className="text-xs">
              {b.name} · GSTIN {b.gstin}
            </p>
          </div>
          <div className="text-right">
            <p className="font-semibold uppercase">Delivery challan</p>
            <p className="text-lg font-bold">{d.number}</p>
            <p className="text-xs">
              {fmtDate(d.scheduledDate)} · {d.slot}
            </p>
          </div>
        </header>
        <p className="mt-3">
          To: <b>{d.contactName || o?.name}</b> ({d.contactPhone || o?.phone}) · {d.address} {d.pincode}
        </p>
        <p className="text-xs">
          Order {o?.number ?? "—"} · Invoice {inv?.number ?? "—"} {inv?.ewayNo && `· E-way bill ${inv.ewayNo}`} · Vehicle {v ? `${v.name} ${v.regNo}` : "—"}
        </p>
        <table className="mt-4 w-full text-[12px]">
          <thead>
            <tr className="border-y text-left">
              <th className="py-1">Item</th>
              <th className="py-1">HSN</th>
              <th className="py-1 text-right">Qty</th>
              <th className="py-1 text-right">Condition OK</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className="border-b border-stone-200">
                <td className="py-1.5">{l.desc}</td>
                <td>{l.hsn}</td>
                <td className="text-right">{l.qty}</td>
                <td className="text-right">☐</td>
              </tr>
            ))}
          </tbody>
        </table>
        {d.collectAmount > 0 && <p className="mt-3 font-semibold">Collect on delivery: {formatINR(d.collectAmount)}</p>}
        {d.notes && <p className="mt-1 text-xs">Note: {d.notes}</p>}
        <div className="mt-12 flex justify-between text-xs">
          <p>Received in good condition (name & signature)</p>
          <p>Delivered by</p>
        </div>
      </article>
    </div>
  );
}
