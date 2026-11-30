import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { locations, materials, productVariants, products, purchaseLines, purchases, suppliers } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { fmtDate } from "@/lib/time";
import { ActionForm, Field, InlineAction, SubmitButton } from "@/components/form";
import { DataTable, KV, PageHeader, Section, StatusBadge } from "@/components/kit";
import { cancelPurchaseAction, receivePurchaseAction } from "@/actions/ops";

export const metadata = { title: "Purchase order" };

export default async function PurchasePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("purchases.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [p] = await db.select().from(purchases).where(eq(purchases.id, id));
  if (!p) notFound();
  const [[s], [loc], lines] = await Promise.all([
    db.select().from(suppliers).where(eq(suppliers.id, p.supplierId)),
    db.select().from(locations).where(eq(locations.id, p.locationId)),
    db.select({ l: purchaseLines, mat: materials.name, unit: materials.unit, sku: productVariants.sku, prod: products.name }).from(purchaseLines).leftJoin(materials, eq(materials.id, purchaseLines.materialId)).leftJoin(productVariants, eq(productVariants.id, purchaseLines.variantId)).leftJoin(products, eq(products.id, productVariants.productId)).where(eq(purchaseLines.purchaseId, p.id)),
  ]);
  const open = p.status === "ordered" || p.status === "partly_received";
  const manage = can(user.role, "purchases.manage");
  return (
    <>
      <PageHeader title={`Purchase ${p.number}`} back={{ href: "/purchases", label: "Purchases" }} description={<span className="flex items-center gap-2"><StatusBadge status={p.status} /> {fmtDate(p.orderDate)}</span>} />
      <Section className="mb-4">
        <KV items={[["Supplier", s.name], ["Receive into", loc.name], ["Expected", fmtDate(p.expectedDate)], ["Supplier invoice", p.supplierInvoice || "—"], ["Total (incl. GST)", formatINR(p.total)], ["Received value", formatINR(p.receivedValue)]]} />
      </Section>
      <Section title={open && manage ? "Receive goods" : "Lines"}>
        <ActionForm action={receivePurchaseAction}>
          <input type="hidden" name="id" value={p.id} />
          <DataTable head={["Item", "Ordered", "Received", "Unit cost", "GST", open && manage ? "Receive now" : ""]}>
            {lines.map(({ l, mat, unit, sku, prod }) => (
              <tr key={l.id}>
                <td>{mat ? `${mat} (${unit})` : `${sku} ${prod}`}</td>
                <td className="tabular text-right">{Number(l.qty)}</td>
                <td className="tabular text-right">{Number(l.received)}</td>
                <td className="tabular text-right">{formatINR(l.unitCost)}</td>
                <td>{l.taxRateBp / 100}%</td>
                <td>{open && manage && Number(l.received) < Number(l.qty) && <input name={`recv_${l.id}`} defaultValue={Number(l.qty) - Number(l.received)} className="h-8 w-24 rounded border px-2 text-sm" aria-label={`Receive ${mat ?? sku}`} inputMode="decimal" />}</td>
              </tr>
            ))}
          </DataTable>
          {open && manage && (
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <Field label="Supplier invoice no." name="supplierInvoice" required />
              <SubmitButton data-testid="receive-po">Receive into stock</SubmitButton>
            </div>
          )}
        </ActionForm>
        {p.status === "ordered" && manage && (
          <div className="mt-3">
            <InlineAction action={cancelPurchaseAction} fields={{ id: p.id }} label="Cancel purchase order" variant="ghost" confirm="Cancel this purchase order?" />
          </div>
        )}
      </Section>
    </>
  );
}
