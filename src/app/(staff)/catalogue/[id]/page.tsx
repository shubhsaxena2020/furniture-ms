import Link from "next/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { bomLines, categories, locations, materials, productVariants, products, stock } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { markupPct } from "@/lib/costing";
import { formatINR } from "@/lib/money";
import { ActionForm, Field, SubmitButton } from "@/components/form";
import { DataTable, KIND_LABEL, PageHeader, Section } from "@/components/kit";
import { ProductArt } from "@/components/product-art";
import { BomEditor } from "@/components/catalogue/bom-editor";
import { ProductForm } from "@/components/catalogue/product-form";
import { ProductPhotos } from "@/components/catalogue/product-photos";
import { saveVariantAction } from "@/actions/admin";
import { planFor } from "@/server/workshop";

export const metadata = { title: "Product" };

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("catalogue.view");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [p] = await db.select().from(products).where(eq(products.id, id));
  if (!p) notFound();
  const [cats, vars, bom, mats, st] = await Promise.all([
    db.select().from(categories).orderBy(asc(categories.sort)),
    db.select().from(productVariants).where(eq(productVariants.productId, p.id)).orderBy(asc(productVariants.sku)),
    db.select().from(bomLines).where(eq(bomLines.productId, p.id)),
    db.select({ id: materials.id, name: materials.name, unit: materials.unit, avgCost: materials.avgCost }).from(materials).where(eq(materials.active, true)).orderBy(asc(materials.kind), asc(materials.name)),
    db.select({ variantId: stock.variantId, location: locations.name, onHand: stock.onHand, reserved: stock.reserved, display: stock.display }).from(stock).innerJoin(locations, eq(locations.id, stock.locationId)).innerJoin(productVariants, eq(productVariants.id, stock.variantId)).where(eq(productVariants.productId, p.id)),
  ]);
  const cat = cats.find((c) => c.id === p.categoryId)!;
  const plan = bom.length ? await planFor(db, { productId: p.id, variantId: vars[0]?.id, qty: 1 }) : null;
  const canEdit = can(user.role, "catalogue.edit");
  return (
    <>
      <PageHeader
        title={p.name}
        back={{ href: `/catalogue?cat=${cat.slug}`, label: cat.name }}
        description={`${p.code} · ${KIND_LABEL[p.kind]} · HSN ${p.hsn} · GST ${p.taxRateBp / 100}% · warranty ${p.warrantyMonths} months`}
        actions={
          vars.length > 0 && (
            <Link href={`/print/tags/${p.id}`} target="_blank" className="rounded-lg border bg-white px-3 py-2 text-sm font-medium" data-testid="price-tags">
              Print price tags (QR)
            </Link>
          )
        }
      />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-4">
          <Section title="Variants" description="Size, wood, finish and fabric options with their own SKU and price (GST-inclusive).">
            <DataTable head={["SKU", "Variant", "Options", "Price", "MRP", "Avg cost", "Mark-up", "Stock (free / reserved / display)"]}>
              {vars.map((v) => {
                const rows = st.filter((s) => s.variantId === v.id);
                return (
                  <tr key={v.id}>
                    <td className="font-mono text-xs">{v.sku}</td>
                    <td>
                      {v.name}
                      {!v.active && <span className="ml-1 text-xs text-red-600">inactive</span>}
                    </td>
                    <td className="text-xs">{Object.values(v.options).filter(Boolean).join(" · ") || "—"}</td>
                    <td className="tabular text-right">{formatINR(v.price)}</td>
                    <td className="tabular text-right text-muted-foreground">{formatINR(v.mrp)}</td>
                    <td className="tabular text-right">{formatINR(v.avgCost)}</td>
                    <td className="tabular text-right">{markupPct(v.price, v.avgCost, p.taxRateBp)}%</td>
                    <td className="text-xs">
                      {rows.length ? rows.map((r) => <span key={r.location} className="block">{r.location}: {r.onHand - r.reserved - r.display} / {r.reserved} / {r.display}</span>) : "—"}
                    </td>
                  </tr>
                );
              })}
            </DataTable>
            {canEdit && (
              <div className="mt-4 space-y-2">
                {vars.map((v) => (
                  <details key={v.id} className="rounded-lg border p-2">
                    <summary className="cursor-pointer text-sm font-medium">Edit {v.sku}</summary>
                    <VariantForm productId={p.id} v={v} />
                  </details>
                ))}
                <details className="rounded-lg border p-2" open={vars.length === 0}>
                  <summary className="cursor-pointer text-sm font-medium">Add variant</summary>
                  <VariantForm productId={p.id} sku={`${p.code}-${String(vars.length + 1).padStart(2, "0")}`} />
                </details>
              </div>
            )}
          </Section>
          <Section title="Bill of materials (per piece)" description="Used to plan material for job cards, to suggest custom prices and to check margins. Lines can apply to one variant only.">
            <BomEditor productId={p.id} materials={mats} variants={vars.map((v) => ({ id: v.id, name: v.name }))} initial={bom.map((b) => ({ materialId: b.materialId, variantId: b.variantId, qty: b.qty, wastageBp: b.wastageBp, note: b.note }))} canEdit={can(user.role, "bom.edit")} />
            {plan && (
              <p className="mt-3 rounded-lg bg-stone-50 p-2 text-sm">
                Estimated cost for {vars[0]?.name}: material {formatINR(plan.cost.material)} + labour {formatINR(plan.cost.labour)} ({plan.hours} h) + overhead {formatINR(plan.cost.overhead)} = <b>{formatINR(plan.cost.total)}</b>
              </p>
            )}
          </Section>
          <Section title="Product details">
            <ProductForm product={p} categories={cats} disabled={!canEdit} />
          </Section>
        </div>
        <aside className="space-y-4">
          <Section title="Photos">
            {p.imageIds.length === 0 && <ProductArt category={cat.slug} className="mb-3 aspect-[5/4] w-full rounded-lg" />}
            <ProductPhotos productId={p.id} imageIds={p.imageIds} canEdit={canEdit} />
          </Section>
          <Section title="On the website">
            <p className="text-sm">{p.published && p.active ? `Published at /api/v1/products/${p.slug}` : "Not published."}</p>
          </Section>
        </aside>
      </div>
    </>
  );
}

