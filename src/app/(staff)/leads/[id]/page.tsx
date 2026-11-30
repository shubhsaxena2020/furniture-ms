import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { MessageCircle, Phone } from "lucide-react";
import { getDb } from "@/db";
import { leadActivities, leads, LEAD_STAGES, quotes, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { inScope } from "@/lib/branch";
import { formatINR } from "@/lib/money";
import { fillTemplate, firstName, waLink } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { fmtDate, fmtDateTime } from "@/lib/time";
import { ActionForm, Field, SelectField, SubmitButton, TextField } from "@/components/form";
import { EngineNote, KV, PageHeader, Section, SOURCE_LABEL, StatusBadge } from "@/components/kit";
import { leadActivityAction, leadToQuoteAction } from "@/actions/sales";
import { scoredLeads } from "@/server/ai";

export const metadata = { title: "Lead" };

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("leads.manage");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [l] = await db.select().from(leads).where(eq(leads.id, id));
  if (!l || !inScope(user, l.branchId)) notFound();
  const [acts, qs, { templates, brand, lists }, scored, staff] = await Promise.all([
    db.select({ a: leadActivities, by: users.name }).from(leadActivities).leftJoin(users, eq(users.id, leadActivities.by)).where(eq(leadActivities.leadId, l.id)).orderBy(desc(leadActivities.at)),
    db.select().from(quotes).where(eq(quotes.leadId, l.id)).orderBy(desc(quotes.createdAt)),
    getSettings(db, ["templates", "brand", "lists"]),
    scoredLeads(db, null),
    db.select({ name: users.name }).from(users).where(eq(users.id, l.ownerId ?? "00000000-0000-0000-0000-000000000000")),
  ]);
  const s = scored.find((x) => x.lead.id === l.id);
  const open = !["won", "lost"].includes(l.stage);
  const wa = waLink(l.phone, fillTemplate(templates.followUp, { name: firstName(l.name), brand: brand.name, staff: firstName(user.name), interest: l.interest.split(",")[0] || "furniture" }));
  return (
    <>
      <PageHeader
        title={l.name}
        back={{ href: "/leads", label: "Leads" }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={l.stage} /> {SOURCE_LABEL[l.source]} · since {fmtDate(l.createdAt.toISOString().slice(0, 10))}
          </span>
        }
        actions={
          <>
            <a href={`tel:+91${l.phone}`} className="flex items-center gap-1.5 rounded-lg border bg-white px-3 py-2 text-sm font-medium">
              <Phone className="size-4" /> Call
            </a>
            <a href={wa} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">
              <MessageCircle className="size-4" /> WhatsApp draft
            </a>
            {open && (
              <ActionForm action={leadToQuoteAction}>
                <input type="hidden" name="id" value={l.id} />
                <SubmitButton data-testid="lead-quote">Create quotation</SubmitButton>
              </ActionForm>
            )}
          </>
        }
      />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-4">
          <Section title="Details">
            <KV items={[["Mobile", l.phone], ["Interest", l.interest], ["Budget", l.budget ? formatINR(l.budget) : "—"], ["Needed by", fmtDate(l.neededBy)], ["Owner", staff[0]?.name ?? "—"], ["Next follow-up", fmtDateTime(l.nextFollowUpAt)], ["Lost reason", l.lostReason || "—"], ["Notes", l.notes || "—"]]} />
          </Section>
          {s && (
            <Section title={`Lead score ${s.score} (${s.band})`}>
              <ul className="list-disc space-y-0.5 pl-5 text-sm">
                {s.reasons.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
              <p className="mt-2 text-sm font-medium">Next best action: {s.next}</p>
              <div className="mt-2">
                <EngineNote engine="rules" />
              </div>
            </Section>
          )}
          <Section title="Timeline">
            <ol className="space-y-3 border-l pl-4 text-sm">
              {acts.map(({ a, by }) => (
                <li key={a.id}>
                  <p className="text-xs text-muted-foreground">
                    {fmtDateTime(a.at)} · {a.kind} · {by ?? "system"}
                  </p>
                  <p>
                    {a.note}
                    {a.outcome && <span className="text-muted-foreground"> ({a.outcome})</span>}
                  </p>
                </li>
              ))}
            </ol>
          </Section>
          {qs.length > 0 && (
            <Section title="Quotations">
              <ul className="divide-y text-sm">
                {qs.map((q) => (
                  <li key={q.id} className="flex justify-between py-2">
                    <Link href={`/quotes/${q.id}`} className="underline">
                      {q.number}
                    </Link>
                    <span className="flex items-center gap-2">
                      {formatINR(q.total)} <StatusBadge status={q.status} />
                    </span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
        {open && (
          <Section title="Log a follow-up">
            <ActionForm action={leadActivityAction} className="grid gap-3" resetOnSuccess>
              <input type="hidden" name="leadId" value={l.id} />
              <SelectField label="What happened" name="kind" options={[{ value: "call", label: "Phone call" }, { value: "whatsapp", label: "WhatsApp" }, { value: "visit", label: "Showroom visit" }, { value: "note", label: "Note" }]} />
              <TextField label="Note" name="note" rows={2} />
              <Field label="Outcome" name="outcome" placeholder="e.g. interested, call back Sunday" />
              <Field label="Next follow-up" name="followUp" type="datetime-local" />
              <SelectField label="Move to stage" name="stage" options={[{ value: "", label: "Keep / automatic" }, ...LEAD_STAGES.filter((x) => x !== "won").map((x) => ({ value: x, label: x }))]} />
              <SelectField label="If lost: reason" name="lostReason" options={[{ value: "", label: "—" }, ...lists.lostReasons.map((x) => ({ value: x, label: x }))]} />
              <SubmitButton data-testid="log-activity">Save</SubmitButton>
            </ActionForm>
          </Section>
        )}
      </div>
    </>
  );
}
