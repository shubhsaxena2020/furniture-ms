import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { MapPin, Phone } from "lucide-react";
import { getDb } from "@/db";
import { deliveries, deliveryLines, orderLines } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { fmtDate } from "@/lib/time";
import { ActionForm, Field, SubmitButton } from "@/components/form";
import { StatusBadge } from "@/components/kit";
import { PodForm } from "@/components/crew/pod-form";
import { crewDispatchAction, failDeliveryAction } from "@/actions/ops";

export const metadata = { title: "Trip" };

export default async function CrewTrip({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("crew.app");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [d] = await db.select().from(deliveries).where(eq(deliveries.id, id));
  if (!d || (user.role !== "owner" && d.driverId !== user.id && !d.crew.includes(user.id))) notFound();
  const lines = await db.select({ desc: orderLines.description, qty: deliveryLines.qty }).from(deliveryLines).innerJoin(orderLines, eq(orderLines.id, deliveryLines.orderLineId)).where(eq(deliveryLines.deliveryId, d.id));
  const needsDispatch = d.status === "scheduled" && (d.kind === "delivery" || d.kind === "installation");
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${d.address} ${d.pincode}`)}`;
  return (
    <>
      <Link href="/m" className="text-sm underline">
        ← My work
      </Link>
      <div className="mt-2 rounded-xl bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between">
          <h1 className="font-semibold">{d.number}</h1>
          <StatusBadge status={d.status} />
        </div>
        <p className="mt-1 text-sm">
          {fmtDate(d.scheduledDate)} · {d.slot} · {d.kind.replace("_", " ")}
        </p>
        <p className="mt-2 font-medium">{d.contactName}</p>
        <p className="text-sm text-muted-foreground">
          {d.address} {d.pincode}
        </p>
        {d.notes && <p className="mt-1 rounded bg-amber-50 p-2 text-sm text-amber-900">{d.notes}</p>}
        <div className="mt-3 flex gap-2">
          {d.contactPhone && (
            <a href={`tel:+91${d.contactPhone}`} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border py-3 text-sm font-medium">
              <Phone className="size-4" /> Call
            </a>
          )}
          <a href={mapUrl} target="_blank" rel="noreferrer" className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border py-3 text-sm font-medium">
            <MapPin className="size-4" /> Map
          </a>
        </div>
        {lines.length > 0 && (
          <ul className="mt-3 list-disc pl-5 text-sm">
            {lines.map((l, i) => (
              <li key={i}>
                {l.desc} × {l.qty}
              </li>
            ))}
          </ul>
        )}
        {d.collectAmount > 0 && d.status !== "delivered" && <p className="mt-2 font-semibold text-amber-700">Collect {formatINR(d.collectAmount)}</p>}
      </div>
      {needsDispatch && (
        <ActionForm action={crewDispatchAction} className="mt-3">
          <input type="hidden" name="id" value={d.id} />
          <SubmitButton className="h-12 w-full text-base" data-testid="crew-dispatch">
            Loaded: start trip
          </SubmitButton>
        </ActionForm>
      )}
      {(d.status === "dispatched" || (!needsDispatch && d.status === "scheduled")) && (
        <div className="mt-3 rounded-xl bg-white p-4 shadow-xs">
          <h2 className="mb-3 font-semibold">Proof of delivery</h2>
          <PodForm deliveryId={d.id} collectAmount={d.collectAmount} defaultName={d.contactName} idemKey={`pod-ui-${d.id}`} />
        </div>
      )}
      {["scheduled", "dispatched"].includes(d.status) && (
        <ActionForm action={failDeliveryAction} className="mt-3 grid gap-2 rounded-xl bg-white p-4 shadow-xs">
          <input type="hidden" name="id" value={d.id} />
          <Field label="Could not deliver? Reason" name="reason" required />
          <SubmitButton variant="outline">Mark not delivered</SubmitButton>
        </ActionForm>
      )}
      {d.status === "delivered" && <p className="mt-3 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">Delivered and signed by {d.receivedBy}.</p>}
    </>
  );
}
