import Link from "next/link";
import { and, asc, desc, eq, gt, ilike, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "@/db";
import { categories, locations, productVariants, products, stock, stockMoves, transferLines, transfers, users, materials } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { formatINR, formatINRCompact } from "@/lib/money";
import { fmtDateTime } from "@/lib/time";
import { ActionForm, Field, InlineAction, SelectField, SubmitButton } from "@/components/form";
import { DataTable, PageHeader, Section, StatCard, StatusBadge, TabLinks } from "@/components/kit";
import { adjustStockAction, displayAction, receiveTransferAction, transferAction } from "@/actions/ops";
import { ageBuckets, stockAgeing } from "@/server/stats";

export const metadata = { title: "Stock" };

export default async function StockPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; loc?: string }> }) {
  const user = await requirePage("stock.view");
  const sp = await searchParams;
  const tab = sp.tab ?? "stock";
  const db = await getDb();
  const locs = await db.select().from(locations).where(eq(locations.active, true)).orderBy(asc(locations.code));
  const manage = can(user.role, "stock.manage");
  return (
    <>
      <PageHeader title="Stock & transfers" description="Finished goods by location: showroom floor, back store and godown. Free = on hand − reserved for orders − display pieces." />
      <TabLinks
        active={tab}
        tabs={[
          { key: "stock", label: "By location", href: "/stock" },
          { key: "ageing", label: "Ageing", href: "/stock?tab=ageing" },
          { key: "transfers", label: "Transfers", href: "/stock?tab=transfers" },
          { key: "moves", label: "Movements", href: "/stock?tab=moves" },
        ]}
      />
      {tab === "stock" && <ByLocation q={sp.q ?? ""} loc={sp.loc ?? ""} locs={locs} manage={manage} />}
      {tab === "ageing" && <Ageing />}
      {tab === "transfers" && <Transfers locs={locs} manage={manage} />}
      {tab === "moves" && <Moves />}
    </>
  );
}

