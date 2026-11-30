import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { customers, jobCards, jobMaterials, materials, orders, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { fmtDate } from "@/lib/time";
import { AutoPrint } from "@/components/auto-print";
import { specText } from "@/components/doc-lines";

export const metadata = { title: "Print job card" };

export default async function PrintJob({ params }: { params: Promise<{ id: string }> }) {
  await requirePage("workshop.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [j] = await db.select().from(jobCards).where(eq(jobCards.id, id));
  if (!j) notFound();
  const [{ workshop, brand }, mats, [o], [a]] = await Promise.all([
    getSettings(db, ["workshop", "brand"]),
    db.select({ name: materials.name, unit: materials.unit, required: jobMaterials.required }).from(jobMaterials).innerJoin(materials, eq(materials.id, jobMaterials.materialId)).where(eq(jobMaterials.jobCardId, j.id)).orderBy(asc(materials.name)),
    j.orderId ? db.select({ number: orders.number, name: customers.name }).from(orders).innerJoin(customers, eq(customers.id, orders.customerId)).where(eq(orders.id, j.orderId)) : Promise.resolve([]),
    j.assigneeId ? db.select({ name: users.name }).from(users).where(eq(users.id, j.assigneeId)) : Promise.resolve([]),
  ]);
  return (
    <div className="min-h-screen bg-white py-6">
      <AutoPrint />
      <article className="doc mx-auto max-w-[800px] p-8 text-[13px]">
        <header className="flex justify-between border-b-2 border-stone-900 pb-2">
          <div>
            <p className="text-lg font-bold">{brand.name}: workshop job card</p>
            <p className="text-xs">{o ? `Order ${o.number} · ${o.name}` : "Production for stock"}</p>
          </div>
          <div className="text-right">
            <p className="text-xl font-bold">{j.number}</p>
            <p className="text-xs">Promised {fmtDate(j.promisedDate)} {j.priority === "urgent" && "· URGENT"}</p>
          </div>
        </header>
        <p className="mt-3 text-base font-semibold">{j.title}</p>
        <p className="mt-1">{specText(j.specs) || "Standard design"}</p>
        <p className="mt-1 text-xs">Carpenter: {a?.name ?? "________________"} · Estimated {j.estHours} h</p>
        <h2 className="mt-4 font-semibold">Material plan (incl. wastage)</h2>
        <table className="mt-1 w-full text-[12px]">
          <tbody>
            {mats.map((m) => (
              <tr key={m.name} className="border-b border-stone-200">
                <td className="py-1">{m.name}</td>
                <td className="py-1 text-right">
                  {Number(m.required).toFixed(2)} {m.unit}
                </td>
                <td className="w-32 py-1 text-right text-stone-400">issued: ______</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h2 className="mt-4 font-semibold">Stages (sign as each is done)</h2>
        <table className="mt-1 w-full text-[12px]">
          <tbody>
            {workshop.stages.map((s) => (
              <tr key={s.id} className="border-b border-stone-200">
                <td className="py-2">☐ {s.name}</td>
                <td className="py-2 text-right text-stone-400">date ______ sign ______</td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>
    </div>
  );
}
