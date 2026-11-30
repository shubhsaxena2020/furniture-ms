import type { Role } from "@/db/schema";
export type { Role };

export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  sales: "Sales (showroom)",
  workshop: "Workshop supervisor",
  carpenter: "Carpenter / fitter",
  delivery: "Delivery",
  accounts: "Accounts",
  inventory: "Inventory / godown",
};

export const ROLES_ALL: Role[] = ["owner", "sales", "workshop", "carpenter", "delivery", "accounts", "inventory"];
const OFFICE: Role[] = ["owner", "sales", "workshop", "accounts", "inventory"];

/** Single source of truth for authorisation (checked server-side on every page, action and route). */
export const PERMISSIONS = {
  "dashboard.view": OFFICE,
  "dashboard.sales": ["owner", "sales", "accounts"],
  "catalogue.view": OFFICE,
  "catalogue.edit": ["owner"],
  "bom.edit": ["owner", "workshop", "inventory"],
  "leads.manage": ["owner", "sales"],
  "customers.view": ["owner", "sales", "workshop", "accounts"],
  "customers.edit": ["owner", "sales", "accounts"],
  "quotes.manage": ["owner", "sales"],
  "quotes.discount_unlimited": ["owner"],
  "orders.view": ["owner", "sales", "workshop", "accounts", "inventory"],
  "orders.create": ["owner", "sales"],
  "orders.cancel": ["owner"],
  "payments.receive": ["owner", "sales", "accounts"],
  "payments.refund": ["owner", "accounts"],
  "invoices.issue": ["owner", "sales", "accounts"],
  "invoices.cancel": ["owner", "accounts"],
  "finance.manage": ["owner", "sales", "accounts"],
  "finance.reconcile": ["owner", "accounts"],
  "exchange.propose": ["owner", "sales"],
  "exchange.approve": ["owner"],
  "exchange.dispose": ["owner", "inventory"],
  "workshop.view": ["owner", "sales", "workshop", "inventory"],
  "workshop.manage": ["owner", "workshop"],
  "workshop.labour": ["owner", "workshop", "carpenter"],
  "materials.view": ["owner", "workshop", "inventory", "accounts"],
  "materials.issue": ["owner", "workshop", "inventory"],
  "stock.view": ["owner", "sales", "workshop", "accounts", "inventory"],
  "stock.manage": ["owner", "inventory"],
  "purchases.view": ["owner", "workshop", "accounts", "inventory"],
  "purchases.manage": ["owner", "inventory", "accounts"],
  "suppliers.pay": ["owner", "accounts"],
  "deliveries.view": ["owner", "sales", "workshop", "accounts", "inventory"],
  "deliveries.plan": ["owner", "sales", "workshop", "inventory"],
  "crew.app": ["owner", "delivery", "carpenter"],
  "service.view": ["owner", "sales", "workshop"],
  "service.manage": ["owner", "sales", "workshop"],
  "staff.manage": ["owner"],
  "commissions.view": ["owner", "accounts", "sales"],
  "commissions.pay": ["owner", "accounts"],
  "reports.view": ["owner", "accounts"],
  "reports.sales": ["owner", "sales", "accounts"],
  "reports.stock": ["owner", "inventory", "accounts"],
  "reports.workshop": ["owner", "workshop"],
  "ai.view": ["owner", "sales", "workshop", "accounts", "inventory"],
  "ai.price": ["owner", "sales", "workshop"],
  "ai.leads": ["owner", "sales"],
  "ai.deadstock": ["owner", "inventory"],
  "ai.season": ["owner", "inventory", "accounts"],
  "ai.delays": ["owner", "workshop"],
  "ai.ask": ["owner", "accounts"],
  "settings.manage": ["owner"],
  "api.manage": ["owner"],
  "audit.view": ["owner"],
  "branches.all": ["owner", "accounts"],
} satisfies Record<string, Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, perm: Permission): boolean {
  return (PERMISSIONS[perm] as Role[]).includes(role);
}

/** Where each role lands after signing in. */
export function homeFor(role: Role): string {
  switch (role) {
    case "carpenter":
    case "delivery":
      return "/m";
    case "workshop":
      return "/workshop";
    case "inventory":
      return "/stock";
    case "sales":
      return "/dashboard";
    default:
      return "/dashboard";
  }
}
