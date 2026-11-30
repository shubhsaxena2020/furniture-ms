import { and, eq, inArray, ne } from "drizzle-orm";
import type { Executor } from "@/db";
import { bomLines, categories, files, materials, productVariants, products, type Dims, type ProductKind, type VariantOptions } from "@/db/schema";
import { UserError } from "@/lib/errors";
import { slugify } from "@/lib/text";
import { isUniqueViolation } from "./common";

export type ProductInput = {
  id?: string;
  code: string;
  name: string;
  categoryId: string;
  kind: ProductKind;
  description: string;
  specs: { k: string; v: string }[];
  hsn: string;
  taxRateBp: number;
  warrantyMonths: number;
  leadDays: number;
  labourHours: number;
  tags: string;
  published: boolean;
  active: boolean;
};

export async function saveProduct(db: Executor, input: ProductInput) {
  if (!/^[A-Z0-9-]{2,20}$/.test(input.code)) throw new UserError("Code: 2-20 capital letters, digits or dashes.");
  if (!/^\d{4,8}$/.test(input.hsn)) throw new UserError("HSN has 4 to 8 digits (furniture: 9401/9403/9404).");
  if (![0, 500, 1200, 1800, 2800, 4000].includes(input.taxRateBp)) throw new UserError("Choose a valid GST rate.");
  const [cat] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, input.categoryId));
  if (!cat) throw new UserError("Choose a category.");
  const vals = {
    code: input.code,
    name: input.name.trim().slice(0, 120),
    categoryId: input.categoryId,
    kind: input.kind,
    description: input.description.slice(0, 2000),
    specs: input.specs.filter((s) => s.k.trim() && s.v.trim()).slice(0, 30),
    hsn: input.hsn,
    taxRateBp: input.taxRateBp,
    warrantyMonths: input.warrantyMonths,
    leadDays: input.leadDays,
    labourHours: input.labourHours,
    tags: input.tags.slice(0, 200),
    published: input.published,
    active: input.active,
    updatedAt: new Date(),
  };
  try {
    if (input.id) {
      const [p] = await db.update(products).set(vals).where(eq(products.id, input.id)).returning();
      if (!p) throw new UserError("Product not found.");
      return p;
    }
    let slug = slugify(input.name);
    const clash = await db.select({ id: products.id }).from(products).where(eq(products.slug, slug));
    if (clash.length) slug = `${slug}-${input.code.toLowerCase()}`;
    const [p] = await db.insert(products).values({ ...vals, slug }).returning();
    return p;
  } catch (e) {
    if (isUniqueViolation(e, "products_code_uq")) throw new UserError("Another product already uses this code.");
    throw e;
  }
}

export type VariantInput = { id?: string; productId: string; sku: string; name: string; options: VariantOptions; price: number; mrp: number; dims: Dims | null; weightKg: number | null; active: boolean };

export async function saveVariant(db: Executor, input: VariantInput) {
  if (!/^[A-Z0-9-]{3,32}$/.test(input.sku)) throw new UserError("SKU: 3-32 capital letters, digits or dashes.");
  if (input.price <= 0) throw new UserError("Enter a selling price.");
  if (input.mrp && input.mrp < input.price) throw new UserError("MRP cannot be below the selling price.");
  try {
    if (input.id) {
      const [v] = await db.update(productVariants).set({ sku: input.sku, name: input.name, options: input.options, price: input.price, mrp: input.mrp || input.price, dims: input.dims, weightKg: input.weightKg, active: input.active }).where(eq(productVariants.id, input.id)).returning();
      await db.update(products).set({ updatedAt: new Date() }).where(eq(products.id, input.productId));
      return v;
    }
    const [v] = await db.insert(productVariants).values({ productId: input.productId, sku: input.sku, name: input.name, options: input.options, price: input.price, mrp: input.mrp || input.price, dims: input.dims, weightKg: input.weightKg, active: input.active }).returning();
    await db.update(products).set({ updatedAt: new Date() }).where(eq(products.id, input.productId));
    return v;
  } catch (e) {
    if (isUniqueViolation(e, "variants_sku_uq")) throw new UserError("Another variant already uses this SKU.");
    throw e;
  }
}

