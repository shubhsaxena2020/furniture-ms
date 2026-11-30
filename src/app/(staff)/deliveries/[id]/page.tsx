import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { Printer } from "lucide-react";
import { getDb } from "@/db";
import { deliveries, deliveryLines, orderLines, orders, users, vehicles } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { fmtDate, fmtDateTime, todayIST } from "@/lib/time";
import { ActionForm, Field, InlineAction, SelectField, SubmitButton } from "@/components/form";
import { KV, MODE_LABEL, PageHeader, Section, StatusBadge } from "@/components/kit";
import { cancelDeliveryAction, dispatchAction, failDeliveryAction, reassignDeliveryAction } from "@/actions/ops";
import { dispatchBlockers } from "@/server/deliveries";

export const metadata = { title: "Trip" };

export default async function TripPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("deliveries.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [d] = await db.select().from(deliveries).where(eq(deliveries.id, id));
  if (!d) notFound();
  const [lines, people, vans, { delivery }, blockers, [o]] = await Promise.all([
    db.select({ desc: orderLines.description, qty: deliveryLines.qty }).from(deliveryLines).innerJoin(orderLines, eq(orderLines.id, deliveryLines.orderLineId)).where(eq(deliveryLines.deliveryId, d.id)),
    db.select({ id: users.id, name: users.name, role: users.role }).from(users).where(and(eq(users.active, true), inArray(users.role, ["delivery", "carpenter"]))),
    db.select().from(vehicles).where(eq(vehicles.active, true)),
    getSettings(db, ["delivery"]),
    d.status === "scheduled" ? dispatchBlockers(db, d.id) : Promise.resolve([]),
    d.orderId ? db.select({ id: orders.id, number: orders.number }).from(orders).where(eq(orders.id, d.orderId)) : Promise.resolve([]),
  ]);
  const plan = can(user.role, "deliveries.plan");
  const who = (x: string | null) => people.find((p) => p.id === x)?.name ?? "—";
  return (
    <>
      <PageHeader
        title={`Trip ${d.number}`}
        back={{ href: `/deliveries?date=${d.scheduledDate}`, label: "Deliveries" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={d.status} /> {d.kind.replace("_", " ")} · {fmtDate(d.scheduledDate)} {d.slot}
          </span>
        }
        actions={
          <Link href={`/print/challan/${d.id}`} target="_blank" className="flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2 text-sm font-medium">
            <Printer className="size-4" /> Delivery challan
          </Link>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Section title="Where and what">
            <KV
              items={[
                ["Order", o ? <Link key="o" href={`/orders/${o.id}`} className="underline">{o.number}</Link> : "—"],
                ["Contact", `${d.contactName} ${d.contactPhone}`],
                ["Address", `${d.address} ${d.pincode}`],
                ["Vehicle", vans.find((v) => v.id === d.vehicleId)?.name ?? "—"],
                ["Driver", who(d.driverId)],
                ["Fitter", d.crew.map(who).join(", ") || "—"],
                ["Collect on delivery", formatINR(d.collectAmount)],
                ["Notes", d.notes || "—"],
              ]}
            />
            <ul className="mt-3 list-disc pl-5 text-sm">
              {lines.map((l, i) => (
                <li key={i}>
                  {l.desc} × {l.qty}
                </li>
              ))}
            </ul>
          </Section>
          {d.status === "delivered" && (
            <Section title="Proof of delivery">
              <KV items={[["Delivered", fmtDateTime(d.deliveredAt)], ["Received by", d.receivedBy], ["Collected", d.collected ? `${formatINR(d.collected)} (${MODE_LABEL[d.collectedMode] ?? d.collectedMode})` : "—"], ["Crew note", d.podNote || "—"]]} />
              <div className="mt-3 flex flex-wrap gap-3">
                {d.podPhotoId ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/files/${d.podPhotoId}`} alt="Delivery photo" className="h-48 rounded-lg border object-cover" data-testid="pod-photo" />
                ) : (
                  <p className="text-xs text-muted-foreground">No photo (imported history).</p>
                )}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {d.podSignatureId && <img src={`/api/files/${d.podSignatureId}`} alt="Customer signature" className="h-28 rounded-lg border bg-white" />}
              </div>
            </Section>
          )}
          {d.status === "failed" && (
            <Section title="Failed">
              <p className="text-sm">{d.failureReason}</p>
            </Section>
          )}
        </div>
        <aside className="space-y-4">
          {d.status === "scheduled" && plan && (
            <Section title="Dispatch">
              {blockers.length > 0 ? (
                <ul className="mb-2 list-disc space-y-0.5 pl-5 text-sm text-amber-800" data-testid="blockers">
                  {blockers.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              ) : (
                <p className="mb-2 text-sm text-emerald-700">Ready to leave.</p>
              )}
              <ActionForm action={dispatchAction} className="grid gap-2">
                <input type="hidden" name="id" value={d.id} />
                <Field label="E-way bill no. (if the invoice needs one)" name="ewayNo" inputMode="numeric" />
                <SubmitButton className="w-fit" data-testid="dispatch">
                  Mark dispatched
                </SubmitButton>
              </ActionForm>
            </Section>
          )}
          {d.status === "scheduled" && plan && (
            <Section title="Change schedule">
              <ActionForm action={reassignDeliveryAction} className="grid gap-2">
                <input type="hidden" name="id" value={d.id} />
                <Field label="Date" name="scheduledDate" type="date" defaultValue={d.scheduledDate} min={todayIST()} />
                <SelectField label="Slot" name="slot" defaultValue={d.slot} options={delivery.slots.map((s) => ({ value: s, label: s }))} />
                <SelectField label="Vehicle" name="vehicleId" defaultValue={d.vehicleId ?? ""} options={[{ value: "", label: "—" }, ...vans.map((v) => ({ value: v.id, label: v.name }))]} />
                <SelectField label="Driver" name="driverId" defaultValue={d.driverId ?? ""} options={[{ value: "", label: "—" }, ...people.filter((p) => p.role === "delivery").map((p) => ({ value: p.id, label: p.name }))]} />
                <SelectField label="Fitter" name="fitterId" defaultValue={d.crew[0] ?? ""} options={[{ value: "", label: "—" }, ...people.filter((p) => p.role === "carpenter").map((p) => ({ value: p.id, label: p.name }))]} />
                <SubmitButton size="sm" variant="outline" className="w-fit">
                  Save
                </SubmitButton>
              </ActionForm>
              <div className="mt-3">
                <InlineAction action={cancelDeliveryAction} fields={{ id: d.id }} label="Cancel trip" variant="ghost" confirm="Cancel this trip?" />
              </div>
            </Section>
          )}
          {["scheduled", "dispatched"].includes(d.status) && (
            <Section title="Could not deliver">
              <ActionForm action={failDeliveryAction} className="grid gap-2">
                <input type="hidden" name="id" value={d.id} />
                <Field label="Reason" name="reason" placeholder="Customer not home, lift not working…" required />
                <SubmitButton size="sm" variant="outline" className="w-fit">
                  Mark failed
                </SubmitButton>
              </ActionForm>
            </Section>
          )}
          {d.status === "dispatched" && <p className="text-sm text-muted-foreground">The crew records proof of delivery from their phone (My work).</p>}
        </aside>
      </div>
    </>
  );
}
