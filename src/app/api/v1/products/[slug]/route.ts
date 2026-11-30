import { ApiError, authenticate, errorResponse, json, options } from "@/lib/api";
import { baseUrl } from "@/lib/url";
import { listProducts } from "@/server/api";

export const OPTIONS = options;

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const { db } = await authenticate(req, "catalog:read");
    const { slug } = await params;
    if (!/^[a-z0-9-]{1,100}$/.test(slug)) throw new ApiError(404, "not_found", "Product not found.");
    const r = await listProducts(db, await baseUrl(), { slug, limit: 1 });
    if (!r.data.length) throw new ApiError(404, "not_found", "Product not found.");
    return json({ data: r.data[0] });
  } catch (e) {
    return errorResponse(e);
  }
}