/** Replaces a product's BOM (all lines at once, validated). */
export async function saveBom(db: Executor, input: { productId: string; lines: { materialId: string; variantId: string | null; qty: number; wastageBp: number; note?: string }[] }) {
  const mats = input.lines.length ? await db.select({ id: materials.id }).from(materials).where(inArray(materials.id, input.lines.map((l) => l.materialId))) : [];
  const vars = await db.select({ id: productVariants.id }).from(productVariants).where(eq(productVariants.productId, input.productId));
  for (const l of input.lines) {
    if (!mats.some((m) => m.id === l.materialId)) throw new UserError("Unknown material in the BOM.");
    if (l.variantId && !vars.some((v) => v.id === l.variantId)) throw new UserError("A BOM line points at another product's variant.");
    if (!(l.qty > 0) || l.qty > 10000) throw new UserError("BOM quantities must be positive.");
    if (l.wastageBp < 0 || l.wastageBp > 5000) throw new UserError("Wastage must be 0-50%.");
  }
  await db.transaction(async (tx) => {
    await tx.delete(bomLines).where(eq(bomLines.productId, input.productId));
    if (input.lines.length) await tx.insert(bomLines).values(input.lines.map((l) => ({ productId: input.productId, variantId: l.variantId, materialId: l.materialId, qty: l.qty, wastageBp: l.wastageBp, note: l.note ?? "" })));
  });
}

const MAGIC: [string, number[]][] = [
  ["image/jpeg", [0xff, 0xd8, 0xff]],
  ["image/png", [0x89, 0x50, 0x4e, 0x47]],
  ["image/webp", [0x52, 0x49, 0x46, 0x46]],
];

/** Stores a small image (already downscaled in the browser). Type is checked by magic bytes, not the file name. */
export async function saveImage(db: Executor, input: { bytes: Buffer; kind: "product" | "pod_photo" | "signature" | "ticket" | "exchange" | "job"; refType: string; refId: string; userId: string | null }) {
  if (input.bytes.length > 400 * 1024) throw new UserError("Image is too large (max 400 KB after compression).");
  const mime = MAGIC.find(([, sig]) => sig.every((b, i) => input.bytes[i] === b))?.[0];
  if (!mime) throw new UserError("Only JPEG, PNG or WebP images are accepted.");
  const [f] = await db.insert(files).values({ kind: input.kind, mime, bytes: input.bytes, size: input.bytes.length, refType: input.refType, refId: input.refId, createdBy: input.userId }).returning({ id: files.id });
  return f.id;
}

export async function addProductImage(db: Executor, input: { productId: string; fileId: string }) {
  const [p] = await db.select({ imageIds: products.imageIds }).from(products).where(eq(products.id, input.productId));
  if (!p) throw new UserError("Product not found.");
  if (p.imageIds.length >= 8) throw new UserError("A product can have up to 8 photos.");
  await db.update(products).set({ imageIds: [...p.imageIds, input.fileId], updatedAt: new Date() }).where(eq(products.id, input.productId));
}

export async function removeProductImage(db: Executor, input: { productId: string; fileId: string }) {
  const [p] = await db.select({ imageIds: products.imageIds }).from(products).where(eq(products.id, input.productId));
  if (!p) throw new UserError("Product not found.");
  await db.update(products).set({ imageIds: p.imageIds.filter((x) => x !== input.fileId), updatedAt: new Date() }).where(eq(products.id, input.productId));
  await db.delete(files).where(and(eq(files.id, input.fileId), eq(files.kind, "product")));
}

export async function saveCategory(db: Executor, input: { id?: string; name: string; hsn: string; taxRateBp: number; warrantyMonths: number; sort: number }) {
  const slug = slugify(input.name);
  const clash = await db.select({ id: categories.id }).from(categories).where(and(eq(categories.slug, slug), input.id ? ne(categories.id, input.id) : undefined));
  if (clash.length) throw new UserError("A category with this name exists.");
  if (input.id) await db.update(categories).set({ name: input.name, slug, hsn: input.hsn, taxRateBp: input.taxRateBp, warrantyMonths: input.warrantyMonths, sort: input.sort }).where(eq(categories.id, input.id));
  else await db.insert(categories).values({ name: input.name, slug, hsn: input.hsn, taxRateBp: input.taxRateBp, warrantyMonths: input.warrantyMonths, sort: input.sort });
}
