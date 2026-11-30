import { and, eq, sql } from "drizzle-orm";
import { ZodError } from "zod";
import { getDb, rowsOf, type DB } from "@/db";
import { apiIdempotency, apiKeys, type ApiScope } from "@/db/schema";
import { UserError } from "./errors";
import { rateLimit } from "./rate-limit";
import { bodyHash, hashApiKey, parseApiKey, safeEq } from "./sign";

export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, idempotency-key",
  "access-control-max-age": "86400",
};

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...CORS, "cache-control": "no-store", ...extra } });
}

export function errorResponse(e: unknown) {
  if (e instanceof ApiError) return json({ error: { code: e.code, message: e.message, ...(e.details ? { details: e.details } : {}) } }, e.status, e.status === 429 ? { "retry-after": String(e.details?.retryAfter ?? 60) } : {});
  if (e instanceof ZodError) return json({ error: { code: "invalid_request", message: "Request body failed validation.", details: { issues: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })) } } }, 422);
  if (e instanceof UserError) return json({ error: { code: codeFor(e.message), message: e.message } }, codeFor(e.message) === "out_of_stock" ? 409 : 422);
  console.error("api: unexpected", (e as Error)?.name);
  return json({ error: { code: "internal_error", message: "Something went wrong." } }, 500);
}

function codeFor(msg: string) {
  if (/out of stock|only \d+ left/i.test(msg)) return "out_of_stock";
  if (/more than the balance|already fully paid/i.test(msg)) return "overpayment";
  if (/not found/i.test(msg)) return "not_found";
  return "unprocessable";
}

export type ApiCtx = { db: DB; keyId: string; scopes: ApiScope[] };

/** Bearer key → key row (prefix lookup + constant-time hash compare), scope and per-key rate limit. */
export async function authenticate(req: Request, scope: ApiScope): Promise<ApiCtx> {
  const parsed = parseApiKey(req.headers.get("authorization"));
  if (!parsed) throw new ApiError(401, "unauthorized", "Send `Authorization: Bearer fms_<prefix>_<secret>`.");
  const db = await getDb();
  const [k] = await db.select().from(apiKeys).where(and(eq(apiKeys.prefix, parsed.prefix), eq(apiKeys.active, true))).limit(1);
  if (!k || !safeEq(k.hash, hashApiKey(parsed.key))) throw new ApiError(401, "unauthorized", "Invalid or revoked API key.");
  if (!k.scopes.includes(scope)) throw new ApiError(403, "forbidden", `This key lacks the "${scope}" scope.`);
  const rl = rateLimit(`api:${k.id}`, 120, 60_000);
  if (!rl.ok) throw new ApiError(429, "rate_limited", "Too many requests (120/min per key).", { retryAfter: rl.retryAfterSec });
  if (!k.lastUsedAt || Date.now() - k.lastUsedAt.getTime() > 60_000) db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, k.id)).catch(() => {});
  return { db, keyId: k.id, scopes: k.scopes };
}

/**
 * Idempotent write: the first request with a key runs `fn` and stores the response; repeats with
 * the same key and body get the stored response (status preserved); a different body → 409.
 * Concurrent duplicates: only one insert wins the (key id, idempotency key) primary key.
 */
export async function idempotent(req: Request, ctx: ApiCtx, rawBody: string, fn: () => Promise<{ status: number; body: unknown }>) {
  const key = req.headers.get("idempotency-key")?.trim() ?? "";
  if (!/^[A-Za-z0-9:_.-]{8,80}$/.test(key)) throw new ApiError(400, "idempotency_key_required", "Send an Idempotency-Key header (8-80 characters: letters, digits, : _ . -).");
  const url = new URL(req.url);
  const h = bodyHash(rawBody);
  const ins = rowsOf<{ key: string }>(
    await ctx.db.execute(sql`INSERT INTO api_idempotency (api_key_id, key, method, path, body_hash, status) VALUES (${ctx.keyId}, ${key}, ${req.method}, ${url.pathname}, ${h}, 0)
      ON CONFLICT (api_key_id, key) DO NOTHING RETURNING key`),
  );
  if (!ins.length) {
    const [prev] = await ctx.db.select().from(apiIdempotency).where(and(eq(apiIdempotency.apiKeyId, ctx.keyId), eq(apiIdempotency.key, key)));
    if (prev.bodyHash !== h || prev.path !== url.pathname) throw new ApiError(409, "idempotency_mismatch", "This Idempotency-Key was used with a different request.");
    if (prev.status === 0) throw new ApiError(409, "request_in_progress", "A request with this Idempotency-Key is still being processed. Retry shortly.");
    return json(prev.response, prev.status, { "idempotent-replayed": "true" });
  }
  let status = 500;
  let body: unknown;
  try {
    const r = await fn();
    status = r.status;
    body = r.body;
  } catch (e) {
    const res = errorResponse(e);
    status = res.status;
    body = await res.clone().json();
  }
  if (status >= 500) await ctx.db.delete(apiIdempotency).where(and(eq(apiIdempotency.apiKeyId, ctx.keyId), eq(apiIdempotency.key, key)));
  else await ctx.db.update(apiIdempotency).set({ status, response: body as object }).where(and(eq(apiIdempotency.apiKeyId, ctx.keyId), eq(apiIdempotency.key, key)));
  return json(body, status);
}

export async function readJson(req: Request, max = 64 * 1024): Promise<{ raw: string; data: unknown }> {
  const raw = await req.text();
  if (raw.length > max) throw new ApiError(413, "payload_too_large", "Body is larger than 64 KB.");
  try {
    return { raw, data: raw ? JSON.parse(raw) : {} };
  } catch {
    throw new ApiError(400, "invalid_json", "Body is not valid JSON.");
  }
}

export const options = () => new Response(null, { status: 204, headers: CORS });
