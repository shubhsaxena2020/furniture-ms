import { can, type Role } from "@/lib/permissions";

export type QuickAction = { id: string; label: string; href: string; key?: string };

/** Role-permitted quick actions, most valuable first. The first one is the dashboard's primary CTA. */
export function quickActionsFor(role: Role): QuickAction[] {
  const all: (QuickAction & { show: boolean })[] = [
    { id: "new-quote", label: "New quotation", href: "/quotes/new", key: "q", show: can(role, "quotes.manage") },
    { id: "new-order", label: "New order", href: "/orders/new", key: "n", show: can(role, "orders.create") },
    { id: "receive-payment", label: "Payments & dues", href: "/payments?tab=due", key: "p", show: can(role, "payments.receive") },
    { id: "workshop", label: "Workshop job cards", href: "/workshop", key: "w", show: can(role, "workshop.view") },
    { id: "deliveries", label: "Delivery & installation", href: "/deliveries", key: "d", show: can(role, "deliveries.view") },
    { id: "leads", label: "Leads & follow-ups", href: "/leads", key: "l", show: can(role, "leads.manage") },
    { id: "materials", label: "Raw materials", href: "/materials", key: "m", show: can(role, "materials.view") },
  ];
  return all.filter((a) => a.show).map((a) => ({ id: a.id, label: a.label, href: a.href, key: a.key }));
}

export type StakeFigures = { openLeads?: number; leadsMineOnly?: boolean; dueAmount?: number; dueOrders?: number; jobsDue?: number };

/**
 * The concrete number behind a CTA, shown on hover/focus. Returns null when we have no real figure
 * (missing or zero), so the CTA is left alone rather than showing an invented or empty stake.
 * `money` formats rupees compactly (e.g. "Rs 2.4L").
 */
export function ctaStake(actionId: string, f: StakeFigures, money: (paise: number) => string): string | null {
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  switch (actionId) {
    case "new-quote":
      return f.openLeads && f.openLeads > 0 ? (f.leadsMineOnly ? `${f.openLeads} of your enquiries open` : `${plural(f.openLeads, "enquiry", "enquiries")} open`) : null;
    case "receive-payment":
      return f.dueAmount && f.dueAmount > 0 ? `${money(f.dueAmount)} due${f.dueOrders ? ` on ${plural(f.dueOrders, "order", "orders")}` : ""}` : null;
    case "workshop":
      return f.jobsDue && f.jobsDue > 0 ? `${plural(f.jobsDue, "job", "jobs")} due within 2 days` : null;
    default:
      return null;
  }
}
