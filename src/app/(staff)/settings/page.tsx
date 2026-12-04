import { asc } from "drizzle-orm";
import { getDb } from "@/db";
import { branches, categories, locations, vehicles } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { getSettings, type SettingKey } from "@/lib/settings";
import { ActionForm, Field, SubmitButton } from "@/components/form";
import { DataTable, PageHeader, Section, TabLinks } from "@/components/kit";
import { SettingsSection, type Meta } from "@/components/settings-section";
import { resetSettingsAction, saveCategoryAction, saveVehicleAction } from "@/actions/admin";

export const metadata = { title: "Settings" };

const META: Meta = {
  name: { label: "Business name" },
  shortName: { label: "Short name (sidebar)" },
  tagline: { label: "Tagline" },
  legalName: { label: "Legal name (printed on invoices)" },
  primaryColor: { label: "Brand colour", kind: "color" },
  accentColor: { label: "Accent colour", kind: "color" },
  phone: { label: "Phone" },
  email: { label: "Email" },
  website: { label: "Website" },
  gstScheme: { label: "GST scheme", kind: "select", options: ["regular", "composition"], hint: "Composition dealers issue a bill of supply without GST." },
  defaultPriceMode: { label: "Default price mode", kind: "select", options: ["inclusive", "exclusive"], hint: "inclusive = MRP style (GST included)." },
  roundOff: { label: "Round invoice totals to the rupee" },
  upiPayeeName: { label: "UPI payee name" },
  upiId: { label: "UPI ID (branches can override)" },
  invoiceTerms: { label: "Invoice terms", kind: "textarea" },
  bankDetails: { label: "Bank details (printed)" },
  quoteValidityDays: { label: "Quotation valid for (days)" },
  maxDiscountPctSales: { label: "Max discount sales staff can give (%)" },
  minAdvancePctCustom: { label: "Suggested advance for made-to-order (%)" },
  minAdvancePctStock: { label: "Suggested advance for stock items (%)" },
  quoteTerms: { label: "Quotation terms", kind: "textarea" },
  commissionBasis: { label: "Commission basis", kind: "select", options: ["delivered", "paid"] },
  stages: { label: "Workshop stages [{id, name, days}] (order matters; last = ready)", kind: "json" },
  defaultLabourRate: { label: "Default labour rate ₹/hour", kind: "rupees" },
  overheadPct: { label: "Workshop overhead % on material + labour" },
  allowNegativeMaterial: { label: "Allow issuing material that is not in stock (negative stock)" },
  slots: { label: "Delivery time slots (HH:MM-HH:MM, one per line)", kind: "lines" },
  ewayThreshold: { label: "E-way bill needed above ₹", kind: "rupees", hint: "₹50,000 in Uttar Pradesh (Rule 138)." },
  requireEway: { label: "Block dispatch without an e-way bill when needed" },
  requireFullPayment: { label: "Block dispatch until fully paid (or set to collect)" },
  maxStopsPerVehicle: { label: "Max stops per vehicle per day" },
  marginRules: { label: "Margin rules [{category slug or *, targetPct, floorPct}] (mark-up on cost)", kind: "json" },
  markdownLadder: { label: "Dead-stock markdown ladder [{days, pct}]", kind: "json" },
  displayExtraPct: { label: "Extra discount on display pieces (%)" },
  deadStockDays: { label: "Dead stock after (days without a sale)" },
  monthIndex: { label: "Seasonal priors Jan…Dec (1 = average)", kind: "json" },
  festivals: { label: "Festival & wedding calendar [{name, month, note}]", kind: "json" },
  partners: { label: "Finance partners [{name, subventionBp, tenures}]", kind: "json" },
  issueTypes: { label: "Service issue types", kind: "lines" },
  lostReasons: { label: "Lead lost reasons", kind: "lines" },
  cancelReasons: { label: "Order cancel reasons", kind: "lines" },
  woods: { label: "Woods / boards", kind: "lines" },
  finishes: { label: "Finishes", kind: "lines" },
  fabrics: { label: "Fabrics", kind: "lines" },
  holdReasons: { label: "Job card hold reasons", kind: "lines" },
  followUp: { label: "Lead follow-up ({name} {brand} {staff} {interest})", kind: "textarea" },
  quoteShare: { label: "Quotation share ({name} {brand} {number} {amount} {valid} {link})", kind: "textarea" },
  invoiceShare: { label: "Invoice share ({name} {brand} {number} {amount} {link})", kind: "textarea" },
  deliveryScheduled: { label: "Delivery scheduled ({name} {brand} {number} {date} {slot})", kind: "textarea" },
  paymentReminder: { label: "Payment reminder ({name} {brand} {amount} {number} {upi})", kind: "textarea" },
  serviceUpdate: { label: "Service update ({name} {brand} {number} {status} {note})", kind: "textarea" },
  webhookUrl: { label: "Webhook URL for the website (https://…)", hint: "Receives order.status_changed and delivery events, signed with X-Signature." },
  publishZeroStock: { label: "Show products with zero stock on the website (as made to order / out of stock)" },
  enabled: { label: "AI features on" },
};

