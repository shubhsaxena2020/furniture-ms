import Link from "next/link";
import { LogOut, Sofa } from "lucide-react";
import { requirePage } from "@/lib/auth";
import { getDb } from "@/db";
import { getSetting } from "@/lib/settings";
import { logoutAction } from "@/actions/session";

/** Phone-first shell for delivery crews and carpenters (big touch targets, no sidebar). */
export default async function CrewLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePage("crew.app");
  const brand = await getSetting(await getDb(), "brand");
  return (
    <div className="min-h-screen bg-stone-100" style={{ ["--brand" as string]: brand.primaryColor }}>
      {process.env.SHOW_DEMO_BANNER === "1" && <div className="bg-amber-300 px-3 py-0.5 text-center text-[11px] font-medium text-amber-950">DEMO DATA</div>}
      <header className="sticky top-0 z-10 flex h-14 items-center justify-between bg-stone-950 px-4 text-white">
        <Link href="/m" className="flex items-center gap-2 font-semibold">
          <Sofa className="size-5 text-orange-300" /> My work
        </Link>
        <div className="flex items-center gap-3 text-sm">
          <span className="max-w-[140px] truncate text-stone-300" data-testid="current-user">
            {user.name.replace(/ \(.*\)/, "")}
          </span>
          {user.role === "owner" && (
            <Link href="/dashboard" className="underline">
              Office
            </Link>
          )}
          <form action={logoutAction}>
            <button aria-label="Sign out" className="rounded p-1.5 hover:bg-white/10">
              <LogOut className="size-4" />
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-lg px-3 py-4">{children}</main>
    </div>
  );
}
