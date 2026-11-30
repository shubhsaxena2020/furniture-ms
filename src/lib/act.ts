import { revalidatePath } from "next/cache";
import type { DB } from "@/db";
import { getDb } from "@/db";
import { audit } from "./audit";
import { clientIp, requirePerm, type SessionUser } from "./auth";
import { toActionError, UserError, type ActionState } from "./action";
import type { Permission } from "./permissions";
import type { Actor } from "@/server/common";

export type Ctx = { db: DB; user: SessionUser; actor: Actor; log: (action: string, entity: string, entityId: string, details?: Record<string, unknown>) => Promise<void> };

/**
 * Server-action wrapper: permission check, DB, audit helper, friendly errors (no stack traces or
 * personal data to the client) and cache revalidation of the given paths.
 */
export async function act(perm: Permission, fn: (c: Ctx) => Promise<ActionState | void>, revalidate: string[] = []): Promise<ActionState> {
  try {
    const user = await requirePerm(perm);
    const db = await getDb();
    const ip = await clientIp();
    const ctx: Ctx = {
      db,
      user,
      actor: { userId: user.id, userName: user.name },
      log: (action, entity, entityId, details) => audit(db, { userId: user.id, userName: user.name, branchId: user.branchId, action, entity, entityId, details, ip }),
    };
    const r = (await fn(ctx)) ?? { ok: true };
    for (const p of revalidate) revalidatePath(p);
    return r;
  } catch (e) {
    return toActionError(e);
  }
}

/** Parses rupees from a form field into paise (empty → 0). Throws a field error on bad input. */
export function paise(v: FormDataEntryValue | null | undefined, field = "amount"): number {
  const s = String(v ?? "").replace(/[₹,\s]/g, "");
  if (!s) return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new UserError(`Enter a valid ${field} in rupees (e.g. 1500 or 1500.50).`);
  return Math.round(Number(s) * 100);
}
