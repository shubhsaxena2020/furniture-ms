import { ApiError, authenticate, errorResponse, json, options } from "@/lib/api";
import { orderView } from "@/server/api";

export const OPTIONS = options;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { db } = await authenticate(req, "orders:read");
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new ApiError(404, "not_found", "Order not found.");
    return json({ data: await orderView(db, id) });
  } catch (e) {
    return errorResponse(e);
  }
}
