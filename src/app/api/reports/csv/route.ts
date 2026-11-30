import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { customers, deliveries, invoices, jobCards, orders, users } from "@/db/schema";
import { getUser } from "@/lib/auth";
import { csvCell } from "@/lib/csv";
import { can, type Permission } from "@/lib/permissions";
import { scopeBranch } from "@/lib/branch";
import { getSetting } from "@/lib/settings";
import { addDays, istDate, todayIST } from "@/lib/time";
import * as stats from "@/server/stats";

const rupees = (p: number) => (p / 100).toFixed(2);

const PERM: Record<string, Permission> = {
  sales_register: "reports.view",
  orders: "reports.sales",
  margin: "reports.view",
  top_products: "reports.sales",
  salespeople: "reports.sales",
  leads: "reports.sales",
  stock_ageing: "reports.stock",
  workshop: "reports.workshop",
  deliveries: "reports.sales",
  gst_hsn: "reports.view",
};

export async function GET(req: Request) {
  const u = await getUser();
  if (!u) return new Response("Unauthorized", { status: 401 });
  const url = new URL(req.url);
  const report = url.searchParams.get("report") ?? "";
  const perm = PERM[report];
  if (!perm) return new Response("Unknown report", { status: 400 });
  // Sales staff and accounts may export the sales register too (it is their daily work).
  if (!can(u.role, perm) && !(report === "sales_register" && can(u.role, "invoices.issue"))) return new Response("Forbidden", { status: 403 });
  const d = (k: string, def: string) => (/^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get(k) ?? "") ? url.searchParams.get(k)! : def);
  const to = d("to", todayIST());
  const from = d("from", addDays(to, -29));
  const db = await getDb();
  const branchId = await scopeBranch(u);
  const r = { from, to, branchId };
  let head: string[] = [];
  let rows: unknown[][] = [];
  switch (report) {
    case "sales_register": {
      const inv = await db.select().from(invoices).where(and(gte(invoices.invoiceDate, from), lte(invoices.invoiceDate, to), branchId ? eq(invoices.branchId, branchId) : undefined)).orderBy(asc(invoices.invoiceDate), asc(invoices.number));
      head = ["Invoice", "Date", "Status", "Buyer", "Buyer GSTIN", "Place of supply", "Taxable", "CGST", "SGST", "IGST", "Round off", "Total", "E-way bill", "HSN breakup"];
      rows = inv.map((i) => [i.number, i.invoiceDate, i.status, i.buyerName, i.buyerGstin, i.placeOfSupply, rupees(i.taxable), rupees(i.cgst), rupees(i.sgst), rupees(i.igst), rupees(i.roundOff), rupees(i.total), i.ewayNo, i.hsnSummary.map((h) => `${h.hsn}@${h.rateBp / 100}%:${rupees(h.taxable)}`).join("; ")]);
      break;
    }
    case "orders": {
      const o = await db.select({ o: orders, name: customers.name, sp: users.name }).from(orders).innerJoin(customers, eq(customers.id, orders.customerId)).leftJoin(users, eq(users.id, orders.salespersonId)).where(and(gte(orders.orderDate, from), lte(orders.orderDate, to), branchId ? eq(orders.branchId, branchId) : undefined)).orderBy(asc(orders.orderDate));
      head = ["Order", "Date", "Customer", "Salesperson", "Source", "Status", "Taxable", "GST", "Total", "Paid", "Balance", "Promised"];
      rows = o.map(({ o: x, name, sp }) => [x.number, x.orderDate, name, sp ?? "", x.source, x.status, rupees(x.taxable), rupees(x.taxTotal), rupees(x.total), rupees(x.paid), rupees(x.total - x.paid), x.promisedDate ?? ""]);
      break;
    }
    case "margin": {
      const ws = await getSetting(db, "workshop");
      const m = await stats.marginByCategory(db, r, ws.overheadPct);
      head = ["Category", "Units", "Revenue (taxable)", "Cost", "Margin", "Margin %"];
      rows = m.map((x) => [x.category, x.units, rupees(x.revenue), rupees(x.cost), rupees(x.margin), x.marginPct]);
      break;
    }
    case "top_products": {
      const t = await stats.topProducts(db, r, 200);
      head = ["Code", "Product", "Units", "Revenue (taxable)"];
      rows = t.map((x) => [x.code, x.name, x.units, rupees(x.revenue)]);
      break;
    }
    case "salespeople": {
      const s = await stats.bySalesperson(db, r);
      head = ["Name", "Orders", "Booked", "Delivered taxable", "Commission"];
      rows = s.map((x) => [x.name, x.orders, rupees(x.value), rupees(x.deliveredTaxable), rupees(x.commission)]);
      break;
    }
    case "leads": {
      const l = await stats.leadsBySource(db, r);
      head = ["Source", "Leads", "Won", "Lost", "Open", "Conversion %"];
      rows = l.map((x) => [x.source, x.leads, x.won, x.lost, x.open, x.conversion]);
      break;
    }
    case "stock_ageing": {
      const a = await stats.stockAgeing(db);
      head = ["SKU", "Item", "Category", "Location", "On hand", "Reserved", "Display", "Oldest unit (days)", "Days since last sale", "Sold 90 days", "Avg cost", "Value"];
      rows = a.map((x) => [x.sku, x.name, x.category, x.location, x.onHand, x.reserved, x.display, x.ageDays, x.daysSinceSale ?? "never", x.sold90, rupees(x.avgCost), rupees(x.value)]);
      break;
    }
    case "workshop": {
      const j = await db.select().from(jobCards).where(sql`${jobCards.createdAt} >= ${from}::date AND ${jobCards.createdAt} < (${to}::date + 1)`).orderBy(asc(jobCards.createdAt));
      head = ["Job card", "Title", "Stage", "Status", "Promised", "Completed", "On time", "Est. hours", "Est. material"];
      rows = j.map((x) => {
        const done = x.completedAt ? istDate(x.completedAt) : "";
        return [x.number, x.title, x.stage, x.status, x.promisedDate ?? "", done, done && x.promisedDate ? (done <= x.promisedDate ? "yes" : "no") : "", x.estHours, rupees(x.estMaterialCost)];
      });
      break;
    }
    case "deliveries": {
      const dl = await db.select({ d: deliveries, promised: orders.promisedDate }).from(deliveries).leftJoin(orders, eq(orders.id, deliveries.orderId)).where(and(gte(deliveries.scheduledDate, from), lte(deliveries.scheduledDate, to))).orderBy(asc(deliveries.scheduledDate));
      head = ["Trip", "Type", "Scheduled", "Slot", "Status", "Delivered at", "Promised", "On time", "Collected", "Received by"];
      rows = dl.map(({ d: x, promised }) => {
        const at = x.deliveredAt ? istDate(x.deliveredAt) : "";
        return [x.number, x.kind, x.scheduledDate, x.slot, x.status, at, promised ?? "", at ? (at <= (promised ?? at) ? "yes" : "no") : "", rupees(x.collected), x.receivedBy];
      });
      break;
    }
    case "gst_hsn": {
      const g = await stats.gstSummary(db, r);
      head = ["HSN", "Rate %", "Qty", "Taxable", "CGST", "SGST", "IGST"];
      rows = g.map((x) => [x.hsn, x.rateBp / 100, x.qty, rupees(x.taxable), rupees(x.cgst), rupees(x.sgst), rupees(x.igst)]);
      break;
    }
  }
  const body = [head, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  return new Response("﻿" + body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${report}_${from}_${to}.csv"`, "cache-control": "no-store" } });
}
