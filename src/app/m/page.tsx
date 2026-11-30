import Link from "next/link";
import { and, asc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import { MapPin, Phone } from "lucide-react";
import { getDb } from "@/db";
import { deliveries, jobCards } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { formatINR } from "@/lib/money";
import { getSetting } from "@/lib/settings";
import { addDays, fmtDate, todayIST } from "@/lib/time";
import { StatusBadge } from "@/components/kit";
import { AutoRefresh } from "@/components/auto-refresh";

export const metadata = { title: "My work" };

export default async function MyWork() {
  const user = await requirePage("crew.app");
  const db = await getDb();
  const today = todayIST();
  const mine = user.role === "owner" ? undefined : or(eq(deliveries.driverId, user.id), sql`${deliveries.crew} @> ${JSON.stringify([user.id])}::jsonb`);
  const [trips, jobs, ws] = await Promise.all([
    db
      .select()
      .from(deliveries)
      .where(and(mine, gte(deliveries.scheduledDate, today), lte(deliveries.scheduledDate, addDays(today, 1)), inArray(deliveries.status, ["scheduled", "dispatched", "delivered"])))
      .orderBy(asc(deliveries.scheduledDate), asc(deliveries.slot)),
    user.role === "carpenter" ? db.select().from(jobCards).where(and(eq(jobCards.assigneeId, user.id), inArray(jobCards.status, ["open", "in_progress", "on_hold"]))).orderBy(asc(jobCards.promisedDate)) : Promise.resolve([]),
    getSetting(db, "workshop"),
  ]);
  return (
    <>
      <AutoRefresh ms={60_000} />
      <h1 className="mb-3 text-lg font-semibold">Trips today and tomorrow</h1>
      {trips.length === 0 && <p className="rounded-xl bg-white p-4 text-sm text-muted-foreground">No trips assigned to you.</p>}
      <ul className="space-y-3" data-testid="my-trips">
        {trips.map((t) => (
          <li key={t.id} className="rounded-xl bg-white p-4 shadow-xs">
            <Link href={`/m/d/${t.id}`} className="block" data-testid="my-trip">
              <span className="flex items-center justify-between">
                <b>
                  {t.scheduledDate === today ? "Today" : fmtDate(t.scheduledDate)} · {t.slot}
                </b>
                <StatusBadge status={t.status} />
              </span>
              <span className="mt-1 block text-sm">
                {t.kind.replace("_", " ")} · {t.contactName}
              </span>
              <span className="block text-sm text-muted-foreground">{t.address}</span>
              {t.collectAmount > 0 && t.status !== "delivered" && <span className="mt-1 block text-sm font-semibold text-amber-700">Collect {formatINR(t.collectAmount)}</span>}
            </Link>
            <div className="mt-3 flex gap-2">
              {t.contactPhone && (
                <a href={`tel:+91${t.contactPhone}`} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border py-2.5 text-sm font-medium">
                  <Phone className="size-4" /> Call
                </a>
              )}
              <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${t.address} ${t.pincode}`)}`} target="_blank" rel="noreferrer" className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border py-2.5 text-sm font-medium">
                <MapPin className="size-4" /> Map
              </a>
            </div>
          </li>
        ))}
      </ul>
      {user.role === "carpenter" && (
        <>
          <h2 className="mt-6 mb-3 text-lg font-semibold">My job cards</h2>
          {jobs.length === 0 && <p className="rounded-xl bg-white p-4 text-sm text-muted-foreground">No job cards assigned.</p>}
          <ul className="space-y-3">
            {jobs.map((j) => (
              <li key={j.id}>
                <Link href={`/m/j/${j.id}`} className="block rounded-xl bg-white p-4 shadow-xs" data-testid="my-job">
                  <span className="flex items-center justify-between">
                    <b>{j.number}</b>
                    <span className="text-xs">{ws.stages.find((s) => s.id === j.stage)?.name}</span>
                  </span>
                  <span className="mt-1 block text-sm">{j.title}</span>
                  <span className={`block text-xs ${j.promisedDate && j.promisedDate < today ? "font-semibold text-red-600" : "text-muted-foreground"}`}>Due {fmtDate(j.promisedDate)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
