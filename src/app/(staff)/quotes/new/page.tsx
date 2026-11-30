import { asc, eq } from "drizzle-orm";
import { getDb } from "@/db";
import { customers, leads, quoteLines, quotes } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { opBranch } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";
import { PageHeader } from "@/components/kit";
import { Composer } from "@/components/sales/composer";
import { branchState, composerVariants } from "@/server/views";

export const metadata = { title: "New quotation" };

export default async function NewQuote({ searchParams }: { searchParams: Promise<{ lead?: string; customer?: string; revise?: string }> }) {
  const user = await requirePage("quotes.manage");
  const sp = await searchParams;
  const db = await getDb();
  const uuid = /^[0-9a-f-]{36}$/;
  const [variants, { lists, billing, sales }, state] = await Promise.all([composerVariants(db), getSettings(db, ["lists", "billing", "sales"]), branchState(db, await opBranch(db, user))]);
  let customer = null;
  let leadId: string | null = null;
  let initialLines;
  let reviseOf: string | undefined;
  let priceMode: "inclusive" | "exclusive" | undefined;
  let notes: string | undefined;
  let customerId = sp.customer && uuid.test(sp.customer) ? sp.customer : null;
  if (sp.lead && uuid.test(sp.lead)) {
    const [l] = await db.select().from(leads).where(eq(leads.id, sp.lead));
    if (l) {
      leadId = l.id;
      customerId = l.customerId ?? customerId;
      if (!l.customerId) customer = null;
    }
  }
  if (sp.revise && uuid.test(sp.revise)) {
    const [q] = await db.select().from(quotes).where(eq(quotes.id, sp.revise));
    if (q) {
      reviseOf = q.id;
      customerId = q.customerId;
      leadId = q.leadId;
      priceMode = q.priceMode;
      notes = q.notes;
      const ql = await db.select().from(quoteLines).where(eq(quoteLines.quoteId, q.id)).orderBy(asc(quoteLines.sort));
      initialLines = ql.map((l) => ({
        kind: l.kind,
        variantId: l.variantId,
        productId: l.productId,
        description: l.description,
        qty: l.qty,
        unit: String(l.unitPrice / 100),
        disc: l.discount ? String(l.discount / 100) : "",
        locationId: "",
        fromDisplay: false,
        rateBp: l.taxRateBp,
        specs: { l: l.specs.l ? String(l.specs.l) : undefined, w: l.specs.w ? String(l.specs.w) : undefined, h: l.specs.h ? String(l.specs.h) : undefined, wood: l.specs.wood, finish: l.specs.finish, fabric: l.specs.fabric, notes: l.specs.notes },
      }));
    }
  }
  if (customerId) {
    const [c] = await db.select().from(customers).where(eq(customers.id, customerId));
    if (c) customer = { id: c.id, name: c.name, phone: c.phone, address: [c.address, c.city].filter(Boolean).join(", "), stateCode: c.stateCode, gstin: c.gstin };
  }
  return (
    <>
      <PageHeader title={reviseOf ? "Revise quotation" : "New quotation"} back={{ href: "/quotes", label: "Quotations" }} description="Stock items, made-to-order pieces (with sizes, wood, finish, fabric) and service charges. GST is worked out per item (HSN-wise)." />
      <Composer
        mode="quote"
        variants={variants}
        lists={lists}
        defaultPriceMode={billing.defaultPriceMode}
        maxDiscountPct={can(user.role, "quotes.discount_unlimited") ? null : sales.maxDiscountPctSales}
        branchState={state}
        canAdvise={can(user.role, "ai.price")}
        initial={{ customer, leadId, reviseOf, lines: initialLines, priceMode, notes }}
      />
    </>
  );
}
