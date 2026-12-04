import { asc, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { branches, commissionPayouts, jobLabour, ROLES, users } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can, ROLE_LABEL } from "@/lib/permissions";
import { formatINR } from "@/lib/money";
import { getSetting } from "@/lib/settings";
import { fmtDateTime, todayIST } from "@/lib/time";
import { ActionForm, Field, SelectField, SubmitButton } from "@/components/form";
import { DataTable, PageHeader, Section, StatusBadge } from "@/components/kit";
import { payCommissionAction, saveStaffAction } from "@/actions/admin";
import { commissionByMonth } from "@/server/stats";

export const metadata = { title: "Staff & commissions" };

export default async function Staff() {
  const user = await requirePage("commissions.view");
  const db = await getDb();
  const manage = can(user.role, "staff.manage");
  const month = todayIST().slice(0, 7);
  const [people, brs, sales, payouts, hours] = await Promise.all([
    db.select().from(users).orderBy(asc(users.role), asc(users.name)),
    db.select({ id: branches.id, name: branches.name }).from(branches),
    getSetting(db, "sales"),
    db.select().from(commissionPayouts),
    db.select({ userId: jobLabour.userId, hours: sql<number>`sum(${jobLabour.hours})::float`, amount: sql<number>`sum(${jobLabour.amount})::bigint` }).from(jobLabour).where(sql`to_char(${jobLabour.workDate}, 'YYYY-MM') = ${month}`).groupBy(jobLabour.userId),
  ]);
  const comm = (await commissionByMonth(db, sales.commissionBasis, 4)).filter((c) => user.role !== "sales" || c.userId === user.id);
  return (
    <>
      <PageHeader title="Staff & commissions" description={`Commission basis: ${sales.commissionBasis === "delivered" ? "taxable value of orders delivered in the month" : "orders fully paid in the month"} (Settings → Sales).`} />
      <Section title="Sales commission" className="mb-4">
        <DataTable head={["Month", "Salesperson", "Taxable sales", "Commission", "Status"]} empty="No commission yet.">
          {comm.map((c) => {
            const paid = payouts.find((p) => p.userId === c.userId && p.month === c.month);
            return (
              <tr key={`${c.userId}-${c.month}`}>
                <td>{c.month}</td>
                <td>{c.name}</td>
                <td className="tabular text-right">{formatINR(c.taxable)}</td>
                <td className="tabular text-right font-medium">{formatINR(c.commission)}</td>
                <td>
                  {paid ? (
                    <StatusBadge status="paid" label={`paid ${formatINR(paid.amount)}`} />
                  ) : c.month < month && can(user.role, "commissions.pay") ? (
                    <ActionForm action={payCommissionAction} className="flex items-end gap-1">
                      <input type="hidden" name="userId" value={c.userId} />
                      <input type="hidden" name="month" value={c.month} />
                      <input type="hidden" name="amount" value={String(c.commission / 100)} />
                      <SubmitButton size="sm" variant="outline">
                        Mark paid
                      </SubmitButton>
                    </ActionForm>
                  ) : (
                    <StatusBadge status="open" label={c.month === month ? "running" : "due"} />
                  )}
                </td>
              </tr>
            );
          })}
        </DataTable>
      </Section>
      {manage && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <Section title="Team">
            <DataTable head={["Name", "Role", "Login", "Branch", "Commission", "Labour rate", "Hours this month", "Last login", ""]}>
              {people.map((p) => {
                const h = hours.find((x) => x.userId === p.id);
                return (
                  <tr key={p.id}>
                    <td>
                      {p.name}
                      {!p.active && <span className="ml-1 text-xs text-red-600">inactive</span>}
                    </td>
                    <td className="text-xs">{ROLE_LABEL[p.role]}</td>
                    <td className="text-xs">
                      {p.email}
                      <span className="block">{p.phone}</span>
                    </td>
                    <td className="text-xs">{brs.find((b) => b.id === p.branchId)?.name ?? "All"}</td>
                    <td className="tabular text-right">{p.commissionBp ? `${p.commissionBp / 100}%` : "—"}</td>
                    <td className="tabular text-right">{p.labourRate ? `${formatINR(p.labourRate)}/h` : "—"}</td>
                    <td className="tabular text-right">{h ? `${Number(h.hours)} h (${formatINR(Number(h.amount))})` : "—"}</td>
                    <td className="text-xs">{fmtDateTime(p.lastLoginAt)}</td>
                    <td>
                      <details>
                        <summary className="min-h-6 cursor-pointer text-xs underline">Edit</summary>
                        <StaffForm p={p} branches={brs} />
                      </details>
                    </td>
                  </tr>
                );
              })}
            </DataTable>
          </Section>
          <Section title="Add staff">
            <StaffForm branches={brs} />
          </Section>
        </div>
      )}
    </>
  );
}

function StaffForm({ p, branches: brs }: { p?: typeof users.$inferSelect; branches: { id: string; name: string }[] }) {
  return (
    <ActionForm action={saveStaffAction} className="mt-2 grid min-w-[240px] gap-2" resetOnSuccess={!p}>
      {p && <input type="hidden" name="id" value={p.id} />}
      <Field label="Name" name="name" defaultValue={p?.name} required />
      <Field label="Email" name="email" type="email" defaultValue={p?.email ?? ""} />
      <Field label="Mobile" name="phone" defaultValue={p?.phone ?? ""} />
      <SelectField label="Role" name="role" defaultValue={p?.role ?? "sales"} options={ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} />
      <SelectField label="Branch" name="branchId" defaultValue={p?.branchId ?? ""} options={[{ value: "", label: "All branches" }, ...brs.map((b) => ({ value: b.id, label: b.name }))]} />
      <Field label="Commission %" name="commissionPct" type="number" step="0.25" defaultValue={p ? p.commissionBp / 100 : 0} />
      <Field label="Labour rate ₹/hour" name="labourRate" defaultValue={p?.labourRate ? String(p.labourRate / 100) : ""} />
      <Field label={p ? "New password (leave empty to keep)" : "Password"} name="password" type="password" autoComplete="new-password" />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="active" defaultChecked={p?.active ?? true} /> Active
      </label>
      <SubmitButton size="sm" className="w-fit">
        Save
      </SubmitButton>
    </ActionForm>
  );
}

