import Link from "next/link";
import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { jobCards, locations, productVariants, products, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getSetting } from "@/lib/settings";
import { addDays, fmtDate, todayIST } from "@/lib/time";
import { ActionForm, Field, SelectField, SubmitButton } from "@/components/form";
import { DataTable, PageHeader, Section, StatCard, StatusBadge, TabLinks } from "@/components/kit";
import { newJobCardAction } from "@/actions/ops";
import { workshopDelays } from "@/server/ai";

export const metadata = { title: "Workshop" };

export default async function Workshop({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requirePage("workshop.view");
  const tab = (await searchParams).tab ?? "board";
  const db = await getDb();
  const [ws, delays, staff] = await Promise.all([getSetting(db, "workshop"), workshopDelays(db), db.select({ id: users.id, name: users.name }).from(users)]);
  const today = todayIST();
  const name = (id: string | null) => staff.find((s) => s.id === id)?.name.replace(/ \(.*\)/, "") ?? "—";
  return (
    <>
      <PageHeader title="Workshop job cards" description="Made-to-order pieces move through the stages below. Risk comes from the built-in delay predictor (stage history, queue, material shortages)." />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Open job cards" value={delays.length} />
        <StatCard label="High risk of delay" value={delays.filter((d) => d.risk === "high").length} tone="bad" />
        <StatCard label="Promised date passed" value={delays.filter((d) => d.job.promisedDate && d.job.promisedDate < today).length} tone="warn" />
        <StatCard label="On hold" value={delays.filter((d) => d.job.status === "on_hold").length} />
      </div>
      <TabLinks active={tab} tabs={[{ key: "board", label: "Stage board", href: "/workshop" }, { key: "done", label: "Completed", href: "/workshop?tab=done" }, ...(can(user.role, "workshop.manage") ? [{ key: "new", label: "Production for stock", href: "/workshop?tab=new" }] : [])]} />
      {tab === "board" && (
        <div className="flex gap-3 overflow-x-auto pb-2" data-testid="stage-board">
          {ws.stages.map((st) => {
            const cards = delays.filter((d) => d.job.stage === st.id);
            return (
              <section key={st.id} className="w-64 shrink-0 rounded-xl border bg-stone-50 p-2">
                <h2 className="mb-2 flex items-center justify-between px-1 text-sm font-semibold">
                  {st.name} <span className="rounded-full bg-white px-2 text-xs text-muted-foreground">{cards.length}</span>
                </h2>
                <ul className="space-y-2">
                  {cards.map((d) => (
                    <li key={d.job.id}>
                      <Link href={`/workshop/${d.job.id}`} className="block rounded-lg border bg-white p-2 text-sm shadow-xs hover:border-stone-300" data-testid="job-card">
                        <span className="flex items-center justify-between gap-1">
                          <span className="font-medium">{d.job.number}</span>
                          <StatusBadge status={d.risk === "low" ? "healthy" : d.risk} label={`${d.risk} risk`} />
                        </span>
                        <span className="mt-1 block line-clamp-2 text-xs">{d.job.title}</span>
                        <span className="mt-1 block text-[11px] text-muted-foreground">
                          {name(d.job.assigneeId)} · due {fmtDate(d.job.promisedDate)}
                          {d.job.priority === "urgent" && <b className="ml-1 text-red-600">URGENT</b>}
                          {d.job.status === "on_hold" && <b className="ml-1 text-amber-700">ON HOLD</b>}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      {tab === "done" && <Done />}
      {tab === "new" && can(user.role, "workshop.manage") && <NewJob />}
    </>
  );
}

async function Done() {
  const db = await getDb();
  const rows = await db.select().from(jobCards).where(and(inArray(jobCards.status, ["done", "cancelled"]), gte(jobCards.createdAt, new Date(addDays(todayIST(), -90))))).orderBy(desc(jobCards.completedAt)).limit(150);
  return (
    <Section>
      <DataTable head={["Job card", "Item", "Promised", "Completed", "On time", "Status"]}>
        {rows.map((j) => {
          const done = j.completedAt ? j.completedAt.toISOString().slice(0, 10) : null;
          return (
            <tr key={j.id}>
              <td>
                <Link href={`/workshop/${j.id}`} className="font-medium hover:underline">
                  {j.number}
                </Link>
              </td>
              <td className="max-w-[320px] text-xs">{j.title}</td>
              <td>{fmtDate(j.promisedDate)}</td>
              <td>{fmtDate(done)}</td>
              <td>{done && j.promisedDate ? (done <= j.promisedDate ? "✓" : <span className="text-red-600">late</span>) : "—"}</td>
              <td>
                <StatusBadge status={j.status} />
              </td>
            </tr>
          );
        })}
      </DataTable>
    </Section>
  );
}

async function NewJob() {
  const db = await getDb();
  const [prods, locs] = await Promise.all([
    db.select({ id: products.id, name: products.name, code: products.code, vid: productVariants.id, vname: productVariants.name }).from(products).innerJoin(productVariants, eq(productVariants.productId, products.id)).where(inArray(products.kind, ["both", "stock"])).orderBy(asc(products.code)),
    db.select().from(locations).where(eq(locations.sellable, true)),
  ]);
  return (
    <Section title="Make pieces for stock" description="Creates a job card with the BOM; finishing it adds the pieces to stock at actual cost.">
      <ActionForm action={newJobCardAction} className="grid max-w-xl gap-3">
        <SelectField label="Product variant" name="variantId" options={prods.map((p) => ({ value: p.vid, label: `${p.code} ${p.name} (${p.vname})` }))} />
        <Field label="Quantity" name="qty" type="number" defaultValue="2" min={1} />
        <SelectField label="Add finished pieces to" name="locationId" options={locs.map((l) => ({ value: l.id, label: l.name }))} />
        <Field label="Target date" name="promisedDate" type="date" />
        <Field label="Title" name="title" defaultValue="Production for stock" />
        <SubmitButton>Create job card</SubmitButton>
      </ActionForm>
    </Section>
  );
}
