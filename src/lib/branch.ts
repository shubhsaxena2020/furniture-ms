import { cookies } from "next/headers";
import { asc, eq } from "drizzle-orm";
import type { DB } from "@/db";
import { branches } from "@/db/schema";
import type { SessionUser } from "./auth";
import { can } from "./permissions";

export const BRANCH_COOKIE = "fms_branch";
const UUID = /^[0-9a-f-]{36}$/;

/**
 * Branch scope for lists and reports: owner/accounts pick a branch (or "all") with the switcher;
 * everyone else is pinned to their own branch (or sees all if unassigned).
 */
export async function scopeBranch(user: SessionUser): Promise<string | null> {
  if (!can(user.role, "branches.all")) return user.branchId;
  const v = (await cookies()).get(BRANCH_COOKIE)?.value;
  return v && v !== "all" && UUID.test(v) ? v : null;
}

let firstCache: { id: string; until: number } | null = null;

/** Branch for creating documents (quotes, orders): the scoped branch, the user's branch, else the first showroom. */
export async function opBranch(db: DB, user: SessionUser): Promise<string> {
  const scoped = await scopeBranch(user);
  if (scoped) return scoped;
  if (user.branchId) return user.branchId;
  if (firstCache && firstCache.until > Date.now()) return firstCache.id;
  const [b] = await db.select({ id: branches.id }).from(branches).where(eq(branches.active, true)).orderBy(asc(branches.createdAt)).limit(1);
  if (!b) throw new Error("No branch configured");
  firstCache = { id: b.id, until: Date.now() + 60_000 };
  return b.id;
}

/** True when a branch-pinned user may act on a record of `branchId`. */
export function inScope(user: SessionUser, branchId: string | null | undefined): boolean {
  if (can(user.role, "branches.all") || !user.branchId) return true;
  return !branchId || branchId === user.branchId;
}
