import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { branches, customers, invoices } from "@/db/schema";
import { getUser } from "@/lib/auth";
import { inScope } from "@/lib/branch";
import { can } from "@/lib/permissions";
import { getSetting } from "@/lib/settings";

const r2 = (paise: number) => Math.round(paise) / 100;
const ddmmyyyy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/**
 * E-way bill JSON in the NIC portal's bulk-upload layout (one bill per file), so the shop can
 * upload it on ewaybillgst.gov.in → Generate Bulk instead of retyping Part A. Values in rupees.
 * Check the field list against the portal's current JSON schema before the first real upload.
 */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const u = await getUser();
  if (!u) return new Response("Unauthorized", { status: 401 });
  if (!can(u.role, "invoices.issue")) return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const db = await getDb();
  const [inv] = await db.select().from(invoices).where(eq(invoices.id, id));
  if (!inv || !inScope(u, inv.branchId) || inv.status !== "issued") return new Response("Not found", { status: 404 });
  const [[b], [c], brand] = await Promise.all([db.select().from(branches).where(eq(branches.id, inv.branchId)), db.select().from(customers).where(eq(customers.id, inv.customerId)), getSetting(db, "brand")]);
  const pct = (bp: number, part: "c" | "i") => (inv.intra ? (part === "c" ? bp / 200 : 0) : part === "i" ? bp / 100 : 0);
  const bill = {
    userGstin: b.gstin,
    supplyType: "O",
    subSupplyType: 1,
    subSupplyDesc: "",
    docType: inv.kind === "tax_invoice" ? "INV" : "BIL",
    docNo: inv.number,
    docDate: ddmmyyyy(inv.invoiceDate),
    fromGstin: b.gstin,
    fromTrdName: brand.legalName || brand.name,
    fromAddr1: b.address,
    fromAddr2: "",
    fromPlace: b.city,
    fromPincode: Number(b.pincode) || 0,
    fromStateCode: Number(b.stateCode),
    actualFromStateCode: Number(b.stateCode),
    toGstin: inv.buyerGstin || "URP",
    toTrdName: inv.buyerName,
    toAddr1: c.address,
    toAddr2: "",
    toPlace: c.city,
    toPincode: Number(c.pincode) || 0,
    toStateCode: Number(inv.placeOfSupply),
    actualToStateCode: Number(inv.placeOfSupply),
    transactionType: 1,
    otherValue: r2(inv.roundOff),
    totalValue: r2(inv.taxable),
    cgstValue: r2(inv.cgst),
    sgstValue: r2(inv.sgst),
    igstValue: r2(inv.igst),
    cessValue: 0,
    cessNonAdvolValue: 0,
    totInvValue: r2(inv.total),
    transMode: 1,
    transDistance: String(inv.distanceKm || ""),
    transporterName: "",
    transporterId: "",
    transDocNo: "",
    transDocDate: "",
    vehicleNo: inv.vehicleNo,
    vehicleType: "R",
    itemList: inv.lines.map((l, i) => ({
      itemNo: i + 1,
      productName: l.description.slice(0, 100),
      productDesc: l.description.slice(0, 100),
      hsnCode: Number(l.hsn) || 0,
      quantity: l.qty,
      qtyUnit: "NOS",
      taxableAmount: r2(l.taxable),
      sgstRate: pct(l.rateBp, "c"),
      cgstRate: pct(l.rateBp, "c"),
      igstRate: pct(l.rateBp, "i"),
      cessRate: 0,
      cessNonadvol: 0,
    })),
  };
  return new Response(JSON.stringify({ version: "1.0.0621", billLists: [bill] }, null, 1), {
    headers: { "content-type": "application/json", "content-disposition": `attachment; filename="ewaybill_${inv.number.replace(/\//g, "-")}.json"`, "cache-control": "no-store" },
  });
}
