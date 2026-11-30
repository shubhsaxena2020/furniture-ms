import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

function baseSecret(): string {
  const s = process.env.AUTH_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === "production" && process.env.VERCEL) throw new Error("AUTH_SECRET must be set in production");
  return "dev-only-insecure-secret-change-me-0123456789";
}

export function hmac(purpose: string, data: string): string {
  return createHmac("sha256", `${purpose}:${baseSecret()}`).update(data).digest("base64url");
}

export function safeEq(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Public share links for WhatsApp: quotation `q` or invoice `i`, id + signature (only holders of the link can open it). */
export type ShareKind = "q" | "i";
export function shareToken(kind: ShareKind, id: string): string {
  return `${id}.${hmac(`share-${kind}`, id).slice(0, 22)}`;
}
export function verifyShareToken(kind: ShareKind, token: string): string | null {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{22})$/.exec(token);
  if (!m) return null;
  return safeEq(hmac(`share-${kind}`, m[1]).slice(0, 22), m[2]) ? m[1] : null;
}

/* ───────────── API keys ───────────── */

/** New key: `fms_<prefix8>_<secret32>`. Only the SHA-256 of the whole key is stored; the prefix finds the row. */
export function newApiKey(): { key: string; prefix: string; hash: string } {
  const prefix = randomBytes(6).toString("base64url").replace(/[-_]/g, "x").slice(0, 8).toLowerCase();
  const secret = randomBytes(24).toString("base64url");
  const key = `fms_${prefix}_${secret}`;
  return { key, prefix, hash: hashApiKey(key) };
}
export const hashApiKey = (key: string) => createHash("sha256").update(key).digest("hex");
export function parseApiKey(header: string | null): { key: string; prefix: string } | null {
  const m = /^Bearer\s+(fms_([a-z0-9]{8})_[A-Za-z0-9_-]{20,64})$/.exec(header?.trim() ?? "");
  return m ? { key: m[1], prefix: m[2] } : null;
}

export const bodyHash = (body: string) => createHash("sha256").update(body).digest("hex");

/** Outbound webhook signature: `sha256=<hex HMAC of the raw body>`. */
export function webhookSecret(): string {
  return process.env.WEBHOOK_SECRET || hmac("webhook", "v1");
}
export function signWebhook(body: string, secret = webhookSecret()): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}
export function verifyWebhook(body: string, signature: string | null, secret = webhookSecret()): boolean {
  if (!signature || !/^sha256=[0-9a-f]{64}$/.test(signature)) return false;
  return safeEq(signWebhook(body, secret), signature);
}

/** Non-reversible short hash for rate limiting (never store raw IPs). */
export const ipHash = (ip: string) => hmac("ip", ip).slice(0, 16);
