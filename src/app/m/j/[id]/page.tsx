import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { jobCards } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { getSetting } from "@/lib/settings";
import { fmtDate } from "@/lib/time";
import { ActionForm, Field, InlineAction, SubmitButton } from "@/components/form";
import { specText } from "@/components/doc-lines";
import { logLabourAction, moveStageAction } from "@/actions/ops";

export const metadata = { title: "Job card" };

export default async function CrewJob({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePage("workshop.labour");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const db = await getDb();
  const [j] = await db.select().from(jobCards).where(eq(jobCards.id, id));
  if (!j || (user.role === "carpenter" && j.assigneeId !== user.id)) notFound();
  const ws = await getSetting(db, "workshop");
  const idx = ws.stages.findIndex((s) => s.id === j.stage);
  const next = ws.stages[idx + 1];
  const live = j.status !== "done" && j.status !== "cancelled";
  return (
    <>
      <Link href="/m" className="text-sm underline">
        ← My work
      </Link>
      <div className="mt-2 rounded-xl bg-white p-4 shadow-xs">
        <h1 className="font-semibold">{j.number}</h1>
        <p className="mt-1">{j.title}</p>
        <p className="text-sm text-muted-foreground">{specText(j.specs) || "Standard design"}</p>
        <p className="mt-2 text-sm">
          Now: <b>{ws.stages[idx]?.name}</b> · due {fmtDate(j.promisedDate)}
        </p>
        {j.status === "on_hold" && <p className="mt-1 text-sm text-amber-700">On hold: {j.holdReason}</p>}
      </div>
      {live && next && (
        <div className="mt-3">
          <InlineAction action={moveStageAction} fields={{ id: j.id, stage: next.id }} label={`${ws.stages[idx]?.name} done → ${next.name}`} variant="default" size="lg" className="block [&_button]:h-12 [&_button]:w-full" />
        </div>
      )}
      {live && (
        <ActionForm action={logLabourAction} className="mt-3 grid gap-2 rounded-xl bg-white p-4 shadow-xs" resetOnSuccess>
          <input type="hidden" name="jobCardId" value={j.id} />
          <Field label="Hours worked today" name="hours" type="number" step="0.5" min="0.5" max="16" inputMode="decimal" required className="[&_input]:h-11" />
          <SubmitButton className="h-11">Log hours</SubmitButton>
        </ActionForm>
      )}
    </>
  );
}
