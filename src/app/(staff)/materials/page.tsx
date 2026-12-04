import Link from "next/link";
import { asc, desc, eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { jobCards, locations, materialMoves, materials, suppliers, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatINR, formatINRCompact } from "@/lib/money";
import { fmtDateTime } from "@/lib/time";
import { ActionForm, Field, SelectField, SubmitButton } from "@/components/form";
import { DataTable, PageHeader, Section, StatCard, TabLinks } from "@/components/kit";
import { adjustMaterialAction } from "@/actions/ops";

export const metadata = { title: "Raw materials" };

export default async function Materials({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requirePage("materials.view");
  const tab = (await searchParams).tab ?? "stock";
  const db = await getDb();
  const locs = await db.select().from(locations).where(eq(locations.active, true)).orderBy(asc(locations.code));
  const rows = await db
    .select({
      m: materials,
      supplier: suppliers.name,
      qty: sql<number>`coalesce((SELECT sum(qty) FROM material_stock ms WHERE ms.material_id = ${materials.id}),0)::float`,
      used30: sql<number>`coalesce((SELECT -sum(qty) FROM material_moves mm WHERE mm.material_id = ${materials.id} AND mm.kind = 'issue' AND mm.at > now() - interval '30 days'),0)::float`,
    })
    .from(materials)
    .leftJoin(suppliers, eq(suppliers.id, materials.supplierId))
    .orderBy(asc(materials.kind), asc(materials.name));
  const value = rows.reduce((s, r) => s + Number(r.qty) * r.m.avgCost, 0);
  const low = rows.filter((r) => Number(r.qty) < Number(r.m.reorderLevel));
  const manage = can(user.role, "stock.manage");
  return (
    <>
      <PageHeader title="Raw materials" description="Timber (cft), ply and boards (sheets), laminate, hardware, foam, fabric, polish. Issued to job cards against the BOM; costs are moving averages from purchases." actions={can(user.role, "purchases.manage") && <Link href="/purchases/new" className="rounded-lg border bg-white px-3 py-2 text-sm font-medium">Buy materials</Link>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Materials" value={rows.length} />
        <StatCard label="Stock value" value={formatINRCompact(value)} />
        <StatCard label="Below reorder level" value={low.length} tone={low.length ? "warn" : "default"} />
        <StatCard label="Used last 30 days" value={formatINRCompact(rows.reduce((s, r) => s + Number(r.used30) * r.m.avgCost, 0))} />
      </div>
      <TabLinks active={tab} tabs={[{ key: "stock", label: "Stock", href: "/materials" }, { key: "moves", label: "Issues & receipts", href: "/materials?tab=moves" }]} />
      {tab === "stock" ? (
        <Section>
          <DataTable head={["Code", "Material", "Unit", "In store", "Reorder at", "Used 30 d", "Avg cost", "GST", "Supplier", manage ? "Adjust" : ""]}>
            {rows.map(({ m, supplier, qty, used30 }) => (
              <tr key={m.id} className={Number(qty) < Number(m.reorderLevel) ? "bg-amber-50/60" : ""}>
                <td className="font-mono text-xs">{m.code}</td>
                <td>{m.name}</td>
                <td>{m.unit}</td>
                <td className={`tabular text-right ${Number(qty) < Number(m.reorderLevel) ? "font-semibold text-amber-800" : ""}`}>{Number(qty).toFixed(m.unit === "pc" || m.unit === "pair" || m.unit === "set" ? 0 : 1)}</td>
                <td className="tabular text-right">{Number(m.reorderLevel)}</td>
                <td className="tabular text-right">{Number(used30).toFixed(1)}</td>
                <td className="tabular text-right">{formatINR(m.avgCost)}</td>
                <td className="text-xs">{m.taxRateBp / 100}%</td>
                <td className="text-xs">{supplier ?? "—"}</td>
                <td>
                  {manage && (
                    <details>
                      <summary className="min-h-6 cursor-pointer text-xs underline">Adjust</summary>
                      <ActionForm action={adjustMaterialAction} className="mt-2 grid min-w-[220px] gap-1.5">
                        <input type="hidden" name="materialId" value={m.id} />
                        <SelectField label="Store" name="locationId" defaultValue={locs.find((l) => l.kind === "workshop")?.id} options={locs.map((l) => ({ value: l.id, label: l.name }))} />
                        <Field label="Change (+/−)" name="delta" type="number" step="any" required />
                        <Field label="Reason" name="reason" required />
                        <SubmitButton size="sm" className="w-fit">
                          Save
                        </SubmitButton>
                      </ActionForm>
                    </details>
                  )}
                </td>
              </tr>
            ))}
          </DataTable>
        </Section>
      ) : (
        <Moves />
      )}
    </>
  );
}

async function Moves() {
  const db = await getDb();
  const rows = await db
    .select({ mv: materialMoves, name: materials.name, unit: materials.unit, by: users.name, job: jobCards.number, jobId: jobCards.id })
    .from(materialMoves)
    .innerJoin(materials, eq(materials.id, materialMoves.materialId))
    .leftJoin(users, eq(users.id, materialMoves.by))
    .leftJoin(jobCards, sql`${materialMoves.refType} = 'job' AND ${jobCards.id}::text = ${materialMoves.refId}`)
    .orderBy(desc(materialMoves.at))
    .limit(200);
  return (
    <Section>
      <DataTable head={["When", "Material", "Change", "Type", "Job card", "Cost", "Note", "By"]}>
        {rows.map(({ mv, name, unit, by, job, jobId }) => (
          <tr key={mv.id}>
            <td className="text-xs whitespace-nowrap">{fmtDateTime(mv.at)}</td>
            <td>{name}</td>
            <td className={`tabular text-right ${mv.qty < 0 ? "text-red-700" : "text-emerald-700"}`}>
              {mv.qty > 0 ? "+" : ""}
              {Number(mv.qty).toFixed(2)} {unit}
            </td>
            <td className="text-xs">{mv.kind.replace("_", " ")}</td>
            <td className="text-xs">{jobId ? <Link href={`/workshop/${jobId}`} className="underline">{job}</Link> : "—"}</td>
            <td className="tabular text-right">{formatINR(Math.round(Math.abs(mv.qty) * mv.unitCost))}</td>
            <td className="max-w-[200px] text-xs">{mv.note}</td>
            <td className="text-xs">{by ?? ""}</td>
          </tr>
        ))}
      </DataTable>
    </Section>
  );
}
