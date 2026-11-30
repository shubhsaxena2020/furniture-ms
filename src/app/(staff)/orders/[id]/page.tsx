import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { MessageCircle, Printer } from "lucide-react";
import { getDb } from "@/db";
import { branches, customers, deliveries, exchanges, financeCases, invoices, jobCards, locations, orderLines, orders, payments, users, vehicles } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { inScope } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { fillTemplate, waLink } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { fmtDate, fmtDateTime, todayIST } from "@/lib/time";
import { ActionForm, Field, InlineAction, SelectField, SubmitButton } from "@/components/form";
import { KV, MODE_LABEL, PageHeader, Section, SOURCE_LABEL, StatusBadge } from "@/components/kit";
import { DocLines, Totals } from "@/components/doc-lines";
import { UpiQr } from "@/components/upi-qr";
import { cancelOrderAction, updateOrderNotesAction } from "@/actions/sales";
import { cancelInvoiceAction, ewayAction, exchangeCreditAction, financeCaseAction, financeStatusAction, issueInvoiceAction, receivePaymentAction, refundAction } from "@/actions/money";
import { scheduleDeliveryAction } from "@/actions/ops";
import { remainingToSchedule } from "@/server/deliveries";

export const metadata = { title: "Order" };

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("orders.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [o] = await db.select().from(orders).where(eq(orders.id, id));
  if (!o || !inScope(user, o.branchId)) notFound();
  const [[c], [b], lines, pays, invs, fins, exs, trips, set, locs, crew, vans] = await Promise.all([
    db.select().from(customers).where(eq(customers.id, o.customerId)),
    db.select().from(branches).where(eq(branches.id, o.branchId)),
    db.select().from(orderLines).where(eq(orderLines.orderId, o.id)).orderBy(asc(orderLines.sort)),
    db.select().from(payments).where(eq(payments.orderId, o.id)).orderBy(asc(payments.at)),
    db.select().from(invoices).where(eq(invoices.orderId, o.id)).orderBy(desc(invoices.createdAt)),
    db.select().from(financeCases).where(eq(financeCases.orderId, o.id)).orderBy(desc(financeCases.createdAt)),
    db.select().from(exchanges).where(eq(exchanges.orderId, o.id)),
    db.select().from(deliveries).where(eq(deliveries.orderId, o.id)).orderBy(desc(deliveries.scheduledDate)),
    getSettings(db, ["brand", "billing", "templates", "finance", "lists", "delivery"]),
    db.select({ id: locations.id, name: locations.name }).from(locations),
    db.select({ id: users.id, name: users.name, role: users.role }).from(users).where(and(eq(users.active, true), inArray(users.role, ["delivery", "carpenter"]))),
    db.select().from(vehicles).where(eq(vehicles.active, true)),
  ]);
  const jobIds = lines.map((l) => l.jobCardId).filter((x): x is string => Boolean(x));
  const jobs = jobIds.length ? await db.select({ id: jobCards.id, number: jobCards.number, stage: jobCards.stage, status: jobCards.status }).from(jobCards).where(inArray(jobCards.id, jobIds)) : [];
  const remaining = await remainingToSchedule(db, o.id);
  const due = o.total - o.paid;
  const issued = invs.find((i) => i.status === "issued");
  const active = o.status !== "cancelled";
  const intra = o.placeOfSupply === b.stateCode;
  const idem = () => crypto.randomUUID();
  const vpa = b.upiId || set.billing.upiId;
  const reminder = waLink(c.phone, fillTemplate(set.templates.paymentReminder, { name: c.name.split(" ")[0], brand: set.brand.name, amount: formatINR(due), number: o.number, upi: vpa }));
  const stageName = (s: string) => s;
  const toSchedule = lines.filter((l) => (remaining.get(l.id) ?? 0) > 0);
  return (
    <>
      <PageHeader
        title={`Order ${o.number}`}
        back={{ href: "/orders", label: "Orders" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={o.status} /> {fmtDate(o.orderDate)} · {SOURCE_LABEL[o.source]} · promised {fmtDate(o.promisedDate)}
          </span>
        }
        actions={
          <>
            {issued && (
              <Link href={`/print/invoice/${issued.id}`} target="_blank" className="flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2 text-sm font-medium">
                <Printer className="size-4" /> Invoice {issued.number}
              </Link>
            )}
            {due > 0 && active && (
              <a href={reminder} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
                <MessageCircle className="size-4" /> Payment reminder
              </a>
            )}
          </>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4">
          <Section title="Items" description="Stock lines are reserved at the location shown; made-to-order lines follow their job card.">
            <DocLines
              lines={lines}
              extra={(l) => {
                const ol = lines.find((x) => x.id === l.id)!;
                const j = jobs.find((x) => x.id === ol.jobCardId);
                return (
                  <p className="mt-1 flex flex-wrap gap-2 text-xs">
                    {ol.kind === "stock" && <span>📦 {locs.find((x) => x.id === ol.locationId)?.name ?? "—"}{ol.fromDisplay ? " (display piece)" : ""} · reserved {ol.reserved}</span>}
                    {j && (
                      <Link href={`/workshop/${j.id}`} className="underline">
                        🔨 {j.number}: {stageName(j.stage)} ({j.status.replace("_", " ")})
                      </Link>
                    )}
                    {ol.kind !== "service" && <span>🚚 delivered {ol.delivered}/{ol.qty}</span>}
                  </p>
                );
              }}
            />
            <div className="mt-3">
              <Totals rows={[["Items value", o.subtotal], ["Discount", -o.discount], ["Taxable value", o.taxable], [intra ? "CGST + SGST" : "IGST", o.taxTotal], ["Total", o.total, true], ["Paid", o.paid], ["Balance due", due, true]]} />
            </div>
          </Section>

          <Section title="Delivery & installation" description={`To: ${o.deliveryAddress || "—"} ${o.deliveryPincode}`}>
            {trips.length > 0 && (
              <ul className="mb-3 divide-y text-sm">
                {trips.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 py-2">
                    <Link href={`/deliveries/${d.id}`} className="underline">
                      {d.number} · {d.kind.replace("_", " ")} · {fmtDate(d.scheduledDate)} {d.slot}
                    </Link>
                    <StatusBadge status={d.status} />
                  </li>
                ))}
              </ul>
            )}
            {active && toSchedule.length > 0 && can(user.role, "deliveries.plan") && (
              <ActionForm key={`trip-${due}-${trips.length}`} action={scheduleDeliveryAction} className="grid gap-3 rounded-lg border bg-stone-50 p-3" resetOnSuccess>
                <p className="text-sm font-medium">Schedule a trip</p>
                <input type="hidden" name="orderId" value={o.id} />
                <div className="grid gap-2 sm:grid-cols-2">
                  {toSchedule.map((l) => (
                    <Field key={l.id} label={`${l.description} (left ${remaining.get(l.id)})`} name={`line_${l.id}`} type="number" min={0} max={remaining.get(l.id)} defaultValue={remaining.get(l.id)} />
                  ))}
                </div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <SelectField label="Type" name="kind" options={[{ value: "installation", label: "Delivery + installation" }, { value: "delivery", label: "Delivery only" }]} />
                  <Field label="Date" name="scheduledDate" type="date" min={todayIST()} required />
                  <SelectField label="Slot" name="slot" options={set.delivery.slots.map((s) => ({ value: s, label: s }))} />
                  <SelectField label="Vehicle" name="vehicleId" options={[{ value: "", label: "—" }, ...vans.map((v) => ({ value: v.id, label: `${v.name} ${v.regNo}` }))]} />
                  <SelectField label="Driver" name="driverId" options={[{ value: "", label: "—" }, ...crew.filter((x) => x.role === "delivery").map((x) => ({ value: x.id, label: x.name }))]} />
                  <SelectField label="Fitter" name="fitterId" options={[{ value: "", label: "—" }, ...crew.filter((x) => x.role === "carpenter").map((x) => ({ value: x.id, label: x.name }))]} />
                  <Field label="Collect on delivery ₹" name="collect" inputMode="decimal" defaultValue={due > 0 ? String(due / 100) : ""} />
                  <Field label="Notes for crew" name="notes" className="sm:col-span-2" placeholder="e.g. 3rd floor, no lift" />
                </div>
                <SubmitButton className="w-fit" data-testid="schedule-trip">
                  Schedule
                </SubmitButton>
              </ActionForm>
            )}
          </Section>

          <Section title="Payments" description={`Paid ${formatINR(o.paid)} of ${formatINR(o.total)}`}>
            <ul className="divide-y text-sm" data-testid="payments">
              {pays.length === 0 && <li className="py-2 text-muted-foreground">No payments yet.</li>}
              {pays.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 py-2">
                  <span>
                    <Link href={`/print/receipt/${p.id}`} target="_blank" className="font-medium underline">
                      {p.number}
                    </Link>{" "}
                    · {p.kind} · {MODE_LABEL[p.mode]} {p.reference && <span className="text-xs text-muted-foreground">({p.reference})</span>}
                    <span className="block text-xs text-muted-foreground">{fmtDateTime(p.at)}</span>
                  </span>
                  <span className={`tabular ${p.kind === "refund" ? "text-red-700" : ""}`}>
                    {p.kind === "refund" ? "−" : ""}
                    {formatINR(p.amount)}
                  </span>
                </li>
              ))}
            </ul>
            {active && due > 0 && can(user.role, "payments.receive") && (
              <div className="mt-3 grid gap-4 border-t pt-3 sm:grid-cols-[1fr_auto]">
                <ActionForm key={`pay-${due}`} action={receivePaymentAction} className="grid gap-2 sm:grid-cols-2" resetOnSuccess>
                  <input type="hidden" name="orderId" value={o.id} />
                  <input type="hidden" name="idemKey" value={idem()} />
                  <Field label="Amount ₹" name="amount" inputMode="decimal" defaultValue={String(due / 100)} required />
                  <SelectField label="Mode" name="mode" options={["upi", "cash", "card", "bank", "cheque"].map((m) => ({ value: m, label: MODE_LABEL[m] }))} />
                  <Field label="UTR / reference" name="reference" placeholder="Needed for UPI, card, bank, cheque" className="sm:col-span-2" />
                  <SubmitButton className="w-fit" data-testid="receive-payment">
                    Record payment
                  </SubmitButton>
                </ActionForm>
                <UpiQr vpa={vpa} payee={set.billing.upiPayeeName} amount={due} note={`Order ${o.number}`} size={140} />
              </div>
            )}
            {o.paid > 0 && can(user.role, "payments.refund") && (o.status === "cancelled" || o.paid > o.total) && (
              <ActionForm action={refundAction} className="mt-3 grid gap-2 border-t pt-3 sm:grid-cols-3">
                <input type="hidden" name="orderId" value={o.id} />
                <input type="hidden" name="idemKey" value={idem()} />
                <Field label="Refund ₹" name="amount" defaultValue={String(o.paid / 100)} />
                <SelectField label="Mode" name="mode" options={["upi", "cash", "bank", "cheque"].map((m) => ({ value: m, label: MODE_LABEL[m] }))} />
                <Field label="Reason" name="note" required />
                <SubmitButton className="w-fit" variant="destructive">
                  Record refund
                </SubmitButton>
              </ActionForm>
            )}
          </Section>
        </div>

        <aside className="space-y-4">
          <Section title="Customer">
            <KV
              className="sm:grid-cols-1"
              items={[
                ["Name", <Link key="c" href={`/customers/${c.id}`} className="underline">{c.name}</Link>],
                ["Mobile", c.phone],
                ["Place of supply", `${o.placeOfSupply} ${intra ? "(intra-state: CGST+SGST)" : "(inter-state: IGST)"}`],
              ]}
            />
            {active && can(user.role, "orders.create") && (
              <ActionForm action={updateOrderNotesAction} className="mt-3 grid gap-2 border-t pt-3">
                <input type="hidden" name="id" value={o.id} />
                <Field label="Delivery address" name="deliveryAddress" defaultValue={o.deliveryAddress} />
                <Field label="Promised date" name="promisedDate" type="date" defaultValue={o.promisedDate ?? ""} />
                <Field label="Notes" name="notes" defaultValue={o.notes} />
                <SubmitButton variant="outline" size="sm" className="w-fit">
                  Save
                </SubmitButton>
              </ActionForm>
            )}
          </Section>

          <Section title="GST invoice">
            {invs.map((i) => (
              <div key={i.id} className="mb-3 rounded-lg border p-2 text-sm">
                <div className="flex items-center justify-between">
                  <Link href={`/print/invoice/${i.id}`} target="_blank" className="font-medium underline" data-testid="invoice-link">
                    {i.number}
                  </Link>
                  <StatusBadge status={i.status} />
                </div>
                <p className="text-xs text-muted-foreground">
                  {fmtDate(i.invoiceDate)} · {formatINR(i.total)}
                </p>
                {i.status === "issued" && i.ewayRequired && (
                  <div className="mt-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900">
                    {i.ewayNo ? (
                      <p>
                        E-way bill {i.ewayNo} · {i.vehicleNo} · valid till {fmtDate(i.ewayValidUntil)}
                      </p>
                    ) : (
                      <>
                        <p className="mb-1 font-medium">Over ₹{(set.delivery.ewayThreshold / 100).toLocaleString("en-IN")}: generate the e-way bill on ewaybillgst.gov.in, then save it here.</p>
                        <a href={`/api/invoices/${i.id}/ewaybill`} className="mb-2 inline-block underline" data-testid="eway-json">
                          Download e-way bill JSON (portal bulk upload)
                        </a>
                        <ActionForm action={ewayAction} className="grid gap-1.5">
                          <input type="hidden" name="id" value={i.id} />
                          <Field label="E-way bill no. (12 digits)" name="ewayNo" inputMode="numeric" required />
                          <Field label="Vehicle no." name="vehicleNo" defaultValue={vans[0]?.regNo ?? ""} required />
                          <Field label="Distance km" name="distanceKm" type="number" defaultValue="15" required />
                          <SubmitButton size="sm" className="w-fit">
                            Save e-way bill
                          </SubmitButton>
                        </ActionForm>
                      </>
                    )}
                  </div>
                )}
                {i.status === "issued" && can(user.role, "invoices.cancel") && (
                  <ActionForm action={cancelInvoiceAction} className="mt-2 flex items-end gap-2">
                    <input type="hidden" name="id" value={i.id} />
                    <Field label="Cancel reason" name="reason" className="flex-1" />
                    <SubmitButton variant="ghost" size="sm">
                      Cancel invoice
                    </SubmitButton>
                  </ActionForm>
                )}
              </div>
            ))}
            {!issued && active && can(user.role, "invoices.issue") && (
              <ActionForm action={issueInvoiceAction} className="grid gap-2">
                <input type="hidden" name="orderId" value={o.id} />
                <Field label="Buyer GSTIN (B2B, optional)" name="buyerGstin" defaultValue={c.gstin} />
                <SubmitButton className="w-fit" data-testid="issue-invoice">
                  Issue tax invoice
                </SubmitButton>
              </ActionForm>
            )}
          </Section>

          <Section title="Finance (EMI)">
            {fins.map((f) => (
              <div key={f.id} className="mb-2 rounded-lg border p-2 text-sm">
                <div className="flex justify-between">
                  <span className="font-medium">{f.partner}</span>
                  <StatusBadge status={f.status} />
                </div>
                <p className="text-xs text-muted-foreground">
                  Financed {formatINR(f.financed)} · {f.tenureMonths} months · subvention {f.subventionBp / 100}% {f.loanRef && `· ${f.loanRef}`}
                </p>
                {can(user.role, "finance.reconcile") && ["applied", "approved"].includes(f.status) && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {f.status === "applied" && <InlineAction action={financeStatusAction} fields={{ id: f.id, status: "approved" }} label="Approved" />}
                    <InlineAction action={financeStatusAction} fields={{ id: f.id, status: "disbursed" }} label="Disbursed" confirm={`Record ${formatINR(f.financed)} received from ${f.partner}?`} />
                    <InlineAction action={financeStatusAction} fields={{ id: f.id, status: "rejected" }} label="Rejected" variant="ghost" />
                  </div>
                )}
              </div>
            ))}
            {active && due > 0 && can(user.role, "finance.manage") && !fins.some((f) => ["applied", "approved"].includes(f.status)) && (
              <ActionForm action={financeCaseAction} className="grid gap-2">
                <input type="hidden" name="orderId" value={o.id} />
                <SelectField label="Partner" name="partner" options={set.finance.partners.map((p) => ({ value: p.name, label: `${p.name} (${p.subventionBp / 100}% subvention)` }))} />
                <Field label="Financed amount ₹" name="financed" defaultValue={String(due / 100)} />
                <Field label="Tenure (months)" name="tenure" type="number" defaultValue="9" />
                <Field label="Loan / approval ref" name="loanRef" />
                <SubmitButton variant="outline" size="sm" className="w-fit">
                  Add finance case
                </SubmitButton>
              </ActionForm>
            )}
          </Section>

          <Section title="Old furniture exchange" actions={active && can(user.role, "exchange.propose") ? <Link href={`/exchange?customer=${c.id}&order=${o.id}`} className="text-xs underline">Propose</Link> : null}>
            {exs.length === 0 ? (
              <p className="text-sm text-muted-foreground">None.</p>
            ) : (
              exs.map((x) => (
                <div key={x.id} className="mb-2 flex items-center justify-between gap-2 text-sm">
                  <span>
                    {x.number}: {x.item} <span className="text-xs text-muted-foreground">({formatINR(x.approvedValue || x.offered)})</span>
                  </span>
                  {x.paymentId ? <StatusBadge status="paid" label="credited" /> : x.status === "approved" && can(user.role, "payments.receive") ? <InlineAction action={exchangeCreditAction} fields={{ id: x.id }} label="Apply credit" /> : <StatusBadge status={x.status} />}
                </div>
              ))
            )}
          </Section>

          {active && can(user.role, "orders.cancel") && o.status !== "delivered" && (
            <Section title="Cancel order">
              <ActionForm action={cancelOrderAction} className="grid gap-2">
                <input type="hidden" name="id" value={o.id} />
                <SelectField label="Reason" name="reason" options={set.lists.cancelReasons.map((r) => ({ value: r, label: r }))} />
                <SubmitButton variant="destructive" size="sm" className="w-fit">
                  Cancel order
                </SubmitButton>
                <p className="text-xs text-muted-foreground">Releases reserved stock and stops open job cards. Refund separately.</p>
              </ActionForm>
            </Section>
          )}
        </aside>
      </div>
    </>
  );
}
