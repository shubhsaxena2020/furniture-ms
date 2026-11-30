import { authenticate, errorResponse, idempotent, options, readJson } from "@/lib/api";
import { apiUpsertCustomer, CustomerBody } from "@/server/api";

export const OPTIONS = options;

export async function POST(req: Request) {
  try {
    const ctx = await authenticate(req, "customers:write");
    const { raw, data } = await readJson(req);
    return await idempotent(req, ctx, raw, async () => {
      const r = await apiUpsertCustomer(ctx.db, CustomerBody.parse(data));
      return { status: r.created ? 201 : 200, body: { customer_id: r.id, created: r.created } };
    });
  } catch (e) {
    return errorResponse(e);
  }
}
