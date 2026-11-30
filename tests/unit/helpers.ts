import { readFileSync } from "node:fs";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import type { DB } from "@/db";
import * as s from "@/db/schema";
import { seed } from "@/db/seed";
import { clearSettingsCache } from "@/lib/settings";

/** SQL statements of every drizzle migration, in order. */
export function migrationStatements(): string[] {
  const dir = join(process.cwd(), "drizzle");
  const journal = JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };
  return journal.entries.flatMap((e) =>
    readFileSync(join(dir, `${e.tag}.sql`), "utf8")
      .split("--> statement-breakpoint")
      .map((x) => x.trim())
      .filter(Boolean),
  );
}

/** Fresh in-memory Postgres (PGlite), migrated. PGlite runs one query at a time: races are tested on real Postgres. */
export async function createTestDb(): Promise<DB> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const client = new PGlite();
  for (const st of migrationStatements()) await client.exec(st);
  clearSettingsCache();
  return drizzle(client, { schema: s }) as unknown as DB;
}

/** Migrated DB with the demo base data (catalogue, staff, opening stock; no history) and lookups. */
export async function fixture(dbIn?: DB) {
  const db = dbIn ?? (await createTestDb());
  clearSettingsCache();
  await seed(db, { days: 0 });
  const [mrd] = await db.select().from(s.branches).where(eq(s.branches.code, "MRD"));
  const [pnk] = await db.select().from(s.branches).where(eq(s.branches.code, "PNK"));
  const loc = async (code: string) => (await db.select().from(s.locations).where(eq(s.locations.code, code)))[0];
  const user = async (email: string) => (await db.select().from(s.users).where(eq(s.users.email, email)))[0];
  const owner = await user("owner@darukala.demo");
  const actor = { userId: owner.id, userName: owner.name };
  const variant = async (sku: string) => (await db.select().from(s.productVariants).where(eq(s.productVariants.sku, sku)))[0];
  const product = async (code: string) => (await db.select().from(s.products).where(eq(s.products.code, code)))[0];
  const material = async (code: string) => (await db.select().from(s.materials).where(eq(s.materials.code, code)))[0];
  const stockOf = async (locationId: string, variantId: string) => (await db.select().from(s.stock).where(and(eq(s.stock.locationId, locationId), eq(s.stock.variantId, variantId))))[0] ?? { onHand: 0, reserved: 0, display: 0 };
  const matQty = async (locationId: string, materialId: string) => Number((await db.select().from(s.materialStock).where(and(eq(s.materialStock.locationId, locationId), eq(s.materialStock.materialId, materialId))))[0]?.qty ?? 0);
  const [cust] = await db.select().from(s.customers).limit(1);
  return { db, mrd, pnk, loc, user, owner, actor, variant, product, material, stockOf, matQty, cust };
}