const SECTIONS: { key: SettingKey; label: string }[] = [
  { key: "brand", label: "Brand" },
  { key: "billing", label: "Billing & GST" },
  { key: "sales", label: "Sales" },
  { key: "workshop", label: "Workshop" },
  { key: "delivery", label: "Delivery" },
  { key: "pricing", label: "Pricing & markdowns" },
  { key: "seasons", label: "Seasons" },
  { key: "finance", label: "EMI partners" },
  { key: "lists", label: "Lists" },
  { key: "templates", label: "WhatsApp templates" },
  { key: "api", label: "Website API" },
  { key: "ai", label: "AI" },
];

export default async function Settings({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requirePage("settings.manage");
  const tab = (await searchParams).tab ?? "brand";
  const db = await getDb();
  const all = await getSettings(db, SECTIONS.map((s) => s.key));
  const tabs = [...SECTIONS.map((s) => ({ key: s.key as string, label: s.label, href: `/settings?tab=${s.key}` })), { key: "catalogue", label: "Categories & GST", href: "/settings?tab=catalogue" }, { key: "places", label: "Branches & vehicles", href: "/settings?tab=places" }];
  const sec = SECTIONS.find((s) => s.key === tab);
  return (
    <>
      <PageHeader title="Settings" description="Everything business-specific is configurable here: one build can run any furniture business." />
      <TabLinks active={tab} tabs={tabs} />
      {sec && (
        <Section title={sec.label} className="max-w-3xl">
          <SettingsSection k={sec.key} value={all[sec.key] as Record<string, unknown>} meta={META} />
          <ActionForm action={resetSettingsAction} className="mt-4 border-t pt-3">
            <input type="hidden" name="key" value={sec.key} />
            <SubmitButton variant="ghost" size="sm">
              Restore defaults for this section
            </SubmitButton>
          </ActionForm>
        </Section>
      )}
      {tab === "catalogue" && <CategoriesTab />}
      {tab === "places" && <PlacesTab />}
    </>
  );
}

async function CategoriesTab() {
  const db = await getDb();
  const cats = await db.select().from(categories).orderBy(asc(categories.sort));
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
      <Section title="Categories" description="Default HSN, GST rate and warranty for new products. GST 2.0 (22 Sep 2025): 18% for most furniture (9401/9403) and mattresses (9404); 5% for furniture wholly of bamboo, cane or rattan.">
        <DataTable head={["Category", "HSN", "GST", "Warranty", ""]}>
          {cats.map((c) => (
            <tr key={c.id}>
              <td>{c.name}</td>
              <td>{c.hsn}</td>
              <td>{c.taxRateBp / 100}%</td>
              <td>{c.warrantyMonths} months</td>
              <td>
                <details>
                  <summary className="min-h-6 cursor-pointer text-xs underline">Edit</summary>
                  <ActionForm action={saveCategoryAction} className="mt-2 grid min-w-[200px] gap-1.5">
                    <input type="hidden" name="id" value={c.id} />
                    <Field label="Name" name="name" defaultValue={c.name} />
                    <Field label="HSN" name="hsn" defaultValue={c.hsn} />
                    <Field label="GST (basis points, 1800 = 18%)" name="taxRateBp" defaultValue={c.taxRateBp} />
                    <Field label="Warranty months" name="warrantyMonths" defaultValue={c.warrantyMonths} />
                    <Field label="Sort" name="sort" defaultValue={c.sort} />
                    <SubmitButton size="sm">Save</SubmitButton>
                  </ActionForm>
                </details>
              </td>
            </tr>
          ))}
        </DataTable>
      </Section>
      <Section title="Add category">
        <ActionForm action={saveCategoryAction} className="grid gap-2" resetOnSuccess>
          <Field label="Name" name="name" required />
          <Field label="HSN" name="hsn" defaultValue="9403" />
          <Field label="GST (basis points)" name="taxRateBp" defaultValue="1800" />
          <Field label="Warranty months" name="warrantyMonths" defaultValue="12" />
          <Field label="Sort" name="sort" defaultValue="10" />
          <SubmitButton>Add</SubmitButton>
        </ActionForm>
      </Section>
    </div>
  );
}

