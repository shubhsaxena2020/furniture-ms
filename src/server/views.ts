import { and, asc, eq, inArray } from "drizzle-orm";
import type { Executor } from "@/db";
import { branches, categories, locations, productVariants, products, stock, users } from "@/db/schema";
import type { VariantOpt } from "@/components/sales/composer";

/** Catalogue + free stock per sellable location for the quote/order composer. */
export async function composerVariants(db: Executor): Promise<VariantOpt[]> {
  const [vs, st] = await Promise.all([
    db
      .select({ v: productVariants, pName: products.name, kind: products.kind, rate: products.taxRateBp, cat: categories.name })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .innerJoin(categories, eq(categories.id, products.categoryId))
      .where(and(eq(productVariants.active, true), eq(products.active, true)))
      .orderBy(asc(products.code), asc(productVariants.sku)),
    db
      .select({ variantId: stock.variantId, locationId: stock.locationId, location: locations.name, onHand: stock.onHand, reserved: stock.reserved, display: stock.display })
      .from(stock)
      .innerJoin(locations, eq(locations.id, stock.locationId))
      .where(and(eq(locations.sellable, true), eq(locations.active, true))),
  ]);
  const byV = new Map<string, VariantOpt["stock"]>();
  for (const s of st) byV.set(s.variantId, [...(byV.get(s.variantId) ?? []), { locationId: s.locationId, location: s.location, free: s.onHand - s.reserved - s.display, display: s.display }]);
  return vs.map((r) => ({
    id: r.v.id,
    productId: r.v.productId,
    sku: r.v.sku,
    label: `${r.pName} (${r.v.name})`,
    category: r.cat,
    kind: r.kind,
    price: r.v.price,
    rateBp: r.rate,
    dims: r.v.dims ? { l: r.v.dims.l, w: r.v.dims.w, h: r.v.dims.h } : null,
    stock: byV.get(r.v.id) ?? [],
  }));
}

export async function branchState(db: Executor, branchId: string) {
  const [b] = await db.select({ stateCode: branches.stateCode }).from(branches).where(eq(branches.id, branchId));
  return b?.stateCode ?? "09";
}

export async function staffByRole(db: Executor, roles: ("owner" | "sales" | "workshop" | "carpenter" | "delivery" | "accounts" | "inventory")[]) {
  return db.select({ id: users.id, name: users.name, role: users.role }).from(users).where(and(eq(users.active, true), inArray(users.role, roles))).orderBy(asc(users.name));
}

export async function allLocations(db: Executor) {
  return db.select().from(locations).where(eq(locations.active, true)).orderBy(asc(locations.code));
}
