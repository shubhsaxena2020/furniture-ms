import { desc, ilike, or } from "drizzle-orm";
import { getDb } from "@/db";
import { auditLog } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { fmtDateTime } from "@/lib/time";
import { DataTable, PageHeader, Section } from "@/components/kit";

export const metadata = { title: "Audit log" };

export default async function Audit({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requirePage("audit.view");
  const term = ((await searchParams).q ?? "").trim().slice(0, 40);
  const db = await getDb();
  const rows = await db.select().from(auditLog).where(term ? or(ilike(auditLog.action, `%${term}%`), ilike(auditLog.userName, `%${term}%`), ilike(auditLog.entity, `%${term}%`)) : undefined).orderBy(desc(auditLog.at)).limit(300);
  return (
    <>
      <PageHeader title="Audit log" description="Every login, price, discount, payment, refund, invoice, stock and settings change. Details never contain customer names or phone numbers." />
      <Section>
        <form className="mb-3">
          <input name="q" defaultValue={term} placeholder="Action, person or entity (e.g. payment, invoice.cancel)" className="h-9 w-full max-w-sm rounded-lg border px-3 text-sm" aria-label="Search audit log" />
        </form>
        <DataTable head={["When", "Who", "Action", "Entity", "Details", "IP"]}>
          {rows.map((a) => (
            <tr key={a.id}>
              <td className="text-xs whitespace-nowrap">{fmtDateTime(a.at)}</td>
              <td className="text-xs">{a.userName || "system"}</td>
              <td className="font-mono text-xs">{a.action}</td>
              <td className="text-xs">
                {a.entity} {a.entityId && <span className="text-muted-foreground">{a.entityId.slice(0, 8)}</span>}
              </td>
              <td className="max-w-[320px] truncate font-mono text-[11px]">{JSON.stringify(a.details)}</td>
              <td className="text-xs">{a.ip}</td>
            </tr>
          ))}
        </DataTable>
      </Section>
    </>
  );
}
