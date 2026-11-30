import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq, inArray } from "drizzle-orm";
import { MessageCircle } from "lucide-react";
import { getDb } from "@/db";
import { customers, deliveries, orders, serviceTickets, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { fillTemplate, waLink } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { fmtDate, fmtDateTime, todayIST } from "@/lib/time";
import { ActionForm, Field, SelectField, SubmitButton, TextField } from "@/components/form";
import { KV, PageHeader, Section, StatusBadge } from "@/components/kit";
import { updateTicketAction } from "@/actions/admin";
import { scheduleDeliveryAction } from "@/actions/ops";

export const metadata = { title: "Service ticket" };

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("service.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [t] = await db.select().from(serviceTickets).where(eq(serviceTickets.id, id));
  if (!t) notFound();
  const [[c], staff, visits, { delivery, templates, brand }, [o]] = await Promise.all([
    db.select().from(customers).where(eq(customers.id, t.customerId)),
    db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.active, true), inArray(users.role, ["carpenter", "workshop"]))),
    db.select().from(deliveries).where(eq(deliveries.ticketId, t.id)).orderBy(desc(deliveries.scheduledDate)),
    getSettings(db, ["delivery", "templates", "brand"]),
    t.orderId ? db.select({ id: orders.id, number: orders.number }).from(orders).where(eq(orders.id, t.orderId)) : Promise.resolve([]),
  ]);
  const manage = can(user.role, "service.manage");
  const wa = waLink(c.phone, fillTemplate(templates.serviceUpdate, { name: c.name.split(" ")[0], brand: brand.name, number: t.number, status: t.status.replace("_", " "), note: t.visitDate ? `Visit on ${fmtDate(t.visitDate)}.` : "" }));
  return (
    <>
      <PageHeader
        title={`Ticket ${t.number}`}
        back={{ href: "/service", label: "Service" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={t.status} /> {t.inWarranty ? <StatusBadge status="active" label="in warranty" /> : <StatusBadge status="expired" label="out of warranty" />} {fmtDateTime(t.createdAt)}
          </span>
        }
        actions={
          <a href={wa} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
            <MessageCircle className="size-4" /> Update customer
          </a>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Section title="Complaint">
            <KV
              items={[
                ["Customer", <Link key="c" href={`/customers/${c.id}`} className="underline">{c.name} · {c.phone}</Link>],
                ["Order", o ? <Link key="o" href={`/orders/${o.id}`} className="underline">{o.number}</Link> : "—"],
                ["Item", t.item],
                ["Problem", t.issueType],
                ["Warranty until", fmtDate(t.warrantyUntil)],
                ["Priority", t.priority],
                ["Resolution", t.resolution || "—"],
                ["Charge", t.charge ? formatINR(t.charge) : "—"],
              ]}
            />
            <p className="mt-3 text-sm whitespace-pre-line">{t.description}</p>
            {t.photoIds.length > 0 && (
              <div className="mt-3 flex gap-2">
                {t.photoIds.map((p) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={p} src={`/api/files/${p}`} alt="Complaint photo" className="size-32 rounded-lg border object-cover" />
                ))}
              </div>
            )}
          </Section>
          <Section title="Visits">
            {visits.length === 0 ? (
              <p className="text-sm text-muted-foreground">No visit scheduled.</p>
            ) : (
              <ul className="text-sm">
                {visits.map((v) => (
                  <li key={v.id} className="flex justify-between py-1">
                    <Link href={`/deliveries/${v.id}`} className="underline">
                      {v.number} · {fmtDate(v.scheduledDate)} {v.slot}
                    </Link>
                    <StatusBadge status={v.status} />
                  </li>
                ))}
              </ul>
            )}
            {manage && ["open", "scheduled", "in_progress"].includes(t.status) && can(user.role, "deliveries.plan") && (
              <ActionForm action={scheduleDeliveryAction} className="mt-3 grid gap-2 border-t pt-3 sm:grid-cols-3">
                <input type="hidden" name="kind" value="service_visit" />
                <input type="hidden" name="ticketId" value={t.id} />
                <input type="hidden" name="address" value={`${c.address}, ${c.city}`} />
                <input type="hidden" name="contactPhone" value={c.phone} />
                <Field label="Visit date" name="scheduledDate" type="date" min={todayIST()} required />
                <SelectField label="Slot" name="slot" options={delivery.slots.map((s) => ({ value: s, label: s }))} />
                <SelectField label="Fitter / carpenter" name="fitterId" options={staff.map((s) => ({ value: s.id, label: s.name }))} />
                <SubmitButton size="sm" className="w-fit">
                  Schedule visit
                </SubmitButton>
              </ActionForm>
            )}
          </Section>
        </div>
        {manage && (
          <Section title="Update">
            <ActionForm action={updateTicketAction} className="grid gap-3">
              <input type="hidden" name="id" value={t.id} />
              <SelectField label="Status" name="status" defaultValue={t.status} options={["open", "scheduled", "in_progress", "resolved", "closed", "rejected"].map((x) => ({ value: x, label: x.replace("_", " ") }))} />
              <SelectField label="Assigned to" name="assignedTo" defaultValue={t.assignedTo ?? ""} options={[{ value: "", label: "—" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
              <TextField label="What was done" name="resolution" defaultValue={t.resolution} rows={3} />
              {!t.inWarranty && <Field label="Charge ₹ (out of warranty)" name="charge" defaultValue={t.charge ? String(t.charge / 100) : ""} />}
              <SubmitButton data-testid="update-ticket">Save</SubmitButton>
            </ActionForm>
          </Section>
        )}
      </div>
    </>
  );
}
