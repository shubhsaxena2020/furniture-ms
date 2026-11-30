import { asc } from "drizzle-orm";
import { getDb } from "@/db";
import { categories } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { PageHeader, Section } from "@/components/kit";
import { ProductForm } from "@/components/catalogue/product-form";

export const metadata = { title: "New product" };

export default async function NewProduct() {
  await requirePage("catalogue.edit");
  const db = await getDb();
  const cats = await db.select().from(categories).orderBy(asc(categories.sort));
  return (
    <>
      <PageHeader title="New product" back={{ href: "/catalogue", label: "Catalogue" }} description="After saving, add variants (size, wood, finish, fabric), photos and the bill of materials." />
      <Section>
        <ProductForm categories={cats} />
      </Section>
    </>
  );
}
