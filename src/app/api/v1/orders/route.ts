import { authenticate, errorResponse, idempotent, options, readJson } from "@/lib/api";
import { apiCreateOrder, OrderBody } from "@/server/api";

export const OPTIONS = options;

export async function POST(req: Request) {
  try {
    const ctx = await authenticate(req, "orders:write");
    const { raw, data } = await readJson(req);
    return await idempotent(req, ctx, raw, async () => apiCreateOrder(ctx.db, OrderBody.parse(data)));
  } catch (e) {
    return errorResponse(e);
  }
}
