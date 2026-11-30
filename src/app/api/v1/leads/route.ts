import { authenticate, errorResponse, idempotent, options, readJson } from "@/lib/api";
import { apiLead, LeadBody } from "@/server/api";

export const OPTIONS = options;

export async function POST(req: Request) {
  try {
    const ctx = await authenticate(req, "leads:write");
    const { raw, data } = await readJson(req);
    return await idempotent(req, ctx, raw, async () => ({ status: 201, body: await apiLead(ctx.db, LeadBody.parse(data)) }));
  } catch (e) {
    return errorResponse(e);
  }
}
