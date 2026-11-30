import { z } from "zod";
import { ApiError, authenticate, errorResponse, idempotent, options, readJson } from "@/lib/api";
import { apiPayment } from "@/server/api";

export const OPTIONS = options;

const Body = z.object({ mode: z.enum(["upi", "card", "bank"]), amount: z.number().int().min(1), reference: z.string().trim().min(4).max(80) });

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await authenticate(req, "orders:write");
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new ApiError(404, "not_found", "Order not found.");
    const { raw, data } = await readJson(req);
    return await idempotent(req, ctx, raw, async () => ({ status: 201, body: await apiPayment(ctx.db, id, Body.parse(data)) }));
  } catch (e) {
    return errorResponse(e);
  }
}