async function ByLocation({ q, loc, locs, manage }: { q: string; loc: string; locs: (typeof locations.$inferSelect)[]; manage: boolean }) {
  const db = await getDb();
  const term = q.trim().slice(0, 40);
  const l = locs.find((x) => x.id === loc);
  const rows = await db
    .select({ s: stock, sku: productVariants.sku, vname: productVariants.name, pname: products.name, pid: products.id, cat: categories.name, location: locations.name, kind: locations.kind, cost: productVariants.avgCost })
    .from(stock)
    .innerJoin(productVariants, eq(productVariants.id, stock.variantId))
    .innerJoin(products, eq(products.id, productVariants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .innerJoin(locations, eq(locations.id, stock.locationId))
    .where(and(gt(stock.onHand, 0), l ? eq(stock.locationId, l.id) : undefined, term ? or(ilike(products.name, `%${term}%`), ilike(productVariants.sku, `%${term}%`), ilike(categories.name, `%${term}%`)) : undefined))
    .orderBy(asc(productVariants.sku), asc(locations.code))
    .limit(300);
  const value = rows.reduce((s, r) => s + r.s.onHand * r.cost, 0);
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Units on hand" value={rows.reduce((s, r) => s + r.s.onHand, 0)} />
        <StatCard label="Reserved for orders" value={rows.reduce((s, r) => s + r.s.reserved, 0)} />
        <StatCard label="Display pieces" value={rows.reduce((s, r) => s + r.s.display, 0)} />
        <StatCard label="Stock value (cost)" value={formatINRCompact(value)} />
      </div>
      <Section>
        <form className="mb-3 flex flex-wrap gap-2">
          <input name="q" defaultValue={term} placeholder="Product, SKU or category" className="h-9 w-full max-w-xs rounded-lg border px-3 text-sm" aria-label="Search stock" />
          <select name="loc" defaultValue={loc} className="h-9 rounded-lg border px-2 text-sm" aria-label="Location">
            <option value="">All locations</option>
            {locs.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          <button className="h-9 rounded-lg border bg-white px-3 text-sm">Show</button>
        </form>
        <DataTable head={["SKU", "Product", "Location", "On hand", "Reserved", "Display", "Free", manage ? "Adjust" : ""]}>
          {rows.map((r) => (
            <tr key={`${r.s.locationId}-${r.s.variantId}`} data-testid="stock-row">
              <td className="font-mono text-xs">{r.sku}</td>
              <td>
                <Link href={`/catalogue/${r.pid}`} className="hover:underline">
                  {r.pname}
                </Link>
                <span className="block text-xs text-muted-foreground">
                  {r.vname} · {r.cat}
                </span>
              </td>
              <td className="text-xs">{r.location}</td>
              <td className="tabular text-right">{r.s.onHand}</td>
              <td className="tabular text-right">{r.s.reserved}</td>
              <td className="tabular text-right">{r.s.display}</td>
              <td className={`tabular text-right font-medium ${r.s.onHand - r.s.reserved - r.s.display <= 0 ? "text-amber-700" : ""}`}>{r.s.onHand - r.s.reserved - r.s.display}</td>
              <td>
                {manage && (
                  <details>
                    <summary className="min-h-6 cursor-pointer text-xs underline">Change</summary>
                    <div className="mt-2 grid min-w-[240px] gap-2">
                      <ActionForm action={adjustStockAction} className="grid gap-1.5">
                        <input type="hidden" name="locationId" value={r.s.locationId} />
                        <input type="hidden" name="variantId" value={r.s.variantId} />
                        <Field label="Add (+) / remove (−) units" name="delta" type="number" required />
                        <Field label="Reason" name="reason" placeholder="Count correction, damaged…" required />
                        <SubmitButton size="sm" className="w-fit">
                          Adjust
                        </SubmitButton>
                      </ActionForm>
                      {r.kind === "showroom" && (
                        <ActionForm action={displayAction} className="grid gap-1.5 border-t pt-2">
                          <input type="hidden" name="locationId" value={r.s.locationId} />
                          <input type="hidden" name="variantId" value={r.s.variantId} />
                          <Field label="Display pieces here" name="display" type="number" min={0} defaultValue={r.s.display} />
                          <SubmitButton size="sm" variant="outline" className="w-fit">
                            Set display
                          </SubmitButton>
                        </ActionForm>
                      )}
                    </div>
                  </details>
                )}
              </td>
            </tr>
          ))}
        </DataTable>
      </Section>
    </>
  );
}

async function Ageing() {
  const db = await getDb();
  const rows = (await stockAgeing(db)).sort((a, b) => b.ageDays - a.ageDays);
  const b = ageBuckets(rows);
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {b.map((x) => (
          <StatCard key={x.label} label={x.label} value={formatINRCompact(x.value)} sub={`${x.units} units`} tone={x.max === Infinity && x.value > 0 ? "bad" : x.max === 180 && x.value > 0 ? "warn" : "default"} />
        ))}
      </div>
      <Section description="Age of the oldest unit still in stock (first in, first out). See AI → Dead stock for suggested markdowns.">
        <DataTable head={["Product", "Location", "On hand", "Display", "Oldest unit", "Last sale", "Sold 90 d", "Value (cost)"]}>
          {rows.slice(0, 200).map((r) => (
            <tr key={`${r.locationId}-${r.variantId}`}>
              <td>
                {r.name}
                <span className="block text-xs text-muted-foreground">{r.sku}</span>
              </td>
              <td className="text-xs">{r.location}</td>
              <td className="tabular text-right">{r.onHand}</td>
              <td className="tabular text-right">{r.display}</td>
              <td className={`tabular text-right ${r.ageDays > 180 ? "font-medium text-red-600" : r.ageDays > 90 ? "text-amber-700" : ""}`}>{r.ageDays} d</td>
              <td className="tabular text-right">{r.daysSinceSale == null ? "never" : `${r.daysSinceSale} d ago`}</td>
              <td className="tabular text-right">{r.sold90}</td>
              <td className="tabular text-right">{formatINR(r.value)}</td>
            </tr>
          ))}
        </DataTable>
      </Section>
    </>
  );
}

async function Transfers({ locs, manage }: { locs: (typeof locations.$inferSelect)[]; manage: boolean }) {
  const db = await getDb();
  const from = alias(locations, "from_loc");
  const to = alias(locations, "to_loc");
  const [rows, mats] = await Promise.all([
    db.select({ t: transfers, from: from.name, to: to.name }).from(transfers).innerJoin(from, eq(from.id, transfers.fromLocationId)).innerJoin(to, eq(to.id, transfers.toLocationId)).orderBy(desc(transfers.createdAt)).limit(50),
    db.select({ id: materials.id, name: materials.name, unit: materials.unit }).from(materials).orderBy(asc(materials.name)),
  ]);
  const lines = rows.length ? await db.select({ l: transferLines, sku: productVariants.sku, mat: materials.name }).from(transferLines).leftJoin(productVariants, eq(productVariants.id, transferLines.variantId)).leftJoin(materials, eq(materials.id, transferLines.materialId)) : [];
  const allVars = await db.select({ id: productVariants.id, sku: productVariants.sku, name: products.name, v: productVariants.name }).from(productVariants).innerJoin(products, eq(products.id, productVariants.productId)).orderBy(asc(productVariants.sku));
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <Section>
        <DataTable head={["Transfer", "From → to", "Items", "Sent", "Status", ""]}>
          {rows.map(({ t, from: f, to: tt }) => (
            <tr key={t.id}>
              <td className="font-medium">{t.number}</td>
              <td className="text-xs">
                {f} → {tt}
              </td>
              <td className="text-xs">
                {lines
                  .filter((x) => x.l.transferId === t.id)
                  .map((x) => `${x.sku ?? x.mat} × ${x.l.qty}${x.l.display ? " (display)" : ""}`)
                  .join(", ")}
              </td>
              <td className="text-xs">{fmtDateTime(t.createdAt)}</td>
              <td>
                <StatusBadge status={t.status} />
              </td>
              <td>{manage && t.status === "in_transit" && <InlineAction action={receiveTransferAction} fields={{ id: t.id }} label="Receive" />}</td>
            </tr>
          ))}
        </DataTable>
      </Section>
      {manage && (
        <Section title="Send stock to another location">
          <ActionForm action={transferAction} className="grid gap-3" resetOnSuccess>
            <SelectField label="From" name="from" options={locs.map((l) => ({ value: l.id, label: l.name }))} />
            <SelectField label="To" name="to" defaultValue={locs[0]?.id} options={locs.map((l) => ({ value: l.id, label: l.name }))} />
            <SelectField label="Product" name="variantId" options={[{ value: "", label: "— (or choose a material)" }, ...allVars.map((v) => ({ value: v.id, label: `${v.sku} ${v.name} (${v.v})` }))]} />
            <SelectField label="Raw material" name="materialId" options={[{ value: "", label: "—" }, ...mats.map((m) => ({ value: m.id, label: `${m.name} (${m.unit})` }))]} />
            <Field label="Quantity" name="qty" type="number" step="any" min="0" required />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="display" /> Put on display at the destination
            </label>
            <Field label="Note" name="note" />
            <SubmitButton data-testid="send-transfer">Send</SubmitButton>
          </ActionForm>
        </Section>
      )}
    </div>
  );
}

