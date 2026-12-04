import { asc, eq } from "drizzle-orm";
import { withReadRetry } from "@/db/retry";
import { categories } from "@/db/schema";
import { authenticate, errorResponse, json, options } from "@/lib/api";

export const OPTIONS = options;

export async function GET(req: Request) {
  try {
    const rows = await withReadRetry(async () => {
      const { db } = await authenticate(req, "catalog:read");
      return db.select().from(categories).where(eq(categories.active, true)).orderBy(asc(categories.sort));
    });
    return json({ data: rows.map((c) => ({ slug: c.slug, name: c.name, hsn: c.hsn, gst_rate: c.taxRateBp / 100, warranty_months: c.warrantyMonths })) });
  } catch (e) {
    return errorResponse(e);
  }
}
