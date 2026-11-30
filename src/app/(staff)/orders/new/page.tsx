import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { customers } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { opBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";
import { PageHeader } from "@/components/kit";
import { Composer } from "@/components/sales/composer";
import { branchState, composerVariants } from "@/server/views";

export const metadata = { title: "New order" };

export default async function NewOrder({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  const user = await requirePage("orders.create");
  const sp = await searchParams;
  const db = await getDb();
  const [variants, { lists, billing, sales }, state] = await Promise.all([composerVariants(db), getSettings(db, ["lists", "billing", "sales"]), branchState(db, await opBranch(db, user))]);
  let customer = null;
  if (sp.customer && /^[0-9a-f-]{36}$/.test(sp.customer)) {
    const [c] = await db.select().from(customers).where(eq(customers.id, sp.customer));
    if (c) customer = { id: c.id, name: c.name, phone: c.phone, address: [c.address, c.city].filter(Boolean).join(", "), stateCode: c.stateCode, gstin: c.gstin };
  }
  return (
    <>
      <PageHeader title="New sales order" back={{ href: "/orders", label: "Orders" }} description="Stock lines are reserved immediately (the last unit cannot be sold twice). Made-to-order lines open a workshop job card." />
      <Composer
        mode="order"
        variants={variants}
        lists={lists}
        defaultPriceMode={billing.defaultPriceMode}
        maxDiscountPct={can(user.role, "quotes.discount_unlimited") ? null : sales.maxDiscountPctSales}
        branchState={state}
        canAdvise={can(user.role, "ai.price")}
        initial={{ customer }}
      />
    </>
  );
}
