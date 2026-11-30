import { eq, sql } from "drizzle-orm";
import { nextCounter, type Executor } from "@/db";
import { branches } from "@/db/schema";
import { counterKey, formatDocNumber, type DocKind } from "@/lib/numbering";
import { todayIST } from "@/lib/time";
import { UserError } from "@/lib/errors";

/** Postgres unique-violation (23505), also when wrapped by Drizzle. */
export function isUniqueViolation(e: unknown, constraint?: string): boolean {
  let cur: unknown = e;
  for (let i = 0; i < 4 && cur; i++) {
    const c = cur as { code?: string; constraint_name?: string; constraint?: string; message?: string; cause?: unknown };
    if (c.code === "23505") return !constraint || c.constraint_name === constraint || c.constraint === constraint || Boolean(c.message?.includes(constraint));
    cur = c.cause;
  }
  return false;
}

/** Check-constraint violation (23514), e.g. stock going negative. */
export function isCheckViolation(e: unknown): boolean {
  let cur: unknown = e;
  for (let i = 0; i < 4 && cur; i++) {
    const c = cur as { code?: string; cause?: unknown };
    if (c.code === "23514") return true;
    cur = c.cause;
  }
  return false;
}

export type Actor = { userId: string | null; userName?: string };

type BranchLite = { id: string; code: string; invoicePrefix: string };
const branchCache = new Map<string, { b: BranchLite; until: number }>();

export async function branchLite(db: Executor, branchId: string): Promise<BranchLite> {
  const hit = branchCache.get(branchId);
  if (hit && hit.until > Date.now()) return hit.b;
  const [b] = await db.select({ id: branches.id, code: branches.code, invoicePrefix: branches.invoicePrefix }).from(branches).where(eq(branches.id, branchId)).limit(1);
  if (!b) throw new UserError("Unknown branch.");
  branchCache.set(branchId, { b, until: Date.now() + 60_000 });
  return b;
}

/**
 * Next document number for a branch and financial year from an atomic counter. Must run inside the
 * transaction that inserts the document, so a rolled-back insert does not leave a gap.
 */
export async function nextDocNumber(db: Executor, kind: DocKind, branch: { code: string; invoicePrefix: string }, dateStr = todayIST()): Promise<string> {
  const n = await nextCounter(db, counterKey(kind, branch.code, dateStr));
  return formatDocNumber(kind, kind === "invoice" ? branch.invoicePrefix : branch.code, dateStr, n);
}

/** Row lock helper for postgres (FOR UPDATE) that also works on PGlite. */
export const forUpdate = sql`for update`;
