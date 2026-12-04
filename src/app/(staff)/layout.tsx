import Link from "next/link";
import { LogOut } from "lucide-react";
import { asc, eq } from "drizzle-orm";
import { requirePage } from "@/lib/auth";
import { can, ROLE_LABEL, type Permission } from "@/lib/permissions";
import { getDb } from "@/db";
import { branches } from "@/db/schema";
import { getSetting } from "@/lib/settings";
import { scopeBranch } from "@/lib/branch";
import { BranchSwitcher, SideNav, type NavItem } from "@/components/nav";
import { logoutAction, switchBranchAction } from "@/actions/session";
import { fmtDate, todayIST } from "@/lib/time";
import { CommandPalette, type PaletteGroup } from "@/components/command-palette";
import { quickActionsFor } from "@/lib/quick-actions";

const NAV: { href: string; label: string; icon: NavItem["icon"]; perm: Permission; group: string; secondary?: boolean; pinned?: boolean }[] = [
  { href: "/dashboard", label: "Dashboard", icon: "dashboard", perm: "dashboard.view", group: "Sell" },
  { href: "/leads", label: "Leads & follow-ups", icon: "leads", perm: "leads.manage", group: "Sell" },
  { href: "/customers", label: "Customers", icon: "customers", perm: "customers.view", group: "Sell" },
  { href: "/quotes", label: "Quotations", icon: "quotes", perm: "quotes.manage", group: "Sell" },
  { href: "/orders", label: "Sales orders", icon: "orders", perm: "orders.view", group: "Sell" },
  { href: "/payments", label: "Payments & EMI", icon: "payments", perm: "payments.receive", group: "Sell" },
  { href: "/invoices", label: "GST invoices", icon: "invoices", perm: "invoices.issue", group: "Sell" },
  { href: "/catalogue", label: "Catalogue", icon: "catalogue", perm: "catalogue.view", group: "Products & stock" },
  { href: "/stock", label: "Stock & transfers", icon: "stock", perm: "stock.view", group: "Products & stock" },
  { href: "/materials", label: "Raw materials", icon: "materials", perm: "materials.view", group: "Products & stock" },
  { href: "/purchases", label: "Purchases & suppliers", icon: "purchases", perm: "purchases.view", group: "Products & stock", secondary: true },
  { href: "/workshop", label: "Workshop job cards", icon: "workshop", perm: "workshop.view", group: "Operations" },
  { href: "/deliveries", label: "Delivery & installation", icon: "deliveries", perm: "deliveries.view", group: "Operations" },
  { href: "/m", label: "My work (phone)", icon: "crew", perm: "crew.app", group: "Operations" },
  { href: "/service", label: "Service & warranty", icon: "service", perm: "service.view", group: "Operations", secondary: true },
  { href: "/exchange", label: "Old furniture exchange", icon: "exchange", perm: "exchange.propose", group: "Operations", secondary: true },
  { href: "/staff", label: "Staff & commissions", icon: "staff", perm: "commissions.view", group: "Insights & admin" },
  { href: "/reports", label: "Reports", icon: "reports", perm: "reports.sales", group: "Insights & admin" },
  { href: "/ai", label: "AI assistant", icon: "ai", perm: "ai.view", group: "Insights & admin", secondary: true },
  { href: "/settings", label: "Settings", icon: "settings", perm: "settings.manage", group: "Insights & admin", pinned: true },
  { href: "/developers", label: "Website API", icon: "developers", perm: "api.manage", group: "Insights & admin", secondary: true },
  { href: "/audit", label: "Audit log", icon: "audit", perm: "audit.view", group: "Insights & admin", secondary: true },
];

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePage();
  const db = await getDb();
  const all = can(user.role, "branches.all");
  const [brand, list, scoped] = await Promise.all([
    getSetting(db, "brand"),
    all ? db.select({ id: branches.id, name: branches.name }).from(branches).where(eq(branches.active, true)).orderBy(asc(branches.createdAt)) : Promise.resolve([]),
    scopeBranch(user),
  ]);
  const items: NavItem[] = NAV.filter((n) => can(user.role, n.perm)).map(({ href, label, icon, group, secondary, pinned }) => ({ href, label, icon, group, secondary, pinned }));
  const branchName = all ? (list.find((b) => b.id === scoped)?.name ?? "All branches") : undefined;
  const palette: PaletteGroup[] = [
    { heading: "Quick actions", items: quickActionsFor(user.role).map((a) => ({ id: a.id, label: a.label, href: a.href, key: a.key })) },
    { heading: "Go to", items: items.map((i) => ({ id: i.href, label: i.label, href: i.href })) },
  ];
  return (
    <div style={{ ["--brand" as string]: brand.primaryColor, ["--brand-2" as string]: brand.accentColor }}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[60] focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:shadow">
        Skip to main content
      </a>
      <SideNav items={items} name={brand.shortName} tagline={branchName ?? brand.tagline} />
      <div className="lg:pl-60">
        {process.env.SHOW_DEMO_BANNER === "1" && (
          <div className="no-print bg-amber-300 px-4 py-1 text-center text-xs font-medium text-amber-950" data-testid="demo-banner">
            DEMO DATA · fictional furniture business, staff and customers · do not enter real customer information yet
          </div>
        )}
        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b bg-white px-4 pl-14 lg:pl-8">
          <div className="flex min-w-0 items-center gap-3">
            <p className="hidden text-sm text-muted-foreground md:block">
              <span className="font-medium text-stone-900">{fmtDate(todayIST())}</span> IST
            </p>
            {all && list.length > 1 && <BranchSwitcher branches={list} value={scoped ?? "all"} allowAll action={switchBranchAction} />}
          </div>
          <div className="flex items-center gap-1">
            <CommandPalette groups={palette} />
            <Link href="/account" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-stone-50">
              <span className="flex size-8 items-center justify-center rounded-full bg-stone-900 text-xs font-semibold text-white" aria-hidden>
                {user.name
                  .replace(/\(.*?\)/g, "")
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((p) => p[0]?.toUpperCase())
                  .join("")}
              </span>
              <span className="sr-only">My account:</span>
              <span className="hidden leading-tight sm:block">
                <span className="block max-w-[180px] truncate text-sm font-medium text-stone-800" data-testid="current-user">
                  {user.name}
                </span>
                <span className="block text-xs text-muted-foreground" data-testid="current-role">
                  {ROLE_LABEL[user.role]}
                </span>
              </span>
            </Link>
            <form action={logoutAction}>
              <button className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-stone-600 hover:bg-stone-100" aria-label="Sign out">
                <LogOut className="size-4" aria-hidden />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </form>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="outline-none mx-auto max-w-[1500px] px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