async function Moves() {
  const db = await getDb();
  const rows = await db
    .select({ m: stockMoves, sku: productVariants.sku, location: locations.name, by: users.name })
    .from(stockMoves)
    .innerJoin(productVariants, eq(productVariants.id, stockMoves.variantId))
    .innerJoin(locations, eq(locations.id, stockMoves.locationId))
    .leftJoin(users, eq(users.id, stockMoves.by))
    .orderBy(desc(stockMoves.at))
    .limit(150);
  return (
    <Section>
      <DataTable head={["When", "SKU", "Location", "Change", "Type", "Unit cost", "Note", "By"]}>
        {rows.map(({ m, sku, location, by }) => (
          <tr key={m.id}>
            <td className="text-xs whitespace-nowrap">{fmtDateTime(m.at)}</td>
            <td className="font-mono text-xs">{sku}</td>
            <td className="text-xs">{location}</td>
            <td className={`tabular text-right ${m.qty < 0 ? "text-red-700" : "text-emerald-700"}`}>{m.qty > 0 ? `+${m.qty}` : m.qty}</td>
            <td className="text-xs">{m.kind.replace("_", " ")}</td>
            <td className="tabular text-right">{m.unitCost ? formatINR(m.unitCost) : "—"}</td>
            <td className="max-w-[200px] text-xs">{m.note}</td>
            <td className="text-xs">{by ?? ""}</td>
          </tr>
        ))}
      </DataTable>
    </Section>
  );
}
