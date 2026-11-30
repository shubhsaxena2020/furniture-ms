import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { locations, materials, productVariants, products, suppliers } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { PageHeader } from "@/components/kit";
import { PurchaseComposer } from "@/components/purchase-composer";

export const metadata = { title: "New purchase" };

export default async function NewPurchase() {
  await requirePage("purchases.manage");
  const db = await getDb();
  const [sups, locs, mats, vars] = await Promise.all([
    db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(eq(suppliers.active, true)).orderBy(asc(suppliers.name)),
    db.select({ id: locations.id, name: locations.name, kind: locations.kind }).from(locations).where(eq(locations.active, true)),
    db.select().from(materials).where(eq(materials.active, true)).orderBy(asc(materials.name)),
    db.select({ v: productVariants, name: products.name, rate: products.taxRateBp, kind: products.kind }).from(productVariants).innerJoin(products, eq(products.id, productVariants.productId)).orderBy(asc(productVariants.sku)),
  ]);
  const items = [
    ...mats.map((m) => ({ id: m.id, label: `${m.name} (${m.unit})`, kind: "material" as const, cost: m.avgCost, rateBp: m.taxRateBp })),
    ...vars.filter((v) => v.kind !== "made_to_order").map((v) => ({ id: v.v.id, label: `${v.v.sku} ${v.name} (${v.v.name})`, kind: "variant" as const, cost: v.v.avgCost, rateBp: v.rate })),
  ];
  return (
    <>
      <PageHeader title="New purchase order" back={{ href: "/purchases", label: "Purchases" }} description="Receiving it later adds stock at the chosen location and updates moving-average costs." />
      <PurchaseComposer suppliers={sups} locations={locs} items={items} />
    </>
  );
}
