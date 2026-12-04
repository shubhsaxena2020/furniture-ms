import Link from "next/link";
import { and, desc, eq, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { customers, exchanges, orders } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { getSetting } from "@/lib/settings";
import { fmtDate, todayIST } from "@/lib/time";
import { ActionForm, Field, InlineAction, SelectField, SubmitButton } from "@/components/form";
import { DataTable, PageHeader, Section, StatCard, StatusBadge } from "@/components/kit";
import { ExchangeForm } from "@/components/ticket-form";
import { approveExchangeAction, disposeExchangeAction } from "@/actions/admin";
import { exchangeCreditAction } from "@/actions/money";
import { scheduleDeliveryAction } from "@/actions/ops";

export const metadata = { title: "Old furniture exchange" };

export default async function Exchange({ searchParams }: { searchParams: Promise<{ phone?: string; customer?: string; order?: string }> }) {
  const user = await requirePage("exchange.propose");
  const sp = await searchParams;
  const db = await getDb();
  const [rows, ds] = await Promise.all([
    db.select({ x: exchanges, name: customers.name, phone: customers.phone, order: orders.number }).from(exchanges).innerJoin(customers, eq(customers.id, exchanges.customerId)).leftJoin(orders, eq(orders.id, exchanges.orderId)).orderBy(desc(exchanges.createdAt)).limit(150),
    getSetting(db, "delivery"),
  ]);
  const phone = normalizePhone(sp.phone);
  const [cust] = sp.customer && /^[0-9a-f-]{36}$/.test(sp.customer) ? await db.select().from(customers).where(eq(customers.id, sp.customer)) : phone ? await db.select().from(customers).where(eq(customers.phone, phone)) : [];
  const custOrders = cust ? await db.select({ id: orders.id, number: orders.number, total: orders.total }).from(orders).where(and(eq(orders.customerId, cust.id), ne(orders.status, "cancelled"))).orderBy(desc(orders.createdAt)) : [];
  const credited = rows.filter((r) => r.x.paymentId).reduce((s, r) => s + r.x.approvedValue, 0);
  const recovered = rows.reduce((s, r) => s + r.x.disposalValue, 0);
  return (
    <>
      <PageHeader title="Old furniture exchange" description="Old piece valued → owner approves → credit on the new order → picked up on the delivery trip → refurbished and resold, scrapped or donated." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Exchanges" value={rows.length} />
        <StatCard label="Credit given" value={formatINR(credited)} />
        <StatCard label="Recovered on disposal" value={formatINR(recovered)} />
        <StatCard label="Net cost of exchanges" value={formatINR(credited - recovered)} tone="warn" />
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Section>
          <DataTable head={["Exchange", "Customer", "Old item", "Condition", "Offered / approved", "Order", "Status", ""]}>
            {rows.map(({ x, name, phone: ph, order }) => (
              <tr key={x.id}>
                <td className="font-medium">
                  {x.number}
                  <span className="block text-xs text-muted-foreground">{fmtDate(x.createdAt.toISOString().slice(0, 10))}</span>
                </td>
                <td>
                  {name}
                  <span className="block text-xs text-muted-foreground">{ph}</span>
                </td>
                <td className="max-w-[180px] text-xs">
                  {x.item} ({x.ageYears} y)
                </td>
                <td className="text-xs">{x.condition}</td>
                <td className="tabular text-right text-xs">
                  {formatINR(x.offered)}
                  {x.approvedValue ? <span className="block font-medium">{formatINR(x.approvedValue)}</span> : null}
                </td>
                <td className="text-xs">{x.orderId ? <Link href={`/orders/${x.orderId}`} className="underline">{order}</Link> : "—"}</td>
                <td>
                  <StatusBadge status={x.status} />
                  {x.paymentId && <span className="block text-[11px] text-emerald-700">credited</span>}
                </td>
                <td className="min-w-[160px]">
                  {x.status === "proposed" && can(user.role, "exchange.approve") && (
                    <ActionForm action={approveExchangeAction} className="flex items-end gap-1">
                      <input type="hidden" name="id" value={x.id} />
                      <Field label="Approve ₹" name="approved" defaultValue={String(x.offered / 100)} className="w-24" />
                      <SubmitButton size="sm">OK</SubmitButton>
                    </ActionForm>
                  )}
                  {x.status === "approved" && x.orderId && !x.paymentId && can(user.role, "payments.receive") && <InlineAction action={exchangeCreditAction} fields={{ id: x.id }} label="Apply credit" />}
                  {x.status === "approved" && !x.pickupDeliveryId && can(user.role, "deliveries.plan") && (
                    <details className="mt-1">
                      <summary className="min-h-6 cursor-pointer text-xs underline">Schedule pickup</summary>
                      <ActionForm action={scheduleDeliveryAction} className="mt-1 grid gap-1">
                        <input type="hidden" name="kind" value="pickup" />
                        <input type="hidden" name="exchangeId" value={x.id} />
                        <input type="hidden" name="contactPhone" value={ph} />
                        <Field label="Date" name="scheduledDate" type="date" min={todayIST()} required />
                        <SelectField label="Slot" name="slot" options={ds.slots.map((s) => ({ value: s, label: s }))} />
                        <SubmitButton size="sm">Schedule</SubmitButton>
                      </ActionForm>
                    </details>
                  )}
                  {["picked_up", "refurbishing"].includes(x.status) && can(user.role, "exchange.dispose") && (
                    <ActionForm action={disposeExchangeAction} className="mt-1 grid gap-1">
                      <input type="hidden" name="id" value={x.id} />
                      <SelectField label="Outcome" name="status" options={[{ value: "refurbishing", label: "Refurbishing" }, { value: "resold", label: "Resold" }, { value: "scrapped", label: "Scrapped" }, { value: "donated", label: "Donated" }]} />
                      <Field label="Recovered ₹" name="value" />
                      <SubmitButton size="sm">Save</SubmitButton>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </DataTable>
        </Section>
        <Section title="Propose an exchange">
          <form className="mb-3 flex gap-2">
            <input name="phone" defaultValue={sp.phone ?? cust?.phone ?? ""} placeholder="Customer mobile" className="h-9 flex-1 rounded-lg border px-3 text-sm" aria-label="Customer mobile" inputMode="tel" />
            <button className="h-9 rounded-lg border bg-white px-3 text-sm">Find</button>
          </form>
          {sp.phone && !cust && <p className="text-sm text-red-600">No customer with this number.</p>}
          {cust && (
            <>
              <p className="mb-2 text-sm">
                <b>{cust.name}</b> · {cust.phone}
              </p>
              <ExchangeForm customerId={cust.id} orders={custOrders.map((o) => ({ id: o.id, label: `${o.number} (${formatINR(o.total)})` }))} />
              {sp.order && <p className="mt-2 text-xs text-muted-foreground">Choose order {custOrders.find((o) => o.id === sp.order)?.number} above.</p>}
            </>
          )}
        </Section>
      </div>
    </>
  );
}