async function PlacesTab() {
  const db = await getDb();
  const [brs, locs, vans] = await Promise.all([db.select().from(branches), db.select().from(locations).orderBy(asc(locations.code)), db.select().from(vehicles)]);
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Section title="Branches" description="GSTIN, invoice prefix and UPI ID per branch (edit in the database for now; ask your developer).">
        <DataTable head={["Code", "Branch", "Type", "GSTIN", "Invoice prefix", "UPI"]}>
          {brs.map((b) => (
            <tr key={b.id}>
              <td>{b.code}</td>
              <td>
                {b.name}
                <span className="block text-xs text-muted-foreground">{b.address}</span>
              </td>
              <td className="text-xs">{b.kind}</td>
              <td className="text-xs">{b.gstin}</td>
              <td>{b.invoicePrefix}</td>
              <td className="text-xs">{b.upiId || "—"}</td>
            </tr>
          ))}
        </DataTable>
        <h3 className="mt-4 mb-1 text-sm font-semibold">Stock locations</h3>
        <DataTable head={["Code", "Location", "Type", "Sellable"]}>
          {locs.map((l) => (
            <tr key={l.id}>
              <td>{l.code}</td>
              <td>{l.name}</td>
              <td>{l.kind}</td>
              <td>{l.sellable ? "yes" : "no"}</td>
            </tr>
          ))}
        </DataTable>
      </Section>
      <Section title="Vehicles">
        <DataTable head={["Vehicle", "Reg. no.", "Capacity", ""]}>
          {vans.map((v) => (
            <tr key={v.id}>
              <td>
                {v.name}
                {!v.active && <span className="ml-1 text-xs text-red-600">inactive</span>}
              </td>
              <td>{v.regNo}</td>
              <td className="text-xs">{v.capacityNote}</td>
              <td>
                <details>
                  <summary className="min-h-6 cursor-pointer text-xs underline">Edit</summary>
                  <ActionForm action={saveVehicleAction} className="mt-2 grid gap-1.5">
                    <input type="hidden" name="id" value={v.id} />
                    <Field label="Name" name="name" defaultValue={v.name} />
                    <Field label="Reg. no." name="regNo" defaultValue={v.regNo} />
                    <Field label="Capacity" name="capacityNote" defaultValue={v.capacityNote} />
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="active" defaultChecked={v.active} /> Active
                    </label>
                    <SubmitButton size="sm">Save</SubmitButton>
                  </ActionForm>
                </details>
              </td>
            </tr>
          ))}
        </DataTable>
        <ActionForm action={saveVehicleAction} className="mt-3 grid gap-2 border-t pt-3 sm:grid-cols-3" resetOnSuccess>
          <Field label="Name" name="name" required />
          <Field label="Reg. no." name="regNo" placeholder="UP78AB1234" required />
          <Field label="Capacity" name="capacityNote" />
          <SubmitButton size="sm" className="w-fit">
            Add vehicle
          </SubmitButton>
        </ActionForm>
      </Section>
    </div>
  );
}
