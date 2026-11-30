import { CORS } from "@/lib/api";
import { openapi } from "@/lib/openapi";
import { baseUrl } from "@/lib/url";

export async function GET() {
  return Response.json(openapi(await baseUrl()), { headers: { ...CORS, "cache-control": "public, max-age=300" } });
}
