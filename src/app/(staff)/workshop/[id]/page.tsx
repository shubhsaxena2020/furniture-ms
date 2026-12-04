import { ScrollRegion } from "@/components/scroll-region";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { Printer } from "lucide-react";
import { getDb } from "@/db";
import { jobCards, jobLabour, jobMaterials, jobStageLog, locations, materials, orders, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { fmtDate, fmtDateTime, todayIST } from "@/lib/time";
import { ActionForm, Field, InlineAction, SelectField, SubmitButton } from "@/components/form";
import { DataTable, EngineNote, KV, PageHeader, Section, StatusBadge } from "@/components/kit";
import { specText } from "@/components/doc-lines";
import { assignJobAction, holdJobAction, issueMaterialAction, logLabourAction, moveStageAction } from "@/actions/ops";
import { actualCost } from "@/server/workshop";
import { workshopDelays } from "@/server/ai";

export const metadata = { title: "Job card" };

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("workshop.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [j] = await db.select().from(jobCards).where(eq(jobCards.id, id));
  if (!j) notFound();
  const [{ workshop, lists }, log, mats, labour, cost, staff, stores, [order]] = await Promise.all([
    getSettings(db, ["workshop", "lists"]),
    db.select({ l: jobStageLog, by: users.name }).from(jobStageLog).leftJoin(users, eq(users.id, jobStageLog.by)).where(eq(jobStageLog.jobCardId, j.id)).orderBy(asc(jobStageLog.enteredAt)),
    db
      .select({ jm: jobMaterials, name: materials.name, unit: materials.unit, avgCost: materials.avgCost, inStore: sql<number>`coalesce((SELECT sum(qty) FROM material_stock ms WHERE ms.material_id = ${materials.id}),0)::float` })
      .from(jobMaterials)
      .innerJoin(materials, eq(materials.id, jobMaterials.materialId))
      .where(eq(jobMaterials.jobCardId, j.id))
      .orderBy(asc(materials.name)),
    db.select({ l: jobLabour, name: users.name }).from(jobLabour).innerJoin(users, eq(users.id, jobLabour.userId)).where(eq(jobLabour.jobCardId, j.id)).orderBy(desc(jobLabour.workDate)),
    actualCost(db, j.id),
    db.select({ id: users.id, name: users.name, role: users.role }).from(users).where(and(eq(users.active, true), inArray(users.role, ["carpenter", "workshop"]))),
    db.select().from(locations).where(eq(locations.active, true)),
    j.orderId ? db.select({ id: orders.id, number: orders.number }).from(orders).where(eq(orders.id, j.orderId)) : Promise.resolve([]),
  ]);
  const allMats = await db.select({ id: materials.id, name: materials.name, unit: materials.unit }).from(materials).where(eq(materials.active, true)).orderBy(asc(materials.name));
  const pred = (await workshopDelays(db)).find((d) => d.job.id === j.id);
  const idx = workshop.stages.findIndex((s) => s.id === j.stage);
  const next = workshop.stages[idx + 1];
  const live = j.status !== "done" && j.status !== "cancelled";
  const manage = can(user.role, "workshop.manage");
  const store = stores.find((s) => s.kind === "workshop")?.id ?? stores[0]?.id;
  return (
    <>
      <PageHeader
        title={`Job card ${j.number}`}
        back={{ href: "/workshop", label: "Workshop" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={j.status} /> {j.priority === "urgent" && <StatusBadge status="urgent" />} {j.title}
          </span>
        }
        actions={
          <Link href={`/print/job/${j.id}`} target="_blank" className="flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2 text-sm font-medium">
            <Printer className="size-4" /> Print job card
          </Link>
        }
      />
      <ScrollRegion as="ol" label="Stages" className="mb-4 flex gap-1 overflow-x-auto">
        {workshop.stages.map((s, i) => (
          <li key={s.id} className={`shrink-0 rounded-md px-2.5 py-1 text-xs font-medium ${i < idx || j.status === "done" ? "bg-emerald-100 text-emerald-800" : i === idx ? "bg-[var(--brand)] text-white" : "bg-stone-100 text-stone-600"}`} aria-current={i === idx ? "step" : undefined}>
            {s.name}
          </li>
        ))}
      </ScrollRegion>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-4">
          <Section title="Specification">
            <KV
              items={[
                ["Order", order ? <Link key="o" href={`/orders/${order.id}`} className="underline">{order.number}</Link> : j.forStock ? "Production for stock" : "—"],
                ["Quantity", j.qty],
                ["Size / wood / finish / fabric", specText(j.specs) || "Standard (as catalogue)"],
                ["Hardware", j.specs.hardware || "—"],
                ["Promised", fmtDate(j.promisedDate)],
                ["Assigned to", staff.find((s) => s.id === j.assigneeId)?.name ?? "—"],
                ["Hold reason", j.holdReason || "—"],
              ]}
            />
          </Section>
          <Section title="Materials (BOM vs issued)" description="Required = BOM × quantity × size factor, including wastage. Over-issue shows waste or pilferage.">
            <DataTable head={["Material", "Required", "Issued", "Variance", "In store", "Cost issued"]}>
              {mats.map(({ jm, name, unit, avgCost, inStore }) => {
                const v = Number(jm.issued) - Number(jm.required);
                return (
                  <tr key={jm.id}>
                    <td>{name}</td>
                    <td className="tabular text-right">
                      {Number(jm.required).toFixed(2)} {unit}
                    </td>
                    <td className="tabular text-right">{Number(jm.issued).toFixed(2)}</td>
                    <td className={`tabular text-right ${v > Number(jm.required) * 0.05 && Number(jm.issued) > 0 ? "text-red-600" : "text-muted-foreground"}`}>{Number(jm.issued) > 0 ? `${v > 0 ? "+" : ""}${v.toFixed(2)}` : "—"}</td>
                    <td className={`tabular text-right ${Number(inStore) < Number(jm.required) - Number(jm.issued) ? "text-amber-700" : ""}`}>{Number(inStore).toFixed(1)}</td>
                    <td className="tabular text-right">{formatINR(Math.round(Number(jm.issued) * avgCost))}</td>
                  </tr>
                );
              })}
            </DataTable>
            {live && can(user.role, "materials.issue") && (
              <ActionForm action={issueMaterialAction} className="mt-3 grid gap-2 border-t pt-3 sm:grid-cols-5" resetOnSuccess>
                <input type="hidden" name="jobCardId" value={j.id} />
                <SelectField label="Material" name="materialId" className="sm:col-span-2" options={[...mats.map((m) => ({ value: m.jm.materialId, label: `${m.name} (${m.unit})` })), ...allMats.filter((m) => !mats.some((x) => x.jm.materialId === m.id)).map((m) => ({ value: m.id, label: `${m.name} (${m.unit}) – extra` }))]} />
                <SelectField label="Store" name="locationId" defaultValue={store} options={stores.map((s) => ({ value: s.id, label: s.name }))} />
                <Field label="Quantity" name="qty" type="number" step="any" min="0" required />
                <SelectField label="Action" name="direction" options={[{ value: "issue", label: "Issue to job" }, { value: "return", label: "Return to store" }]} />
                <SubmitButton size="sm" className="w-fit" data-testid="issue-material">
                  Save
                </SubmitButton>
              </ActionForm>
            )}
          </Section>
          <Section title="Labour">
            <DataTable head={["Date", "Who", "Stage", "Hours", "Rate", "Amount"]} empty="No hours logged yet.">
              {labour.map(({ l, name }) => (
                <tr key={l.id}>
                  <td>{fmtDate(l.workDate)}</td>
                  <td>{name}</td>
                  <td className="text-xs">{workshop.stages.find((s) => s.id === l.stage)?.name ?? l.stage}</td>
                  <td className="tabular text-right">{Number(l.hours)}</td>
                  <td className="tabular text-right">{formatINR(l.rate)}/h</td>
                  <td className="tabular text-right">{formatINR(l.amount)}</td>
                </tr>
              ))}
            </DataTable>
            {live && can(user.role, "workshop.labour") && (
              <ActionForm action={logLabourAction} className="mt-3 grid gap-2 border-t pt-3 sm:grid-cols-4" resetOnSuccess>
                <input type="hidden" name="jobCardId" value={j.id} />
                {manage && <SelectField label="Carpenter" name="userId" options={staff.map((s) => ({ value: s.id, label: s.name }))} />}
                <Field label="Hours" name="hours" type="number" step="0.5" min="0.5" max="16" required />
                <Field label="Date" name="workDate" type="date" defaultValue={todayIST()} max={todayIST()} />
                <Field label="Note" name="note" />
                <SubmitButton size="sm" className="w-fit">
                  Log hours
                </SubmitButton>
              </ActionForm>
            )}
          </Section>
          <Section title="Stage history">
            <ol className="space-y-1 text-sm">
              {log.map(({ l, by }) => (
                <li key={l.id}>
                  <b>{workshop.stages.find((s) => s.id === l.stage)?.name ?? l.stage}</b>: {fmtDateTime(l.enteredAt)} → {l.leftAt ? fmtDateTime(l.leftAt) : "now"} <span className="text-xs text-muted-foreground">({by ?? ""})</span>
                </li>
              ))}
            </ol>
          </Section>
        </div>
        <aside className="space-y-4">
          {live && (
            <Section title="Move forward">
              {next && (
                <InlineAction action={moveStageAction} fields={{ id: j.id, stage: next.id }} label={`Done: move to ${next.name}`} variant="default" className="block" />
              )}
              {manage && (
                <ActionForm action={moveStageAction} className="mt-3 flex items-end gap-2">
                  <input type="hidden" name="id" value={j.id} />
                  <SelectField label="Jump to stage (supervisor)" name="stage" defaultValue={j.stage} options={workshop.stages.map((s) => ({ value: s.id, label: s.name }))} className="flex-1" />
                  <SubmitButton size="sm" variant="outline">
                    Set
                  </SubmitButton>
                </ActionForm>
              )}
              {manage && (
                <ActionForm action={holdJobAction} className="mt-3 grid gap-2 border-t pt-3">
                  <input type="hidden" name="id" value={j.id} />
                  <input type="hidden" name="hold" value={j.status === "on_hold" ? "0" : "1"} />
                  {j.status !== "on_hold" && <SelectField label="Hold reason" name="reason" options={lists.holdReasons.map((r) => ({ value: r, label: r }))} />}
                  <SubmitButton size="sm" variant="outline" className="w-fit">
                    {j.status === "on_hold" ? "Resume" : "Put on hold"}
                  </SubmitButton>
                </ActionForm>
              )}
            </Section>
          )}
          {pred && (
            <Section title="Delay prediction">
              <p className="text-sm">
                <StatusBadge status={pred.risk === "low" ? "healthy" : pred.risk} label={`${pred.risk} risk`} /> Expected finish <b>{fmtDate(pred.finish)}</b> (pessimistic {fmtDate(pred.finishP80)}) vs promised {fmtDate(j.promisedDate)}.
              </p>
              <p className="mt-1 text-sm text-muted-foreground">{pred.reason}</p>
              <div className="mt-2">
                <EngineNote engine="rules" />
              </div>
            </Section>
          )}
          <Section title="Cost">
            <KV
              className="sm:grid-cols-1"
              items={[
                ["Estimated material", formatINR(j.estMaterialCost)],
                ["Estimated hours", `${j.estHours} h`],
                ["Actual material issued", formatINR(cost.material)],
                ["Actual labour", `${formatINR(cost.labour)} (${cost.hours} h)`],
                ["Overhead", formatINR(cost.overhead)],
                ["Actual cost so far", formatINR(cost.total)],
              ]}
            />
          </Section>
          {manage && live && (
            <Section title="Assign">
              <ActionForm action={assignJobAction} className="grid gap-2">
                <input type="hidden" name="id" value={j.id} />
                <SelectField label="Carpenter" name="assigneeId" defaultValue={j.assigneeId ?? ""} options={[{ value: "", label: "—" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />
                <SelectField label="Priority" name="priority" defaultValue={j.priority} options={[{ value: "normal", label: "Normal" }, { value: "urgent", label: "Urgent" }]} />
                <Field label="Promised date" name="promisedDate" type="date" defaultValue={j.promisedDate ?? ""} />
                <SubmitButton size="sm" className="w-fit">
                  Save
                </SubmitButton>
              </ActionForm>
            </Section>
          )}
        </aside>
      </div>
    </>
  );
}
