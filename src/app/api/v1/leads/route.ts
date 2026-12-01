import { authenticate, errorResponse, idempotent, options, readJson } from "@/lib/api";
import { apiLead, LeadBody } from "@/server/api";

export const OPTIONS = options;

export async function POST(req: Request) {
  try {
    const ctx = await authenticate(req, "leads:write");
    const { raw, data } = await readJson(req);
    return await idempotent(req, ctx, raw, async () => {
      const lead = await apiLead(ctx.db, LeadBody.parse(data));
      return { status: lead.existing ? 200 : 201, body: lead };
    });
  } catch (e) {
    return errorResponse(e);
  }
}
