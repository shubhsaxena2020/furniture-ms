import Link from "next/link";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { MessageCircle } from "lucide-react";
import { getDb } from "@/db";
import { categories, leads, LEAD_SOURCES, users, type LeadStage } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { scopeBranch } from "@/lib/branch";
import { formatINR } from "@/lib/money";
import { fillTemplate, firstName, waLink } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { fmtDateTime, nowMs } from "@/lib/time";
import { ActionForm, Field, SelectField, SubmitButton, TextField } from "@/components/form";
import { DataTable, PageHeader, Section, SOURCE_LABEL, StatusBadge, TabLinks } from "@/components/kit";
import { createLeadAction } from "@/actions/sales";
import { scoredLeads } from "@/server/ai";

export const metadata = { title: "Leads" };

const TABS: Record<string, LeadStage[]> = { open: ["new", "contacted", "visited", "quoted", "negotiation"], won: ["won"], lost: ["lost"] };

export default async function Leads({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; source?: string }> }) {
  const user = await requirePage("leads.manage");
  const sp = await searchParams;
  const tab = sp.tab && sp.tab in TABS ? sp.tab : "open";
  const db = await getDb();
  const branchId = await scopeBranch(user);
  const term = (sp.q ?? "").trim().slice(0, 40);
  const src = LEAD_SOURCES.find((s) => s === sp.source);
  const [cats, staff, { templates, brand }] = await Promise.all([
    db.select({ id: categories.id, name: categories.name }).from(categories).orderBy(asc(categories.sort)),
    db.select({ id: users.id, name: users.name }).from(users).where(and(eq(users.active, true), inArray(users.role, ["sales", "owner"]))),
    getSettings(db, ["templates", "brand"]),
  ]);
  const scored = tab === "open" ? await scoredLeads(db, branchId) : [];
  const others =
    tab === "open"
      ? []
      : await db
          .select()
          .from(leads)
          .where(and(inArray(leads.stage, TABS[tab]), branchId ? eq(leads.branchId, branchId) : undefined))
          .orderBy(desc(leads.createdAt))
          .limit(200);
  const rows = (tab === "open" ? scored : others.map((l) => ({ lead: l, score: l.stage === "won" ? 100 : 0, band: "cold" as const, next: "", owner: "", reasons: [] as string[] })))
    .filter((r) => (user.role === "sales" ? r.lead.ownerId === user.id || !r.lead.ownerId : true))
    .filter((r) => (src ? r.lead.source === src : true))
    .filter((r) => (term ? `${r.lead.name} ${r.lead.phone} ${r.lead.interest}`.toLowerCase().includes(term.toLowerCase()) : true));
  return (
    <>
      <PageHeader title="Leads & follow-ups" description="Walk-in, phone, website, Instagram and WhatsApp enquiries. Open leads are ranked by the built-in lead score (no AI model needed)." />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <TabLinks active={tab} tabs={Object.keys(TABS).map((k) => ({ key: k, label: k[0].toUpperCase() + k.slice(1), href: `/leads?tab=${k}` }))} />
          <Section>
            <form className="mb-3 flex flex-wrap gap-2">
              <input type="hidden" name="tab" value={tab} />
              <input name="q" defaultValue={term} placeholder="Name, mobile or interest" className="h-9 w-full max-w-xs rounded-lg border px-3 text-sm" aria-label="Search leads" />
              <select name="source" defaultValue={src ?? ""} className="h-9 rounded-lg border px-2 text-sm" aria-label="Filter by source">
                <option value="">All sources</option>
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {SOURCE_LABEL[s]}
                  </option>
                ))}
              </select>
              <button className="h-9 rounded-lg border bg-white px-3 text-sm">Filter</button>
            </form>
            <DataTable head={["Lead", "Source", "Interest", "Stage", tab === "open" ? "Score" : "Created", "Next follow-up", ""]} empty="No leads.">
              {rows.map((r) => (
                <tr key={r.lead.id} data-testid="lead-row">
                  <td>
                    <Link href={`/leads/${r.lead.id}`} className="font-medium hover:underline">
                      {r.lead.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{r.lead.phone}</span>
                  </td>
                  <td className="text-xs">{SOURCE_LABEL[r.lead.source]}</td>
                  <td className="max-w-[220px] text-xs">{r.lead.interest}</td>
                  <td>
                    <StatusBadge status={r.lead.stage} />
                  </td>
                  <td>{tab === "open" ? <StatusBadge status={r.band} label={`${r.score} ${r.band}`} /> : <span className="text-xs">{fmtDateTime(r.lead.createdAt)}</span>}</td>
                  <td className={`text-xs ${r.lead.nextFollowUpAt && r.lead.nextFollowUpAt.getTime() < nowMs() ? "font-medium text-red-600" : ""}`}>{fmtDateTime(r.lead.nextFollowUpAt)}</td>
                  <td>
                    {tab === "open" && (
                      <a
                        href={waLink(r.lead.phone, fillTemplate(templates.followUp, { name: firstName(r.lead.name), brand: brand.name, staff: firstName(user.name), interest: r.lead.interest.split(",")[0] || "furniture" }))}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-300 px-2 py-1 text-xs text-emerald-800"
                        aria-label={`WhatsApp ${r.lead.name}`}
                      >
                        <MessageCircle className="size-3.5" /> WhatsApp
                      </a>
                    )}
                  </td>
                </tr>
              ))}
            </DataTable>
          </Section>
        </div>
        <Section title="Add a lead">
          <ActionForm action={createLeadAction} className="grid gap-3" resetOnSuccess>
            <Field label="Name" name="name" required />
            <Field label="Mobile" name="phone" inputMode="tel" required />
            <SelectField label="Source" name="source" options={LEAD_SOURCES.map((s) => ({ value: s, label: SOURCE_LABEL[s] }))} />
            <SelectField label="Looking for" name="categoryId" options={[{ value: "", label: "—" }, ...cats.map((c) => ({ value: c.id, label: c.name }))]} />
            <Field label="Interest (free text)" name="interest" placeholder="e.g. king bed with storage, walnut" />
            <Field label="Budget ₹" name="budget" inputMode="decimal" />
            <Field label="Needed by" name="neededBy" type="date" hint="Wedding or move-in date helps prioritise." />
            <Field label="Next follow-up" name="followUp" type="datetime-local" />
            {user.role === "owner" && <SelectField label="Owner" name="ownerId" options={[{ value: "", label: "Me" }, ...staff.map((s) => ({ value: s.id, label: s.name }))]} />}
            <TextField label="Notes" name="notes" rows={2} />
            <SubmitButton data-testid="save-lead">Save lead</SubmitButton>
          </ActionForm>
          <p className="mt-3 text-xs text-muted-foreground">Website and Instagram enquiries can also arrive through the API (`POST /api/v1/leads`).</p>
        </Section>
      </div>
      <p className="mt-3 text-xs text-muted-foreground">Total budget of open leads: {formatINR(rows.reduce((s, r) => s + r.lead.budget, 0))}</p>
    </>
  );
}
