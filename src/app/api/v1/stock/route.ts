import { ApiError, authenticate, errorResponse, json, options } from "@/lib/api";
import { stockForSkus } from "@/server/api";

export const OPTIONS = options;

export async function GET(req: Request) {
  try {
    const { db } = await authenticate(req, "stock:read");
    const skus = (new URL(req.url).searchParams.get("sku") ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
    if (!skus.length || skus.length > 100 || skus.some((s) => !/^[A-Z0-9-]{3,32}$/.test(s))) throw new ApiError(400, "invalid_request", "Pass ?sku=A,B (1-100 SKUs).");
    return json({ data: await stockForSkus(db, skus) });
  } catch (e) {
    return errorResponse(e);
  }
}
