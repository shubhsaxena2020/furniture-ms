import { z } from "zod";
import { authenticate, errorResponse, json, options } from "@/lib/api";
import { withReadRetry } from "@/db/retry";
import { baseUrl } from "@/lib/url";
import { listProducts } from "@/server/api";

export const OPTIONS = options;

const Q = z.object({ category: z.string().max(60).optional(), q: z.string().max(60).optional(), updated_since: z.string().datetime().optional(), limit: z.coerce.number().int().min(1).max(100).default(50), cursor: z.string().max(40).optional() });

export async function GET(req: Request) {
  try {
    const q = Q.parse(Object.fromEntries(new URL(req.url).searchParams));
    const r = await withReadRetry(async () => {
      const { db } = await authenticate(req, "catalog:read");
      return listProducts(db, await baseUrl(), { category: q.category, q: q.q, updatedSince: q.updated_since, limit: q.limit, cursor: q.cursor });
    });
    return json(r);
  } catch (e) {
    return errorResponse(e);
  }
}