function VariantForm({ productId, v, sku }: { productId: string; sku?: string; v?: typeof productVariants.$inferSelect }) {
  return (
    <ActionForm action={saveVariantAction} className="mt-2 grid gap-2 sm:grid-cols-4" resetOnSuccess={!v}>
      <input type="hidden" name="productId" value={productId} />
      {v && <input type="hidden" name="id" value={v.id} />}
      <Field label="SKU" name="sku" defaultValue={v?.sku ?? sku} required />
      <Field label="Name" name="name" defaultValue={v?.name} required placeholder="e.g. King, Walnut" />
      <Field label="Price ₹ (incl. GST)" name="price" defaultValue={v ? String(v.price / 100) : ""} required />
      <Field label="MRP ₹" name="mrp" defaultValue={v ? String(v.mrp / 100) : ""} />
      <Field label="Size" name="size" defaultValue={v?.options.size} />
      <Field label="Wood" name="wood" defaultValue={v?.options.wood} />
      <Field label="Finish" name="finish" defaultValue={v?.options.finish} />
      <Field label="Fabric" name="fabric" defaultValue={v?.options.fabric} />
      <Field label="Colour" name="colour" defaultValue={v?.options.colour} />
      <Field label="L (in)" name="l" defaultValue={v?.dims?.l ?? ""} />
      <Field label="W (in)" name="w" defaultValue={v?.dims?.w ?? ""} />
      <Field label="H (in)" name="h" defaultValue={v?.dims?.h ?? ""} />
      <SubmitButton size="sm" className="w-fit">
        Save variant
      </SubmitButton>
    </ActionForm>
  );
}
