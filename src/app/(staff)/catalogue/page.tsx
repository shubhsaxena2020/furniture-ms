import Link from "next/link";
import { and, asc, eq, ilike, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { categories, productVariants, products } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { KIND_LABEL, PageHeader, Pill, Section, TabLinks } from "@/components/kit";
import { ProductArt } from "@/components/product-art";

export const metadata = { title: "Catalogue" };

export default async function Catalogue({ searchParams }: { searchParams: Promise<{ cat?: string; q?: string }> }) {
  const user = await requirePage("catalogue.view");
  const sp = await searchParams;
  const db = await getDb();
  const cats = await db.select().from(categories).orderBy(asc(categories.sort));
  const cat = cats.find((c) => c.slug === sp.cat);
  const term = (sp.q ?? "").trim().slice(0, 40);
  const rows = await db
    .select({
      p: products,
      slug: categories.slug,
      min: sql<number>`min(${productVariants.price})::bigint`,
      variants: sql<number>`count(${productVariants.id})::int`,
      free: sql<number>`coalesce((SELECT sum(s.on_hand - s.reserved - s.display) FROM stock s JOIN product_variants v2 ON v2.id = s.variant_id WHERE v2.product_id = ${products.id}),0)::int`,
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(productVariants, eq(productVariants.productId, products.id))
    .where(and(cat ? eq(products.categoryId, cat.id) : undefined, term ? or(ilike(products.name, `%${term}%`), ilike(products.code, `%${term}%`), ilike(products.tags, `%${term}%`)) : undefined))
    .groupBy(products.id, categories.slug)
    .orderBy(asc(products.code));
  return (
    <>
      <PageHeader
        title="Catalogue"
        description={`${rows.length} products${cat ? ` in ${cat.name}` : ""}. Published products are available to the website through the API.`}
        actions={
          can(user.role, "catalogue.edit") && (
            <Link href="/catalogue/new" className="rounded-lg bg-[var(--brand)] px-3 py-2 text-sm font-medium text-white">
              New product
            </Link>
          )
        }
      />
      <TabLinks active={cat?.slug ?? "all"} tabs={[{ key: "all", label: "All", href: "/catalogue" }, ...cats.map((c) => ({ key: c.slug, label: c.name, href: `/catalogue?cat=${c.slug}` }))]} />
      <form className="mb-3">
        {cat && <input type="hidden" name="cat" value={cat.slug} />}
        <input name="q" defaultValue={term} placeholder="Search name, code or tag" className="h-9 w-full max-w-sm rounded-lg border bg-white px-3 text-sm" aria-label="Search products" />
      </form>
      <Section bodyClassName="p-3">
        <ul className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(210px,1fr))]">
          {rows.map((r) => (
            <li key={r.p.id}>
              <Link href={`/catalogue/${r.p.id}`} className="block overflow-hidden rounded-lg border bg-white transition hover:shadow-sm" data-testid="product-card">
                {r.p.imageIds[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/v1/images/${r.p.imageIds[0]}`} alt={r.p.name} className="aspect-[5/4] w-full object-cover" loading="lazy" />
                ) : (
                  <ProductArt category={r.slug} className="aspect-[5/4] w-full" />
                )}
                <div className="p-2.5">
                  <p className="truncate text-sm font-medium">{r.p.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {r.p.code} · {Number(r.variants)} variant{Number(r.variants) === 1 ? "" : "s"}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between gap-1">
                    <span className="tabular text-sm font-semibold">from {formatINR(Number(r.min ?? 0))}</span>
                    <Pill className={r.p.kind === "made_to_order" ? "bg-violet-50 text-violet-700" : Number(r.free) > 0 ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}>
                      {r.p.kind === "made_to_order" ? KIND_LABEL.made_to_order : `${Number(r.free)} free`}
                    </Pill>
                  </div>
                  {!r.p.published && <p className="mt-1 text-xs text-amber-700">Not on website</p>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
