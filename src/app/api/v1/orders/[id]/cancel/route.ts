import { z } from "zod";
import { ApiError, authenticate, errorResponse, idempotent, options, readJson } from "@/lib/api";
import { apiCancel } from "@/server/api";

export const OPTIONS = options;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await authenticate(req, "orders:write");
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new ApiError(404, "not_found", "Order not found.");
    const { raw, data } = await readJson(req);
    const body = z.object({ reason: z.string().max(200).optional() }).parse(data);
    return await idempotent(req, ctx, raw, async () => ({ status: 200, body: await apiCancel(ctx.db, id, body.reason ?? "") }));
  } catch (e) {
    return errorResponse(e);
  }
}
