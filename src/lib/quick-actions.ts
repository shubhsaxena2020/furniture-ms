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
